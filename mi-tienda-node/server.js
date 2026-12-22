const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const net = require("net");
const tls = require("tls");
const { URL } = require("url");
const { createBrevoConfig, sendBrevoEmail } = require("./email-api");

function loadEnvironmentFile() {
    const envPath = path.join(__dirname, ".env");
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!match || process.env[match[1]] !== undefined) continue;
        const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
        process.env[match[1]] = value;
    }
}

loadEnvironmentFile();

const {
    closeStorage,
    deleteFile: deleteStoredFile,
    initializePersistentStorage,
    isPersistentStorageEnabled,
    readFile: readStoredFile,
    readJson,
    reserveSequenceValue,
    saveFile: saveStoredFile,
    writeJson
} = require("./storage");

const PORT = Number(process.env.PORT) || 3000;
const rootDir = path.join(__dirname, "..");
const dataDir = path.join(__dirname, "data");
const environmentFile = path.join(__dirname, ".env");
const dataFile = path.join(dataDir, "products.json");
const paymentAccountsFile = path.join(dataDir, "payment-accounts.json");
const storeBrandingFile = path.join(dataDir, "store-branding.json");
const ordersFile = path.join(dataDir, "orders.json");
const orderSequenceFile = path.join(dataDir, "order-sequence.json");
const distributorsFile = path.join(dataDir, "distributors.json");
const sessionsFile = path.join(dataDir, "sessions.json");
const uploadsDir = path.join(__dirname, "uploads");
const receiptsDir = path.join(dataDir, "receipts");
const publicFiles = new Set([
    "index.html", "admin.html", "distributor.html",
    "script.js", "admin.js", "distributor.js",
    "style.css", "admin.css"
]);
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(receiptsDir, { recursive: true });
if (!isPersistentStorageEnabled() && !fs.existsSync(paymentAccountsFile)) {
    fs.writeFileSync(paymentAccountsFile, JSON.stringify({
        nequiNombre: "Nequi",
        nequi: process.env.PAYMENT_NEQUI || "",
        daviplataNombre: "Daviplata",
        daviplata: "3134875438",
        brebNombre: "Bre-B",
        breb: "3134875438",
        whatsapp: "573134875438",
        metodosAdicionales: []
    }, null, 2));
}
if (!isPersistentStorageEnabled() && !fs.existsSync(storeBrandingFile)) {
    fs.writeFileSync(storeBrandingFile, JSON.stringify({
        name: "Mi Tienda de Streaming",
        logo: ""
    }, null, 2));
}
if (!isPersistentStorageEnabled() && !fs.existsSync(ordersFile)) fs.writeFileSync(ordersFile, "[]");
if (!isPersistentStorageEnabled() && !fs.existsSync(distributorsFile)) fs.writeFileSync(distributorsFile, "[]");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map();

function loadSessions() {
    const stored = readJson("sessions", sessionsFile, {});
    sessions.clear();
    if (!stored || typeof stored !== "object") return;
    const now = Date.now();
    for (const [sessionId, session] of Object.entries(stored)) {
        if (session && typeof session === "object" && now - Number(session.createdAt || 0) < SESSION_TTL_MS) {
            sessions.set(sessionId, session);
        }
    }
}

async function persistSessions() {
    try {
        await writeJson("sessions", sessionsFile, Object.fromEntries(sessions));
    } catch (error) {
        console.error("No se pudo guardar la sesión:", error.message);
    }
}

function getSession(sessionId) {
    const session = sessionId ? sessions.get(sessionId) : null;
    if (!session) return null;
    if (Date.now() - Number(session.createdAt || 0) >= SESSION_TTL_MS) {
        sessions.delete(sessionId);
        return null;
    }
    return session;
}

if (
    process.env.NODE_ENV === "production" &&
    (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12)
) {
    throw new Error("Configura ADMIN_EMAIL y una ADMIN_PASSWORD de al menos 12 caracteres en producción.");
}
const adminEmail = process.env.ADMIN_EMAIL || "admin@tienda.com";
const adminPassword = process.env.ADMIN_PASSWORD || "admin123";

const initialProducts = [
    { id: 1, nombre: "Netflix Premium", descripcion: "Cuenta 1 mes - 4 pantallas 4K", precio: 150, imagen: "https://via.placeholder.com/300x200/E50914/FFFFFF?text=Netflix" },
    { id: 2, nombre: "Disney+ Premium", descripcion: "Cuenta 1 mes - 4 pantallas", precio: 120, imagen: "https://via.placeholder.com/300x200/0056A3/FFFFFF?text=Disney+" },
    { id: 3, nombre: "Spotify Premium", descripcion: "Cuenta 1 mes - Individual", precio: 80, imagen: "https://via.placeholder.com/300x200/1DB954/FFFFFF?text=Spotify" },
    { id: 4, nombre: "HBO Max", descripcion: "Cuenta 1 mes - 3 pantallas", precio: 130, imagen: "https://via.placeholder.com/300x200/9B59B6/FFFFFF?text=HBO" },
    { id: 5, nombre: "Crunchyroll Premium", descripcion: "Cuenta 1 mes - Sin anuncios", precio: 70, imagen: "https://via.placeholder.com/300x200/F47521/FFFFFF?text=Crunchyroll" },
    { id: 6, nombre: "YouTube Premium", descripcion: "Cuenta 1 mes - Sin anuncios", precio: 100, imagen: "https://via.placeholder.com/300x200/FF0000/FFFFFF?text=YouTube" }
];

function readProducts() {
    return readJson("products", dataFile, initialProducts);
}

function writeProducts(products) {
    return writeJson("products", dataFile, products);
}

function readOrders() {
    return readJson("orders", ordersFile, []);
}

function writeOrders(orders) {
    return writeJson("orders", ordersFile, orders);
}

function readDistributors() {
    const distributors = readJson("distributors", distributorsFile, []);
    const needsCatalog = distributors.some(distributor => !Array.isArray(distributor.products));
    const needsAccounts = distributors.some(distributor =>
        !distributor.paymentAccounts || typeof distributor.paymentAccounts !== "object"
    );
    const needsStorefront = distributors.some(distributor =>
        !distributor.storefront || typeof distributor.storefront !== "object"
    );
    if (!needsCatalog && !needsAccounts && !needsStorefront) return distributors;

    const initialCatalog = needsCatalog ? readProducts() : [];
    const initialAccounts = needsAccounts ? readPaymentAccounts() : {};
    let updated = false;
    for (const distributor of distributors) {
        if (!Array.isArray(distributor.products)) {
            distributor.products = initialCatalog.map(product => ({ ...product }));
            updated = true;
        }
        if (!distributor.paymentAccounts || typeof distributor.paymentAccounts !== "object") {
            distributor.paymentAccounts = emptyDistributorPaymentAccounts(initialAccounts);
            updated = true;
        }
        if (!distributor.storefront || typeof distributor.storefront !== "object") {
            distributor.storefront = { name: distributor.name || "Tienda de distribuidor", logo: "" };
            updated = true;
        }
    }
    if (updated && !isPersistentStorageEnabled()) {
        fs.writeFileSync(`${distributorsFile}.tmp`, JSON.stringify(distributors, null, 2));
        fs.renameSync(`${distributorsFile}.tmp`, distributorsFile);
    }
    return distributors;
}

function writeDistributors(distributors) {
    return writeJson("distributors", distributorsFile, distributors);
}

function hashDistributorPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
    const derivedKey = crypto.scryptSync(password, salt, 64).toString("hex");
    return `scrypt$${salt}$${derivedKey}`;
}

function verifyDistributorPassword(password, storedHash) {
    const [algorithm, salt, hash] = String(storedHash || "").split("$");
    if (algorithm !== "scrypt" || !salt || !/^[a-f0-9]{128}$/i.test(hash || "")) return false;
    const actual = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(actual, Buffer.from(hash, "hex"));
}

function sanitizeDistributor(distributor) {
    const { passwordHash, products, paymentAccounts, storefront, ...safeDistributor } = distributor;
    return safeDistributor;
}

function getActiveDistributor(req, distributors) {
    const sessionId = parseCookies(req.headers.cookie).distributor_session;
    const session = getSession(sessionId);
    if (session?.role !== "distributor") return null;
    return (distributors || readDistributors()).find(item => item.id === session.distributorId && item.active) || null;
}

function cloneInitialPaymentAccounts() {
    return emptyDistributorPaymentAccounts(readPaymentAccounts());
}

function emptyDistributorPaymentAccounts(defaults) {
    return {
        nequiNombre: defaults.nequiNombre || "Nequi",
        nequi: "",
        daviplataNombre: defaults.daviplataNombre || "Daviplata",
        daviplata: "",
        brebNombre: defaults.brebNombre || "Bre-B",
        breb: "",
        whatsapp: "",
        metodosAdicionales: []
    };
}

async function removeUnusedUpload(imagePath) {
    if (typeof imagePath !== "string" || !imagePath.startsWith("/uploads/")) return;
    const filename = path.basename(imagePath);
    const isUsedGlobally = readProducts().some(product => product.imagen === imagePath);
    const isUsedByDistributor = readDistributors().some(distributor =>
        distributor.products.some(product => product.imagen === imagePath) ||
        distributor.storefront?.logo === imagePath
    );
    const isUsedByMainStore = readStoreBranding().logo === imagePath;
    if (!isUsedGlobally && !isUsedByDistributor && !isUsedByMainStore) {
        const oldPath = path.join(uploadsDir, filename);
        await deleteStoredFile(imagePath, oldPath);
    }
}

async function reserveNextOrderId(orders) {
    let lastIssued = 0;
    const sequence = readJson("orderSequence", orderSequenceFile, { lastIssued: 0 });
    if (!Number.isSafeInteger(sequence.lastIssued) || sequence.lastIssued < 0) {
        throw new Error("El consecutivo de pedidos está dañado.");
    }
    lastIssued = sequence.lastIssued;

    orders.forEach(order => {
        const match = String(order.id || "").match(/^PED-(\d+)$/);
        if (match) lastIssued = Math.max(lastIssued, Number(match[1]));
    });
    lastIssued = Math.max(lastIssued, orders.length);

    const firstNumber = lastIssued + 1;
    const nextNumber = isPersistentStorageEnabled()
        ? await reserveSequenceValue("order-number", firstNumber)
        : firstNumber;
    if (!Number.isSafeInteger(nextNumber)) throw new Error("Se agotó el consecutivo de pedidos.");
    if (!isPersistentStorageEnabled()) {
        await writeJson("orderSequence", orderSequenceFile, { lastIssued: nextNumber });
    }
    return `PED-${nextNumber}`;
}

function readPaymentAccounts() {
    return readJson("paymentAccounts", paymentAccountsFile, {
        nequiNombre: "Nequi",
        nequi: process.env.PAYMENT_NEQUI || "",
        daviplataNombre: "Daviplata",
        daviplata: "",
        brebNombre: "Bre-B",
        breb: "",
        whatsapp: "573134875438",
        metodosAdicionales: []
    });
}

function writePaymentAccounts(accounts) {
    return writeJson("paymentAccounts", paymentAccountsFile, accounts);
}

function readStoreBranding() {
    return readJson("storeBranding", storeBrandingFile, {
        name: "Mi Tienda de Streaming",
        logo: ""
    });
}

function writeStoreBranding(branding) {
    return writeJson("storeBranding", storeBrandingFile, branding);
}

function validImageFile(file) {
    if (file.mime === "image/jpeg") {
        return file.content.length >= 3 && file.content[0] === 0xff && file.content[1] === 0xd8 && file.content[2] === 0xff;
    }
    if (file.mime === "image/png") {
        return file.content.length >= 8 && file.content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }
    if (file.mime === "image/webp") {
        return file.content.length >= 12 &&
            file.content.toString("ascii", 0, 4) === "RIFF" &&
            file.content.toString("ascii", 8, 12) === "WEBP";
    }
    return false;
}

async function saveImageUpload(file) {
    const extension = file.mime === "image/png" ? ".png" : file.mime === "image/webp" ? ".webp" : ".jpg";
    const filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${extension}`;
    const imagePath = `/uploads/${filename}`;
    await saveStoredFile(imagePath, path.join(uploadsDir, filename), file.content, file.mime);
    return imagePath;
}

function getSmtpConfig() {
    const host = String(process.env.SMTP_HOST || "").trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const user = String(process.env.SMTP_USER || "").trim();
    const password = process.env.SMTP_PASS || "";
    const from = String(process.env.SMTP_FROM || user).trim();
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535 ||
        !user || !password || !/^[^<>\s@]+@[^<>\s@]+$/.test(from)) return null;
    return { host, port, user, password, from, secure: process.env.SMTP_SECURE === "true" || port === 465 };
}

function isGmailSmtpConfig(config) {
    return Boolean(config && config.host === "smtp.gmail.com" &&
        /@(gmail\.com|googlemail\.com)$/i.test(config.user));
}

function getEmailTransportConfig() {
    const brevo = createBrevoConfig();
    if (brevo) {
        return {
            provider: "brevo",
            config: brevo,
            configured: brevo.configured,
            email: brevo.email,
            adminRecipient: String(process.env.ADMIN_EMAIL || brevo.email).trim()
        };
    }

    const smtp = getSmtpConfig();
    return {
        provider: smtp ? "smtp" : "none",
        config: smtp,
        configured: Boolean(smtp),
        email: smtp?.user || "",
        adminRecipient: smtp?.from || ""
    };
}

function emailConfigurationMessage(transport) {
    if (transport.provider === "brevo") {
        return "Configura BREVO_API_KEY y BREVO_FROM con un remitente verificado en Brevo.";
    }
    return "Configura BREVO_API_KEY y BREVO_FROM con un remitente verificado en Railway. Railway Trial/Free/Hobby bloquea el SMTP saliente.";
}

function emailSendErrorMessage(transport, error) {
    const message = typeof error?.message === "string" ? error.message : "";
    const isSmtpTimeout = transport.provider === "smtp" &&
        (error?.code === "ETIMEDOUT" || /timeout|timed out|tiempo de espera agotado/i.test(message));
    if (isSmtpTimeout) {
        return "Railway Trial/Free/Hobby bloquea el SMTP saliente. Configura Brevo por HTTPS o usa un plan con SMTP habilitado.";
    }
    return message || "No se pudo enviar el correo. Verifica la configuración del proveedor.";
}

async function sendEmailMessage(transport, recipient, subject, text) {
    if (!transport.configured) throw new Error(emailConfigurationMessage(transport));
    if (transport.provider === "brevo") {
        return sendBrevoEmail(transport.config, recipient, subject, text);
    }
    return sendSmtpMessage(transport.config, recipient, subject, text);
}

function saveGmailEnvironment(email, password) {
    const managedKeys = new Set(["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]);
    const existingLines = fs.existsSync(environmentFile)
        ? fs.readFileSync(environmentFile, "utf8").split(/\r?\n/)
        : [];
    const preservedLines = existingLines.filter(line => {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        return !match || !managedKeys.has(match[1]);
    });
    while (preservedLines.length && !preservedLines[preservedLines.length - 1]) preservedLines.pop();
    preservedLines.push(
        "SMTP_HOST=smtp.gmail.com",
        "SMTP_PORT=587",
        "SMTP_SECURE=false",
        `SMTP_USER=${email}`,
        `SMTP_PASS=${password}`,
        `SMTP_FROM=${email}`
    );
    const temporaryFile = `${environmentFile}.tmp`;
    try {
        fs.writeFileSync(temporaryFile, `${preservedLines.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
        fs.renameSync(temporaryFile, environmentFile);
    } catch (error) {
        if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
        throw error;
    }
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_SECURE = "false";
    process.env.SMTP_USER = email;
    process.env.SMTP_PASS = password;
    process.env.SMTP_FROM = email;
}

function createSmtpReader(socket) {
    let buffer = "";
    let lines = [];
    let failure = null;
    const responses = [];
    const waiters = [];

    function settle() {
        while (responses.length && waiters.length) waiters.shift().resolve(responses.shift());
    }

    function fail(error) {
        failure = error;
        while (waiters.length) waiters.shift().reject(error);
    }

    function onData(chunk) {
        buffer += chunk.toString("utf8");
        let lineEnd = buffer.indexOf("\r\n");
        while (lineEnd !== -1) {
            const line = buffer.slice(0, lineEnd);
            buffer = buffer.slice(lineEnd + 2);
            lines.push(line);
            if (/^\d{3} /.test(line)) {
                responses.push(lines.join("\r\n"));
                lines = [];
                settle();
            }
            lineEnd = buffer.indexOf("\r\n");
        }
    }

    const onError = error => fail(error);
    const onClose = () => fail(new Error("El servidor SMTP cerró la conexión."));
    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);

    return {
        next() {
            if (responses.length) return Promise.resolve(responses.shift());
            if (failure) return Promise.reject(failure);
            return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
        },
        close() {
            socket.removeListener("data", onData);
            socket.removeListener("error", onError);
            socket.removeListener("close", onClose);
        }
    };
}

function waitForSocket(socket, eventName) {
    return new Promise((resolve, reject) => {
        const onError = error => {
            socket.removeListener(eventName, onReady);
            reject(error);
        };
        const onReady = () => {
            socket.removeListener("error", onError);
            resolve();
        };
        socket.once(eventName, onReady);
        socket.once("error", onError);
    });
}

async function smtpCommand(socket, reader, command, expectedCodes) {
    socket.write(`${command}\r\n`);
    const response = await reader.next();
    const status = Number(response.slice(0, 3));
    if (!expectedCodes.includes(status)) throw new Error(`El servidor SMTP respondió con código ${status}.`);
    return response;
}

async function sendSmtpMessage(config, recipient, subjectText, messageText) {
    let socket;
    let reader;
    try {
        if (config.secure) {
            socket = tls.connect({
                host: config.host,
                port: config.port,
                servername: net.isIP(config.host) ? undefined : config.host,
                rejectUnauthorized: true
            });
            socket.setTimeout(20000, () => socket.destroy(new Error("Tiempo de espera agotado con el servidor SMTP.")));
            await waitForSocket(socket, "secureConnect");
        } else {
            socket = net.connect({ host: config.host, port: config.port });
            socket.setTimeout(20000, () => socket.destroy(new Error("Tiempo de espera agotado con el servidor SMTP.")));
            await waitForSocket(socket, "connect");
        }

        reader = createSmtpReader(socket);
        const greeting = await reader.next();
        if (Number(greeting.slice(0, 3)) !== 220) throw new Error("El servidor SMTP rechazó la conexión.");
        let capabilities = await smtpCommand(socket, reader, "EHLO localhost", [250]);

        if (!config.secure) {
            if (!/^250[- ].*\bSTARTTLS\b/im.test(capabilities)) {
                throw new Error("El servidor SMTP no ofrece STARTTLS seguro.");
            }
            await smtpCommand(socket, reader, "STARTTLS", [220]);
            reader.close();
            const secureSocket = tls.connect({
                socket,
                servername: net.isIP(config.host) ? undefined : config.host,
                rejectUnauthorized: true
            });
            secureSocket.setTimeout(20000, () => secureSocket.destroy(new Error("Tiempo de espera agotado con el servidor SMTP.")));
            await waitForSocket(secureSocket, "secureConnect");
            socket = secureSocket;
            reader = createSmtpReader(socket);
            capabilities = await smtpCommand(socket, reader, "EHLO localhost", [250]);
        }

        if (!/\bAUTH\b.*\bLOGIN\b/i.test(capabilities)) {
            throw new Error("El servidor SMTP no admite autenticación LOGIN.");
        }
        await smtpCommand(socket, reader, "AUTH LOGIN", [334]);
        await smtpCommand(socket, reader, Buffer.from(config.user).toString("base64"), [334]);
        await smtpCommand(socket, reader, Buffer.from(config.password).toString("base64"), [235]);
        await smtpCommand(socket, reader, `MAIL FROM:<${config.from}>`, [250]);
        await smtpCommand(socket, reader, `RCPT TO:<${recipient}>`, [250, 251]);
        await smtpCommand(socket, reader, "DATA", [354]);

        const encodedBody = Buffer.from(messageText, "utf8").toString("base64").match(/.{1,76}/g).join("\r\n");
        const subject = `=?UTF-8?B?${Buffer.from(subjectText, "utf8").toString("base64")}?=`;
        const message = [
            `From: <${config.from}>`,
            `To: <${recipient}>`,
            `Subject: ${subject}`,
            `Date: ${new Date().toUTCString()}`,
            `Message-ID: <${crypto.randomBytes(16).toString("hex")}@localhost>`,
            "MIME-Version: 1.0",
            "Content-Type: text/plain; charset=UTF-8",
            "Content-Transfer-Encoding: base64",
            "",
            encodedBody,
            "."
        ].join("\r\n");
        await smtpCommand(socket, reader, message, [250]);
        await smtpCommand(socket, reader, "QUIT", [221]);
    } finally {
        reader?.close();
        socket?.end();
    }
}

async function sendOrderDeliveryEmail(transport, order, deliveryText) {
    const messageText = [
        `Hola ${order.nombre},`,
        "",
        `El pedido ${order.id} está listo:`,
        "",
        deliveryText,
        "",
        "Toma una captura de pantalla para guardar los datos de tu cuenta.",
        "",
        "Si no ves el correo, revisa la carpeta de spam o correo no deseado."
    ].join("\n");
    await sendEmailMessage(transport, order.email, "Tu pedido está listo", messageText);
}

function formatOrderCurrency(value) {
    return new Intl.NumberFormat("es-CO", {
        style: "currency",
        currency: "COP",
        maximumFractionDigits: 0
    }).format(value);
}

async function sendOrderConfirmationEmail(transport, order) {
    const productLines = order.productos.map(product =>
        `- ${product.nombre} x${product.cantidad}: ${formatOrderCurrency(product.subtotal)}`
    );
    const messageText = [
        `Hola ${order.nombre},`,
        "",
        `Recibimos tu pedido ${order.id}.`,
        "",
        "Resumen de compra:",
        ...productLines,
        `Total: ${formatOrderCurrency(order.total)}`,
        "",
        "El responsable de la tienda revisará tu pedido. Recibirás otro correo con los datos del producto cuando se complete la entrega.",
        "",
        "Si no ves el correo, revisa la carpeta de spam o correo no deseado."
    ].join("\n");
    await sendEmailMessage(transport, order.email, `Confirmación de compra ${order.id}`, messageText);
}

async function sendAdminNewOrderEmail(transport, order) {
    const productLines = order.productos.map(product =>
        `- ${product.nombre} x${product.cantidad}: ${formatOrderCurrency(product.subtotal)}`
    );
    const messageText = [
        "Se registró una compra nueva en la tienda.",
        "",
        `Pedido: ${order.id}`,
        `Cliente: ${order.nombre}`,
        `Correo del cliente: ${order.email}`,
        ...(order.distributorName ? [`Distribuidor: ${order.distributorName} (${order.distributorEmail})`] : []),
        `Pago: ${order.metodoPagoNombre} · ${order.cuentaPago}`,
        "",
        "Productos:",
        ...productLines,
        `Total: ${formatOrderCurrency(order.total)}`,
        `Comprobante de pago subido: ${order.comprobante ? "Sí" : "No"}`,
        "",
        "Revisa el pedido en el panel de administración para verificar el comprobante y preparar la entrega."
    ].join("\n");
    await sendEmailMessage(transport, transport.adminRecipient, `Nueva compra ${order.id}`, messageText);
}

function parseCookies(header = "") {
    return Object.fromEntries(header.split(";").map(part => {
        const index = part.indexOf("=");
        return index === -1 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
    }).filter(([key]) => key));
}

function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body)
    });
    res.end(body);
}

function readBody(req, limit = 1 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", chunk => {
            size += chunk.length;
            if (size > limit) {
                reject(new Error("El tamaño de la solicitud excede el límite permitido."));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

function parseMultipart(buffer, contentType) {
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) throw new Error("Solicitud multipart inválida.");
    const boundary = Buffer.from(`--${boundaryMatch[1] || boundaryMatch[2]}`);
    const fields = {};
    let file = null;
    let position = buffer.indexOf(boundary);

    while (position !== -1) {
        const start = position + boundary.length;
        if (buffer.slice(start, start + 2).toString() === "--") break;
        const headerEnd = buffer.indexOf("\r\n\r\n", start);
        if (headerEnd === -1) break;
        const headers = buffer.slice(start + 2, headerEnd).toString("utf8");
        const contentStart = headerEnd + 4;
        const nextBoundary = buffer.indexOf(Buffer.from(`\r\n${boundary.toString()}`), contentStart);
        if (nextBoundary === -1) break;
        const content = buffer.slice(contentStart, nextBoundary);
        const nameMatch = headers.match(/name="([^"]+)"/i);
        const filenameMatch = headers.match(/filename="([^"]*)"/i);
        const name = nameMatch ? nameMatch[1] : "";
        if (filenameMatch && filenameMatch[1]) {
            const mimeMatch = headers.match(/Content-Type:\s*([^\r\n]+)/i);
            file = { fieldName: name, name: filenameMatch[1], mime: mimeMatch ? mimeMatch[1].trim() : "", content };
        } else if (name) {
            fields[name] = content.toString("utf8");
        }
        position = nextBoundary + 2;
    }
    return { fields, file };
}

function requireAdmin(req, res) {
    const sessionId = parseCookies(req.headers.cookie).admin_session;
    if (!sessionId || getSession(sessionId)?.role !== "admin") {
        sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
        return false;
    }
    return true;
}

function requireDistributor(req, res) {
    if (!getActiveDistributor(req)) {
        sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
        return false;
    }
    return true;
}

function requireRouteRole(role, req, res) {
    return role === "distributor" ? requireDistributor(req, res) : requireAdmin(req, res);
}

function requireOrderOwnership(role, req, res, order) {
    if (role !== "distributor") return true;
    const distributor = getActiveDistributor(req);
    if (distributor && order?.distributorId === distributor.id) return true;
    sendJson(res, 404, { error: "Pedido no encontrado." });
    return false;
}

function setSessionCookie(req, res, name, value, maxAge) {
    const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`);
}

function contentType(filePath) {
    const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".json": "application/json; charset=utf-8"
    };
    return types[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function serveFile(res, filePath) {
    fs.readFile(filePath, (error, data) => {
        if (error) {
            sendJson(res, 404, { error: "Archivo no encontrado." });
            return;
        }
        res.writeHead(200, { "Content-Type": contentType(filePath), "Content-Length": data.length });
        res.end(data);
    });
}

async function handleRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api/products" && req.method === "GET") {
        try { sendJson(res, 200, readProducts()); }
        catch { sendJson(res, 500, { error: "No se pudo leer el catálogo." }); }
        return;
    }

    if (pathname === "/api/store-branding" && req.method === "GET") {
        try {
            res.setHeader("Cache-Control", "no-store");
            sendJson(res, 200, readStoreBranding());
        } catch {
            sendJson(res, 500, { error: "No se pudo cargar la identidad de la tienda." });
        }
        return;
    }

    if (pathname === "/api/distributor/products" && req.method === "GET") {
        if (!requireDistributor(req, res)) return;
        try {
            const distributor = getActiveDistributor(req);
            if (!distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            sendJson(res, 200, distributor.products);
        } catch {
            sendJson(res, 500, { error: "No se pudo leer el catálogo del distribuidor." });
        }
        return;
    }

    const publicStoreMatch = pathname.match(/^\/api\/store\/([A-Za-z0-9_-]+)$/);
    if (publicStoreMatch && req.method === "GET") {
        try {
            const distributor = readDistributors().find(item =>
                item.id === publicStoreMatch[1] && item.active
            );
            if (!distributor) {
                sendJson(res, 404, { error: "Esta tienda no está disponible." });
                return;
            }
            res.setHeader("Cache-Control", "no-store");
            sendJson(res, 200, {
                id: distributor.id,
                name: distributor.storefront.name || distributor.name,
                branding: distributor.storefront,
                products: distributor.products,
                paymentAccounts: distributor.paymentAccounts
            });
        } catch {
            sendJson(res, 500, { error: "No se pudo cargar la tienda del distribuidor." });
        }
        return;
    }

    const storeBrandingRole = pathname.match(/^\/api\/(admin|distributor)\/store-branding$/)?.[1];
    if (storeBrandingRole && req.method === "GET") {
        if (!requireRouteRole(storeBrandingRole, req, res)) return;
        res.setHeader("Cache-Control", "private, no-store");
        try {
            if (storeBrandingRole === "admin") {
                sendJson(res, 200, readStoreBranding());
                return;
            }
            const distributor = getActiveDistributor(req);
            if (!distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            sendJson(res, 200, distributor.storefront);
        } catch {
            sendJson(res, 500, { error: "No se pudo cargar la identidad de la tienda." });
        }
        return;
    }

    if (storeBrandingRole && req.method === "PUT") {
        if (!requireRouteRole(storeBrandingRole, req, res)) return;
        let uploadedLogo = "";
        let brandingSaved = false;
        try {
            const contentTypeHeader = req.headers["content-type"] || "";
            if (!contentTypeHeader.startsWith("multipart/form-data")) {
                sendJson(res, 415, { error: "Envía el nombre y el logo en formato de formulario." });
                return;
            }
            const body = await readBody(req, 6 * 1024 * 1024);
            const { fields, file } = parseMultipart(body, contentTypeHeader);
            const name = String(fields.name || "").trim();
            if (!name || name.length > 100) {
                sendJson(res, 400, { error: "El nombre de la tienda es obligatorio y debe tener hasta 100 caracteres." });
                return;
            }
            if (file && (
                file.fieldName !== "logo" ||
                !["image/jpeg", "image/png", "image/webp"].includes(file.mime) ||
                file.content.length > 5 * 1024 * 1024 ||
                !validImageFile(file)
            )) {
                sendJson(res, 400, { error: "El logo debe ser una imagen JPG, PNG o WebP válida de máximo 5 MB." });
                return;
            }

            let distributors = null;
            let distributor = null;
            let currentBranding;
            if (storeBrandingRole === "admin") {
                currentBranding = readStoreBranding();
            } else {
                distributors = readDistributors();
                distributor = getActiveDistributor(req, distributors);
                if (!distributor) {
                    sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                    return;
                }
                currentBranding = distributor.storefront;
            }

            const oldLogo = currentBranding.logo || "";
            const branding = {
                name,
                logo: fields.removeLogo === "true" ? "" : oldLogo
            };
            if (file) {
                uploadedLogo = await saveImageUpload(file);
                branding.logo = uploadedLogo;
            }

            if (storeBrandingRole === "admin") {
                await writeStoreBranding(branding);
            } else {
                distributor.storefront = branding;
                await writeDistributors(distributors);
            }
            brandingSaved = true;
            if (oldLogo && oldLogo !== branding.logo) await removeUnusedUpload(oldLogo);
            sendJson(res, 200, branding);
        } catch (error) {
            if (!brandingSaved && uploadedLogo) {
                try {
                    await deleteStoredFile(uploadedLogo, path.join(uploadsDir, path.basename(uploadedLogo)));
                } catch (cleanupError) {
                    if (cleanupError.code !== "ENOENT") {
                        console.error("No se pudo limpiar el logo no guardado:", cleanupError.message);
                    }
                }
            }
            console.error("No se pudo guardar la identidad de la tienda:", error.message);
            sendJson(res, 500, {
                error: brandingSaved
                    ? "La identidad se guardó, pero no se pudo limpiar el logo anterior."
                    : "No se pudo guardar la identidad de la tienda."
            });
        }
        return;
    }

    if (pathname === "/api/payment-accounts" && req.method === "GET") {
        try { sendJson(res, 200, readPaymentAccounts()); }
        catch { sendJson(res, 500, { error: "No se pudieron leer las cuentas de pago." }); }
        return;
    }

    const paymentAccountsRole = pathname.match(/^\/api\/(admin|distributor)\/payment-accounts$/)?.[1];
    if (paymentAccountsRole && req.method === "GET") {
        if (!requireRouteRole(paymentAccountsRole, req, res)) return;
        try {
            const distributor = paymentAccountsRole === "distributor" ? getActiveDistributor(req) : null;
            if (paymentAccountsRole === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            sendJson(res, 200, distributor ? distributor.paymentAccounts : readPaymentAccounts());
        }
        catch { sendJson(res, 500, { error: "No se pudieron leer las cuentas de pago." }); }
        return;
    }

    const whatsappRole = pathname.match(/^\/api\/(admin|distributor)\/whatsapp$/)?.[1];
    if (whatsappRole && req.method === "PUT") {
        if (!requireRouteRole(whatsappRole, req, res)) return;
        try {
            const data = JSON.parse((await readBody(req)).toString("utf8"));
            const whatsapp = String(data.whatsapp || "").trim();
            if (!/^[0-9]{8,15}$/.test(whatsapp)) {
                sendJson(res, 400, { error: "Ingresa un número de WhatsApp con código de país, solo con dígitos." });
                return;
            }
            const distributor = whatsappRole === "distributor" ? getActiveDistributor(req) : null;
            if (whatsappRole === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const accounts = distributor ? distributor.paymentAccounts : readPaymentAccounts();
            accounts.whatsapp = whatsapp;
            if (distributor) {
                const distributors = readDistributors();
                const current = distributors.find(item => item.id === distributor.id);
                if (!current) {
                    sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                    return;
                }
                current.paymentAccounts = accounts;
                await writeDistributors(distributors);
            } else {
                await writePaymentAccounts(accounts);
            }
            sendJson(res, 200, { whatsapp });
        } catch {
            sendJson(res, 500, { error: "No se pudo guardar el número de WhatsApp." });
        }
        return;
    }

    if (pathname === "/api/admin/email-settings" && req.method === "GET") {
        if (!requireAdmin(req, res)) return;
        const transport = getEmailTransportConfig();
        sendJson(res, 200, {
            configured: transport.configured,
            email: transport.configured ? transport.email : "",
            provider: transport.provider
        });
        return;
    }

    if (pathname === "/api/admin/email-settings" && req.method === "PUT") {
        if (!requireAdmin(req, res)) return;
        if (createBrevoConfig()) {
            sendJson(res, 409, { error: "El correo está administrado por las variables BREVO_API_KEY y BREVO_FROM de Railway." });
            return;
        }
        try {
            const data = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            const email = String(data.email || "").trim().toLowerCase();
            const appPassword = String(data.appPassword || "").replace(/\s/g, "");
            if (!/^[^<>\s@]+@(?:gmail\.com|googlemail\.com)$/i.test(email)) {
                sendJson(res, 400, { error: "Ingresa una dirección válida de Gmail." });
                return;
            }
            const currentConfig = getSmtpConfig();
            const canKeepCurrentPassword = isGmailSmtpConfig(currentConfig) &&
                currentConfig.user.toLowerCase() === email;
            if (appPassword && !/^[A-Za-z0-9]{16}$/.test(appPassword)) {
                sendJson(res, 400, { error: "La contraseña de aplicación de Google debe tener 16 caracteres." });
                return;
            }
            if (!appPassword && !canKeepCurrentPassword) {
                sendJson(res, 400, { error: "Ingresa una contraseña de aplicación para esta cuenta de Gmail." });
                return;
            }
            saveGmailEnvironment(email, appPassword || currentConfig.password);
            sendJson(res, 200, { configured: true, email });
        } catch (error) {
            console.error("No se pudo guardar la configuración de Gmail:", error.message);
            sendJson(res, 500, { error: "No se pudo guardar la configuración de Gmail en el servidor." });
        }
        return;
    }

    if (pathname === "/api/admin/email-settings/test" && req.method === "POST") {
        if (!requireAdmin(req, res)) return;
        let recipient;
        try {
            const data = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            recipient = String(data.recipient || "").trim();
            if (!/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(recipient)) {
                sendJson(res, 400, { error: "Ingresa un correo válido para recibir la prueba." });
                return;
            }
        } catch {
            sendJson(res, 400, { error: "No se pudo leer el correo de destino." });
            return;
        }
        const transport = getEmailTransportConfig();
        if (!transport.configured) {
            sendJson(res, 503, { error: emailConfigurationMessage(transport) });
            return;
        }
        try {
            await sendEmailMessage(
                transport,
                recipient,
                "Prueba de correo de la tienda",
                "La configuración de correo de tu tienda funciona correctamente."
            );
            sendJson(res, 200, { sent: true });
        } catch (error) {
            const message = emailSendErrorMessage(transport, error);
            const status = /^BREVO_HTTP_4\d\d$/.test(String(error?.code || "")) ? 400 : 502;
            console.error("No se pudo enviar el correo de prueba:", {
                provider: transport.provider,
                code: error?.code || "UNKNOWN",
                message
            });
            sendJson(res, status, { error: message });
        }
        return;
    }

    const paymentAccountDeleteMatch = pathname.match(/^\/api\/(admin|distributor)\/payment-accounts\/([A-Za-z0-9_-]+)$/);
    if (paymentAccountDeleteMatch && req.method === "DELETE") {
        if (!requireRouteRole(paymentAccountDeleteMatch[1], req, res)) return;
        try {
            const methodId = paymentAccountDeleteMatch[2];
            const distributor = paymentAccountDeleteMatch[1] === "distributor" ? getActiveDistributor(req) : null;
            if (paymentAccountDeleteMatch[1] === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const accounts = distributor ? distributor.paymentAccounts : readPaymentAccounts();
            if (["nequi", "daviplata", "breb"].includes(methodId)) {
                if (!String(accounts[methodId] || "").trim()) {
                    sendJson(res, 404, { error: "El método de pago ya no está configurado." });
                    return;
                }
                accounts[methodId] = "";
            } else {
                const methods = Array.isArray(accounts.metodosAdicionales) ? accounts.metodosAdicionales : [];
                const remainingMethods = methods.filter(method => method.id !== methodId);
                if (remainingMethods.length === methods.length) {
                    sendJson(res, 404, { error: "El banco adicional ya no está configurado." });
                    return;
                }
                accounts.metodosAdicionales = remainingMethods;
            }
            if (distributor) {
                const distributors = readDistributors();
                const current = distributors.find(item => item.id === distributor.id);
                if (!current) {
                    sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                    return;
                }
                current.paymentAccounts = accounts;
                await writeDistributors(distributors);
            } else {
                await writePaymentAccounts(accounts);
            }
            sendJson(res, 200, accounts);
        } catch {
            sendJson(res, 500, { error: "No se pudo eliminar el método de pago." });
        }
        return;
    }

    if (paymentAccountsRole && req.method === "PUT") {
        if (!requireRouteRole(paymentAccountsRole, req, res)) return;
        try {
            const data = JSON.parse((await readBody(req)).toString("utf8"));
            const additionalMethods = data.metodosAdicionales === undefined ? [] : data.metodosAdicionales;
            const distributor = paymentAccountsRole === "distributor" ? getActiveDistributor(req) : null;
            if (paymentAccountsRole === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const currentAccounts = distributor ? distributor.paymentAccounts : readPaymentAccounts();
            const whatsapp = String(
                data.whatsapp ?? currentAccounts.whatsapp ?? (paymentAccountsRole === "distributor" ? "" : "573134875438")
            ).trim();
            if (!Array.isArray(additionalMethods) || additionalMethods.length > 10) {
                sendJson(res, 400, { error: "Puedes guardar hasta 10 bancos adicionales." });
                return;
            }
            if ((paymentAccountsRole === "admin" || whatsapp) && !/^[0-9]{8,15}$/.test(whatsapp)) {
                sendJson(res, 400, { error: "Ingresa un número de WhatsApp con código de país, solo con dígitos." });
                return;
            }

            const usedIds = new Set(["nequi", "daviplata", "breb"]);
            const normalizedMethods = [];
            for (const method of additionalMethods) {
                if (!method || typeof method !== "object" || Array.isArray(method)) {
                    sendJson(res, 400, { error: "Revisa los datos de los bancos adicionales." });
                    return;
                }
                const nombre = String(method.nombre || "").trim().slice(0, 40);
                const cuenta = String(method.cuenta || "").trim().slice(0, 60);
                if (!nombre || !cuenta) {
                    sendJson(res, 400, { error: "Cada banco adicional necesita nombre y número de cuenta o llave." });
                    return;
                }

                let id = String(method.id || "").trim();
                if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || usedIds.has(id)) {
                    do {
                        id = `bank-${crypto.randomBytes(8).toString("hex")}`;
                    } while (usedIds.has(id));
                }
                usedIds.add(id);
                normalizedMethods.push({ id, nombre, cuenta });
            }

            const accounts = {
                nequiNombre: String(data.nequiNombre || "").trim().slice(0, 40) || "Nequi",
                nequi: String(data.nequi || "").trim().slice(0, 40),
                daviplataNombre: String(data.daviplataNombre || "").trim().slice(0, 40) || "Daviplata",
                daviplata: String(data.daviplata || "").trim().slice(0, 40),
                brebNombre: String(data.brebNombre || "").trim().slice(0, 40) || "Bre-B",
                breb: String(data.breb || "").trim().slice(0, 60),
                whatsapp,
                metodosAdicionales: normalizedMethods
            };
            if (distributor) {
                const distributors = readDistributors();
                const current = distributors.find(item => item.id === distributor.id);
                if (!current) {
                    sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                    return;
                }
                current.paymentAccounts = accounts;
                await writeDistributors(distributors);
            } else {
                await writePaymentAccounts(accounts);
            }
            sendJson(res, 200, accounts);
        } catch {
            sendJson(res, 400, { error: "No se pudieron guardar las cuentas de pago." });
        }
        return;
    }

    const storefrontOrderMatch = pathname.match(/^\/api\/store\/([A-Za-z0-9_-]+)\/orders$/);
    if ((pathname === "/api/orders" || storefrontOrderMatch) && req.method === "POST") {
        let receiptKey = null;
        try {
            const storeDistributor = storefrontOrderMatch
                ? readDistributors().find(item => item.id === storefrontOrderMatch[1] && item.active)
                : null;
            if (storefrontOrderMatch && !storeDistributor) {
                sendJson(res, 404, { error: "Esta tienda no está disponible." });
                return;
            }
            const contentTypeHeader = req.headers["content-type"] || "";
            if (!contentTypeHeader.startsWith("multipart/form-data")) {
                sendJson(res, 415, { error: "Adjunta el comprobante de pago para registrar el pedido." });
                return;
            }
            const body = await readBody(req, 6 * 1024 * 1024);
            const { fields, file } = parseMultipart(body, contentTypeHeader);
            const payload = {
                nombre: fields.nombre,
                email: fields.email,
                metodoPago: fields.metodoPago,
                productos: JSON.parse(fields.productos || "null")
            };
            const nombre = String(payload.nombre || "").trim();
            const email = String(payload.email || "").trim();
            const metodoPago = String(payload.metodoPago || "");
            if (!nombre || nombre.length > 100 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(email) || email.length > 254) {
                sendJson(res, 400, { error: "Ingresa un nombre y un correo electrónico válidos." });
                return;
            }
            const accounts = storeDistributor ? storeDistributor.paymentAccounts : readPaymentAccounts();
            const additionalMethod = (Array.isArray(accounts.metodosAdicionales) ? accounts.metodosAdicionales : [])
                .find(method => method.id === metodoPago);
            if (!["nequi", "daviplata", "breb"].includes(metodoPago) && !additionalMethod) {
                sendJson(res, 400, { error: "Selecciona un método de pago válido." });
                return;
            }
            if (!Array.isArray(payload.productos) || payload.productos.length === 0 || payload.productos.length > 30) {
                sendJson(res, 400, { error: "El carrito está vacío o contiene demasiados productos." });
                return;
            }
            if (!file || file.fieldName !== "comprobante") {
                sendJson(res, 400, { error: "Adjunta una imagen como comprobante de pago." });
                return;
            }
            if (!validImageFile(file)) {
                sendJson(res, 400, { error: "El comprobante debe ser una imagen JPG, PNG o WebP válida." });
                return;
            }
            if (file.content.length > 5 * 1024 * 1024) {
                sendJson(res, 400, { error: "El comprobante no puede superar 5 MB." });
                return;
            }

            const cuentaPago = String(additionalMethod ? additionalMethod.cuenta : accounts[metodoPago] || "").trim();
            if (!cuentaPago) {
                sendJson(res, 400, { error: "El método de pago seleccionado aún no está configurado." });
                return;
            }
            const defaultPaymentNames = { nequi: "Nequi", daviplata: "Daviplata", breb: "Bre-B" };
            const metodoPagoNombre = additionalMethod
                ? additionalMethod.nombre
                : String(accounts[`${metodoPago}Nombre`] || defaultPaymentNames[metodoPago]);

            const products = storeDistributor ? storeDistributor.products : readProducts();
            const lineItems = [];
            for (const item of payload.productos) {
                const product = products.find(entry => Number(entry.id) === Number(item.id));
                const cantidad = Number(item.cantidad);
                if (!product || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 99) {
                    sendJson(res, 400, { error: "El carrito contiene un producto o cantidad inválidos." });
                    return;
                }
                lineItems.push({
                    id: product.id,
                    nombre: String(product.nombre),
                    cantidad,
                    precio: Number(product.precio),
                    subtotal: Number(product.precio) * cantidad
                });
            }

            const orders = readOrders();
            const trackingToken = crypto.randomBytes(32).toString("hex");
            const order = {
                id: await reserveNextOrderId(orders),
                nombre,
                email,
                metodoPago,
                metodoPagoNombre,
                cuentaPago,
                trackingTokenHash: crypto.createHash("sha256").update(trackingToken).digest("hex"),
                productos: lineItems,
                total: lineItems.reduce((sum, item) => sum + item.subtotal, 0),
                createdAt: new Date().toISOString(),
                comprobante: null,
                status: "pending",
                confirmationEmailStatus: "not_configured",
                adminNotificationEmailStatus: "not_configured"
            };
            if (storeDistributor) {
                order.distributorId = storeDistributor.id;
                order.distributorName = storeDistributor.name;
                order.distributorEmail = storeDistributor.email;
            }
            const extension = file.mime === "image/png" ? ".png" : file.mime === "image/webp" ? ".webp" : ".jpg";
            const receiptFilename = `${crypto.randomBytes(16).toString("hex")}${extension}`;
            receiptKey = `/receipts/${receiptFilename}`;
            await saveStoredFile(receiptKey, path.join(receiptsDir, receiptFilename), file.content, file.mime);
            order.comprobante = { filename: receiptFilename, mime: file.mime };
            orders.push(order);
            await writeOrders(orders);
            let confirmationEmailStatus = "not_configured";
            let adminNotificationEmailStatus = "not_configured";
            const emailTransport = getEmailTransportConfig();
            if (emailTransport.configured) {
                const emailResults = await Promise.allSettled([
                    sendOrderConfirmationEmail(emailTransport, order),
                    sendAdminNewOrderEmail(emailTransport, order)
                ]);
                confirmationEmailStatus = emailResults[0].status === "fulfilled" ? "sent" : "failed";
                adminNotificationEmailStatus = emailResults[1].status === "fulfilled" ? "sent" : "failed";
                if (emailResults[0].status === "fulfilled") {
                    order.confirmationEmailSentAt = new Date().toISOString();
                }
                if (emailResults[1].status === "fulfilled") {
                    order.adminNotificationEmailSentAt = new Date().toISOString();
                }
                order.confirmationEmailStatus = confirmationEmailStatus;
                order.adminNotificationEmailStatus = adminNotificationEmailStatus;
                try {
                    await writeOrders(orders);
                } catch (error) {
                    console.error("No se pudo guardar el estado del correo de confirmación:", error.message);
                }
            }
            sendJson(res, 201, {
                id: order.id,
                trackingToken,
                metodoPago,
                metodoPagoNombre,
                cuentaPago,
                confirmationEmailStatus
            });
        } catch (error) {
            if (receiptKey) {
                try {
                    await deleteStoredFile(receiptKey, path.join(receiptsDir, path.basename(receiptKey)));
                } catch (cleanupError) {
                    console.error("No se pudo limpiar el comprobante no guardado:", cleanupError.message);
                }
            }
            sendJson(res, 400, { error: error.message || "No se pudo registrar el pedido." });
        }
        return;
    }

    const customerOrderMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
    if (customerOrderMatch && req.method === "GET") {
        try {
            const order = readOrders().find(item => item.id === customerOrderMatch[1]);
            const authorization = req.headers.authorization || "";
            const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
            const suppliedHash = crypto.createHash("sha256").update(token).digest();
            const savedHash = order?.trackingTokenHash ? Buffer.from(order.trackingTokenHash, "hex") : Buffer.alloc(0);
            if (!order || savedHash.length !== suppliedHash.length || !crypto.timingSafeEqual(savedHash, suppliedHash)) {
                sendJson(res, 404, { error: "No se encontró el pedido." });
                return;
            }
            sendJson(res, 200, {
                id: order.id,
                status: order.status || "pending",
                deliveryText: order.deliveryText || "",
                confirmationEmailStatus: order.confirmationEmailStatus || "not_configured",
                emailStatus: order.emailStatus || "not_configured"
            });
        } catch {
            sendJson(res, 500, { error: "No se pudo consultar el pedido." });
        }
        return;
    }

    const orderListRole = pathname.match(/^\/api\/(admin|distributor)\/orders$/)?.[1];
    if (orderListRole && req.method === "GET") {
        if (!requireRouteRole(orderListRole, req, res)) return;
        try {
            const distributor = orderListRole === "distributor" ? getActiveDistributor(req) : null;
            if (orderListRole === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const orders = readOrders()
                .filter(order => orderListRole !== "distributor" || order.distributorId === distributor.id)
                .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
                .map(order => {
                    const { trackingTokenHash, ...safeOrder } = order;
                    return {
                        ...safeOrder,
                        status: order.status || "pending",
                        comprobante: Boolean(order.comprobante),
                        canTrackDelivery: Boolean(order.trackingTokenHash)
                    };
                });
            sendJson(res, 200, orders);
        } catch {
            sendJson(res, 500, { error: "No se pudieron cargar los pedidos." });
        }
        return;
    }

    const deleteOrderMatch = pathname.match(/^\/api\/(admin|distributor)\/orders\/([^/]+)$/);
    if (deleteOrderMatch && req.method === "DELETE") {
        if (!requireRouteRole(deleteOrderMatch[1], req, res)) return;
        try {
            const orders = readOrders();
            const orderIndex = orders.findIndex(item => item.id === deleteOrderMatch[2]);
            if (orderIndex === -1) {
                sendJson(res, 404, { error: "Pedido no encontrado." });
                return;
            }
            if (!requireOrderOwnership(deleteOrderMatch[1], req, res, orders[orderIndex])) return;
            if (orders[orderIndex].status === "delivered") {
                sendJson(res, 409, { error: "No se pueden eliminar pedidos archivados." });
                return;
            }

            const [deletedOrder] = orders.splice(orderIndex, 1);
            const receiptFilename = typeof deletedOrder.comprobante?.filename === "string"
                ? path.basename(deletedOrder.comprobante.filename)
                : "";
            await writeOrders(orders);

            if (receiptFilename && !orders.some(order =>
                typeof order.comprobante?.filename === "string" &&
                path.basename(order.comprobante.filename) === receiptFilename
            )) {
                try {
                    await deleteStoredFile(
                        `/receipts/${receiptFilename}`,
                        path.join(receiptsDir, receiptFilename)
                    );
                } catch (error) {
                    console.error("No se pudo eliminar el comprobante del pedido:", error.message);
                    sendJson(res, 500, { error: "El pedido se eliminó, pero no se pudo borrar su comprobante." });
                    return;
                }
            }

            sendJson(res, 200, { deleted: true });
        } catch (error) {
            console.error("No se pudo eliminar el pedido:", error.message);
            sendJson(res, 500, { error: "No se pudo eliminar el pedido." });
        }
        return;
    }

    const receiptMatch = pathname.match(/^\/api\/(admin|distributor)\/orders\/([^/]+)\/receipt$/);
    if (receiptMatch && req.method === "GET") {
        if (!requireRouteRole(receiptMatch[1], req, res)) return;
        try {
            const order = readOrders().find(item => item.id === receiptMatch[2]);
            if (!order) {
                sendJson(res, 404, { error: "Comprobante no encontrado." });
                return;
            }
            if (!requireOrderOwnership(receiptMatch[1], req, res, order)) return;
            if (!order.comprobante) {
                sendJson(res, 404, { error: "Comprobante no encontrado." });
                return;
            }
            const filename = path.basename(order.comprobante.filename);
            const receiptPath = path.join(receiptsDir, filename);
            const mime = ["image/jpeg", "image/png", "image/webp"].includes(order.comprobante.mime)
                ? order.comprobante.mime
                : "application/octet-stream";
            const receipt = await readStoredFile(`/receipts/${filename}`, receiptPath, mime);
            if (!receipt) {
                sendJson(res, 404, { error: "El archivo del comprobante no está disponible." });
                return;
            }
            const image = receipt.content;
            res.writeHead(200, {
                "Content-Type": receipt.contentType,
                "Content-Length": image.length,
                "Content-Disposition": `inline; filename="${filename}"`,
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store"
            });
            res.end(image);
        } catch {
            sendJson(res, 500, { error: "No se pudo cargar el comprobante." });
        }
        return;
    }

    const deliverOrderMatch = pathname.match(/^\/api\/(admin|distributor)\/orders\/([^/]+)\/deliver$/);
    if (deliverOrderMatch && req.method === "POST") {
        if (!requireRouteRole(deliverOrderMatch[1], req, res)) return;
        try {
            const payload = JSON.parse((await readBody(req, 64 * 1024)).toString("utf8"));
            const deliveryText = String(payload.deliveryText || "").trim();
            if (!deliveryText || deliveryText.length > 10000) {
                sendJson(res, 400, { error: "Escribe un texto de entrega de hasta 10 000 caracteres." });
                return;
            }
            const orders = readOrders();
            const order = orders.find(item => item.id === deliverOrderMatch[2]);
            if (!order) {
                sendJson(res, 404, { error: "Pedido no encontrado." });
                return;
            }
            if (!requireOrderOwnership(deliverOrderMatch[1], req, res, order)) return;
            if (order.status === "delivered") {
                sendJson(res, 409, { error: "Este pedido ya fue entregado." });
                return;
            }
            let emailStatus = "not_configured";
            const emailTransport = getEmailTransportConfig();
            if (emailTransport.configured) {
                try {
                    await sendOrderDeliveryEmail(emailTransport, order, deliveryText);
                    emailStatus = "sent";
                } catch (error) {
                    console.error("No se pudo enviar el correo de entrega:", emailSendErrorMessage(emailTransport, error));
                    emailStatus = "failed";
                }
            }
            if (!order.trackingTokenHash && emailStatus !== "sent") {
                sendJson(res, 503, {
                    error: "Este pedido antiguo no tiene seguimiento en la página. Configura Brevo por HTTPS en Railway o un proveedor SMTP disponible."
                });
                return;
            }
            order.deliveryText = deliveryText;
            order.deliveredAt = new Date().toISOString();
            order.emailStatus = emailStatus;
            if (emailStatus === "sent") order.emailSentAt = new Date().toISOString();
            order.status = "delivered";
            await writeOrders(orders);
            sendJson(res, 200, { status: order.status, emailStatus });
        } catch {
            sendJson(res, 400, { error: "No se pudo entregar el pedido." });
        }
        return;
    }

    const retryEmailMatch = pathname.match(/^\/api\/(admin|distributor)\/orders\/([^/]+)\/email$/);
    if (retryEmailMatch && req.method === "POST") {
        if (!requireRouteRole(retryEmailMatch[1], req, res)) return;
        const emailTransport = getEmailTransportConfig();
        if (!emailTransport.configured) {
            sendJson(res, 503, { error: emailConfigurationMessage(emailTransport) });
            return;
        }
        try {
            const orders = readOrders();
            const order = orders.find(item => item.id === retryEmailMatch[2]);
            if (!order) {
                sendJson(res, 404, { error: "Pedido no encontrado." });
                return;
            }
            if (!requireOrderOwnership(retryEmailMatch[1], req, res, order)) return;
            if (order.status !== "delivered" || !order.deliveryText) {
                sendJson(res, 409, { error: "El pedido debe estar entregado antes de reenviar el correo." });
                return;
            }
            await sendOrderDeliveryEmail(emailTransport, order, order.deliveryText);
            order.emailStatus = "sent";
            order.emailSentAt = new Date().toISOString();
            await writeOrders(orders);
            sendJson(res, 200, { emailStatus: "sent" });
        } catch (error) {
            const message = emailSendErrorMessage(emailTransport, error);
            console.error("No se pudo reenviar el correo de entrega:", message);
            sendJson(res, 502, { error: message });
        }
        return;
    }

    if (pathname === "/api/admin/distributors" && req.method === "GET") {
        if (!requireAdmin(req, res)) return;
        try {
            sendJson(res, 200, readDistributors()
                .sort((left, right) => left.name.localeCompare(right.name, "es"))
                .map(sanitizeDistributor));
        } catch {
            sendJson(res, 500, { error: "No se pudieron cargar los distribuidores." });
        }
        return;
    }

    if (pathname === "/api/admin/distributors" && req.method === "POST") {
        if (!requireAdmin(req, res)) return;
        let uploadedLogo = "";
        let distributorSaved = false;
        try {
            const contentTypeHeader = req.headers["content-type"] || "";
            let data;
            let file = null;
            if (contentTypeHeader.startsWith("multipart/form-data")) {
                const body = await readBody(req, 6 * 1024 * 1024);
                ({ fields: data, file } = parseMultipart(body, contentTypeHeader));
            } else {
                data = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            }
            const name = String(data.name || "").trim();
            const storeName = String(data.storeName || "").trim();
            const email = String(data.email || "").trim().toLowerCase();
            const phone = String(data.phone || "").trim();
            const password = String(data.password || "");
            if (file && (
                file.fieldName !== "logo" ||
                !["image/jpeg", "image/png", "image/webp"].includes(file.mime) ||
                file.content.length > 5 * 1024 * 1024 ||
                !validImageFile(file)
            )) {
                sendJson(res, 400, { error: "El logo debe ser una imagen JPG, PNG o WebP válida de máximo 5 MB." });
                return;
            }
            if (!name || name.length > 100 || storeName.length > 100 ||
                !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(email) ||
                email.length > 254 || phone.length > 30 || password.length < 8 || password.length > 128) {
                sendJson(res, 400, { error: "Ingresa nombre, correo válido y una contraseña de 8 a 128 caracteres." });
                return;
            }
            const distributors = readDistributors();
            if (distributors.some(distributor => distributor.email.toLowerCase() === email)) {
                sendJson(res, 409, { error: "Ya existe un distribuidor con ese correo." });
                return;
            }
            const distributor = {
                id: `dist-${crypto.randomBytes(12).toString("hex")}`,
                name,
                email,
                phone,
                passwordHash: hashDistributorPassword(password),
                createdAt: new Date().toISOString(),
                active: true,
                products: readProducts().map(product => ({ ...product })),
                paymentAccounts: cloneInitialPaymentAccounts(),
                storefront: { name: storeName || name, logo: "" }
            };
            if (file) {
                uploadedLogo = await saveImageUpload(file);
                distributor.storefront.logo = uploadedLogo;
            }
            distributors.push(distributor);
            await writeDistributors(distributors);
            distributorSaved = true;
            sendJson(res, 201, sanitizeDistributor(distributor));
        } catch (error) {
            if (!distributorSaved && uploadedLogo) {
                try {
                    await deleteStoredFile(uploadedLogo, path.join(uploadsDir, path.basename(uploadedLogo)));
                } catch (cleanupError) {
                    if (cleanupError.code !== "ENOENT") {
                        console.error("No se pudo limpiar el logo del distribuidor no creado:", cleanupError.message);
                    }
                }
            }
            console.error("No se pudo crear el distribuidor:", error.message);
            sendJson(res, 500, { error: "No se pudo crear el distribuidor." });
        }
        return;
    }

    const distributorPasswordMatch = pathname.match(/^\/api\/admin\/distributors\/([A-Za-z0-9_-]+)\/password$/);
    if (distributorPasswordMatch && req.method === "PATCH") {
        if (!requireAdmin(req, res)) return;
        try {
            const data = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            const password = String(data.password || "");
            if (password.length < 8 || password.length > 128) {
                sendJson(res, 400, { error: "La contraseña debe tener entre 8 y 128 caracteres." });
                return;
            }
            const distributors = readDistributors();
            const distributor = distributors.find(item => item.id === distributorPasswordMatch[1]);
            if (!distributor) {
                sendJson(res, 404, { error: "Distribuidor no encontrado." });
                return;
            }
            distributor.passwordHash = hashDistributorPassword(password);
            await writeDistributors(distributors);
            for (const [sessionId, session] of sessions) {
                if (session.role === "distributor" && session.distributorId === distributor.id) {
                    sessions.delete(sessionId);
                }
            }
            await persistSessions();
            sendJson(res, 200, { updated: true });
        } catch (error) {
            console.error("No se pudo cambiar la contraseña del distribuidor:", error.message);
            sendJson(res, 500, { error: "No se pudo cambiar la contraseña." });
        }
        return;
    }

    const distributorAdminMatch = pathname.match(/^\/api\/admin\/distributors\/([A-Za-z0-9_-]+)$/);
    if (distributorAdminMatch && req.method === "DELETE") {
        if (!requireAdmin(req, res)) return;
        try {
            const distributors = readDistributors();
            const distributorIndex = distributors.findIndex(item => item.id === distributorAdminMatch[1]);
            if (distributorIndex === -1) {
                sendJson(res, 404, { error: "Distribuidor no encontrado." });
                return;
            }
            const [removed] = distributors.splice(distributorIndex, 1);
            await writeDistributors(distributors);
            await removeUnusedUpload(removed.storefront?.logo);
            for (const [sessionId, session] of sessions) {
                if (session.role === "distributor" && session.distributorId === removed.id) {
                    sessions.delete(sessionId);
                }
            }
            await persistSessions();
            sendJson(res, 200, { deleted: true });
        } catch (error) {
            console.error("No se pudo eliminar el distribuidor:", error.message);
            sendJson(res, 500, { error: "No se pudo eliminar el distribuidor." });
        }
        return;
    }

    if (pathname === "/api/distributor/session" && req.method === "GET") {
        const sessionId = parseCookies(req.headers.cookie).distributor_session;
        const session = getSession(sessionId);
        const distributor = session?.role === "distributor"
            ? readDistributors().find(item => item.id === session.distributorId && item.active)
            : null;
        sendJson(res, 200, distributor
            ? { authenticated: true, id: distributor.id, name: distributor.name }
            : { authenticated: false });
        return;
    }

    if (pathname === "/api/distributor/login" && req.method === "POST") {
        try {
            const credentials = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            const email = String(credentials.email || "").trim().toLowerCase();
            const password = String(credentials.password || "");
            const distributor = readDistributors().find(item => item.email.toLowerCase() === email && item.active);
            if (!distributor || !verifyDistributorPassword(password, distributor.passwordHash)) {
                sendJson(res, 401, { error: "Correo o contraseña incorrectos." });
                return;
            }
            const sessionId = crypto.randomBytes(32).toString("hex");
            sessions.set(sessionId, {
                role: "distributor",
                distributorId: distributor.id,
                createdAt: Date.now()
            });
            await persistSessions();
            setSessionCookie(req, res, "distributor_session", sessionId, 60 * 60 * 8);
            sendJson(res, 200, { authenticated: true, id: distributor.id, name: distributor.name });
        } catch {
            sendJson(res, 400, { error: "No se pudo iniciar sesión de distribuidor." });
        }
        return;
    }

    if (pathname === "/api/distributor/logout" && req.method === "POST") {
        const sessionId = parseCookies(req.headers.cookie).distributor_session;
        if (sessionId) sessions.delete(sessionId);
        await persistSessions();
        setSessionCookie(req, res, "distributor_session", "", 0);
        sendJson(res, 200, { authenticated: false });
        return;
    }

    if (pathname === "/api/admin/session" && req.method === "GET") {
        const sessionId = parseCookies(req.headers.cookie).admin_session;
        sendJson(res, 200, { authenticated: getSession(sessionId)?.role === "admin" });
        return;
    }

    if (pathname === "/api/admin/login" && req.method === "POST") {
        try {
            const body = await readBody(req);
            const credentials = JSON.parse(body.toString("utf8"));
            const email = String(credentials.email || "").trim();
            const password = String(credentials.password || "");
            if (email !== adminEmail || password !== adminPassword) {
                sendJson(res, 401, { error: "Correo o contraseña incorrectos." });
                return;
            }
            const sessionId = crypto.randomBytes(32).toString("hex");
            sessions.set(sessionId, { role: "admin", email, createdAt: Date.now() });
            await persistSessions();
            setSessionCookie(req, res, "admin_session", sessionId, 60 * 60 * 8);
            sendJson(res, 200, { authenticated: true });
        } catch {
            sendJson(res, 400, { error: "Solicitud inválida." });
        }
        return;
    }

    if (pathname === "/api/admin/logout" && req.method === "POST") {
        const sessionId = parseCookies(req.headers.cookie).admin_session;
        if (sessionId) sessions.delete(sessionId);
        await persistSessions();
        setSessionCookie(req, res, "admin_session", "", 0);
        sendJson(res, 200, { authenticated: false });
        return;
    }

    const productMatch = pathname.match(/^\/api\/(admin|distributor)\/products(?:\/([^/]+))?$/);
    if (productMatch && ["POST", "PUT", "DELETE"].includes(req.method)) {
        const role = productMatch[1];
        if (!requireRouteRole(role, req, res)) return;
        const distributors = role === "distributor" ? readDistributors() : null;
        const distributor = distributors
            ? getActiveDistributor(req, distributors)
            : null;
        if (role === "distributor" && !distributor) {
            sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
            return;
        }
        const id = productMatch[2] ? Number(productMatch[2]) : null;

        if (req.method === "DELETE") {
            const products = distributor ? distributor.products : readProducts();
            const index = products.findIndex(product => Number(product.id) === id);
            if (index === -1) { sendJson(res, 404, { error: "Producto no encontrado." }); return; }
            const [removed] = products.splice(index, 1);
            if (distributor) {
                distributor.products = products;
                await writeDistributors(distributors);
            } else {
                await writeProducts(products);
            }
            await removeUnusedUpload(removed.imagen);
            res.writeHead(204);
            res.end();
            return;
        }

        let uploadedImagePath = "";
        try {
            const contentTypeHeader = req.headers["content-type"] || "";
            let fields = {};
            let file = null;
            if (contentTypeHeader.startsWith("multipart/form-data")) {
                const body = await readBody(req, 6 * 1024 * 1024);
                const parsed = parseMultipart(body, contentTypeHeader);
                fields = parsed.fields;
                file = parsed.file;
            } else {
                fields = JSON.parse((await readBody(req)).toString("utf8"));
            }

            if (file && (
                !["image/jpeg", "image/png", "image/webp"].includes(file.mime) ||
                file.content.length > 5 * 1024 * 1024 ||
                !validImageFile(file)
            )) {
                sendJson(res, 400, { error: "La imagen debe ser JPG, PNG o WebP y pesar máximo 5 MB." });
                return;
            }

            const nombre = String(fields.nombre || "").trim();
            const descripcion = String(fields.descripcion || "").trim();
            const precio = Number(fields.precio);
            if (!nombre || !Number.isFinite(precio) || precio < 0.01 || precio > 100000000) {
                sendJson(res, 400, { error: "Revisa el nombre y el precio del producto." });
                return;
            }

            const products = distributor ? distributor.products : readProducts();
            let index = -1;
            if (req.method === "PUT") {
                index = products.findIndex(product => Number(product.id) === id);
                if (index === -1) { sendJson(res, 404, { error: "Producto no encontrado." }); return; }
                if (!file && !products[index].imagen) { sendJson(res, 400, { error: "El producto necesita una imagen." }); return; }
            } else if (!file) {
                sendJson(res, 400, { error: "Debes seleccionar una imagen." });
                return;
            }

            let imagePath = index >= 0 ? products[index].imagen : "";
            const previousImagePath = imagePath;
            if (file) {
                const extension = file.mime === "image/png" ? ".png" : file.mime === "image/webp" ? ".webp" : ".jpg";
                const safeName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${extension}`;
                imagePath = `/uploads/${safeName}`;
                uploadedImagePath = imagePath;
                await saveStoredFile(imagePath, path.join(uploadsDir, safeName), file.content, file.mime);
            }

            if (req.method === "PUT") {
                products[index] = { ...products[index], nombre, descripcion, precio, imagen: imagePath };
                if (distributor) {
                    distributor.products = products;
                    await writeDistributors(distributors);
                } else {
                    await writeProducts(products);
                }
                uploadedImagePath = "";
                if (file) await removeUnusedUpload(previousImagePath);
                sendJson(res, 200, products[index]);
            } else {
                const newId = products.reduce((max, product) => Math.max(max, Number(product.id) || 0), 0) + 1;
                const product = { id: newId, nombre, descripcion, precio, imagen: imagePath };
                products.push(product);
                if (distributor) {
                    distributor.products = products;
                    await writeDistributors(distributors);
                } else {
                    await writeProducts(products);
                }
                uploadedImagePath = "";
                sendJson(res, 201, product);
            }
        } catch (error) {
            if (uploadedImagePath) {
                try {
                    await deleteStoredFile(
                        uploadedImagePath,
                        path.join(uploadsDir, path.basename(uploadedImagePath))
                    );
                } catch (cleanupError) {
                    console.error("No se pudo limpiar la imagen del producto no guardado:", cleanupError.message);
                }
            }
            sendJson(res, 400, { error: error.message || "No se pudo guardar el producto." });
        }
        return;
    }

    if (pathname.startsWith("/uploads/")) {
        const filename = path.basename(pathname);
        const filePath = path.join(uploadsDir, filename);
        try {
            const image = await readStoredFile(`/uploads/${filename}`, filePath, contentType(filePath));
            if (!image) {
                sendJson(res, 404, { error: "Imagen no encontrada." });
                return;
            }
            res.writeHead(200, {
                "Content-Type": image.contentType,
                "Content-Length": image.content.length
            });
            res.end(image.content);
        } catch (error) {
            console.error("No se pudo cargar la imagen:", error.message);
            sendJson(res, 500, { error: "No se pudo cargar la imagen." });
        }
        return;
    }

    let filePath;
    const distributorStoreMatch = pathname.match(/^\/tienda\/([A-Za-z0-9_-]+)\/?$/);
    const distributorStorePage = pathname === "/cliente-distribuidor.html" || pathname === "/cliente-distribuidor";
    const distributorStoreId = distributorStoreMatch?.[1] ||
        (distributorStorePage ? url.searchParams.get("id") : null);
    if (pathname === "/" || pathname === "") filePath = path.join(rootDir, "index.html");
    else if (pathname === "/admin") filePath = path.join(rootDir, "admin.html");
    else if (pathname === "/distributor") filePath = path.join(rootDir, "distributor.html");
    else if (distributorStoreMatch || distributorStorePage) {
        if (!distributorStoreId || !/^[A-Za-z0-9_-]+$/.test(distributorStoreId)) {
            sendJson(res, 400, { error: "El enlace de la tienda está incompleto. Solicita al distribuidor su enlace para clientes." });
            return;
        }
        const distributor = readDistributors().find(item =>
            item.id === distributorStoreId && item.active
        );
        if (!distributor) {
            sendJson(res, 404, { error: "Esta tienda no está disponible." });
            return;
        }
        filePath = path.join(rootDir, "cliente-distribuidor.html");
    }
    else {
        const requestedFile = pathname.replace(/^\/+/, "");
        if (!publicFiles.has(requestedFile)) {
            sendJson(res, 404, { error: "Página no encontrada." });
            return;
        }
        filePath = path.join(rootDir, requestedFile);
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) serveFile(res, filePath);
    else sendJson(res, 404, { error: "Página no encontrada." });
}

const server = http.createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    handleRequest(req, res).catch(error => {
        console.error("Error al procesar la solicitud:", error);
        if (res.headersSent) {
            res.destroy();
            return;
        }
        sendJson(res, 500, { error: "Error interno." });
    });
});

async function startServer() {
    await initializePersistentStorage();
    loadSessions();
    if (!isPersistentStorageEnabled()) {
        console.warn("DATABASE_URL no está configurado; los datos se guardarán en archivos locales.");
    }
    server.listen(PORT, () => {
        console.log(`Servidor disponible en http://localhost:${PORT}`);
    });
}

startServer().catch(async error => {
    console.error("No se pudo inicializar el almacenamiento:", error.message);
    await closeStorage();
    process.exitCode = 1;
});
