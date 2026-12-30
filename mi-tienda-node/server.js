const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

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
    setSequenceAtLeast,
    saveFile: saveStoredFile,
    writeJson
} = require("./storage");

const PORT = Number(process.env.PORT) || 3000;
const rootDir = path.join(__dirname, "..");
const dataDir = path.join(__dirname, "data");
const dataFile = path.join(dataDir, "products.json");
const combosFile = path.join(dataDir, "combos.json");
const paymentAccountsFile = path.join(dataDir, "payment-accounts.json");
const storeBrandingFile = path.join(dataDir, "store-branding.json");
const ordersFile = path.join(dataDir, "orders.json");
const visitsFile = path.join(dataDir, "visits.json");
const orderSequenceFile = path.join(dataDir, "order-sequence.json");
const distributorsFile = path.join(dataDir, "distributors.json");
const sessionsFile = path.join(dataDir, "sessions.json");
const uploadsDir = path.join(__dirname, "uploads");
const receiptsDir = path.join(dataDir, "receipts");
const publicFiles = new Set([
    "index.html", "admin.html", "distributor.html",
    "script.js", "admin.js", "distributor.js",
    "style.css", "admin.css", "robots.txt", "sitemap.xml"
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
        logo: "",
        favicon: "",
        heroImages: []
    }, null, 2));
}
if (!isPersistentStorageEnabled() && !fs.existsSync(ordersFile)) fs.writeFileSync(ordersFile, "[]");
if (!isPersistentStorageEnabled() && !fs.existsSync(distributorsFile)) fs.writeFileSync(distributorsFile, "[]");
if (!isPersistentStorageEnabled() && !fs.existsSync(combosFile)) fs.writeFileSync(combosFile, "[]");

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

function readCombos() {
    return readJson("combos", combosFile, []);
}

function writeCombos(combos) {
    return writeJson("combos", combosFile, combos);
}

function readOrders() {
    return readJson("orders", ordersFile, []);
}

function readVisits() {
    const visits = readJson("visits", visitsFile, { totalByStore: {}, daily: {} });
    if (!visits || typeof visits !== "object") return { totalByStore: {}, daily: {} };
    return {
        totalByStore: visits.totalByStore && typeof visits.totalByStore === "object" ? visits.totalByStore : {},
        daily: visits.daily && typeof visits.daily === "object" ? visits.daily : {}
    };
}

function writeVisits(visits) {
    return writeJson("visits", visitsFile, visits);
}

function pruneVisitDays(daily, keepDays = 30) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const minDate = new Date(today.getTime() - (keepDays - 1) * 86400000).toISOString().slice(0, 10);
    for (const date of Object.keys(daily)) {
        if (date < minDate) delete daily[date];
    }
}

async function recordStoreVisit(storeKey) {
    const key = String(storeKey || "main");
    const visits = readVisits();
    visits.totalByStore[key] = (Number(visits.totalByStore[key]) || 0) + 1;
    const todayKey = new Date().toISOString().slice(0, 10);
    const today = visits.daily[todayKey] && typeof visits.daily[todayKey] === "object" ? visits.daily[todayKey] : {};
    today[key] = (Number(today[key]) || 0) + 1;
    visits.daily[todayKey] = today;
    pruneVisitDays(visits.daily);
    await writeVisits(visits);
    return visits;
}

function writeOrders(orders) {
    return writeJson("orders", ordersFile, orders);
}

function countOrderedUnitsByProduct(orders) {
    const counts = new Map();
    for (const order of Array.isArray(orders) ? orders : []) {
        if (!order || !Array.isArray(order.productos)) continue;
        for (const item of order.productos) {
            const productId = String(item?.id ?? "");
            const quantity = Math.max(1, Math.trunc(Number(item?.cantidad) || 1));
            if (!productId) continue;
            const key = item?.tipo === "combo" ? `combo:${productId}` : productId;
            counts.set(key, (counts.get(key) || 0) + quantity);
        }
    }
    return counts;
}

function buildOrderStats(orders, options = {}) {
    const list = Array.isArray(orders) ? orders : [];
    const delivered = list.filter(order => order.status === "delivered");
    const pending = list.filter(order => order.status !== "delivered");
    const sumTotal = (items) => items.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const totalRevenue = sumTotal(list);
    const unitsSold = list.reduce((sum, order) => sum + (Array.isArray(order.productos)
        ? order.productos.reduce((acc, item) => acc + (Number(item.cantidad) || 0), 0)
        : 0), 0);
    const itemProfit = item => {
        const cantidad = Number(item?.cantidad) || 0;
        const precio = Number(item?.precio) || 0;
        const costo = Number(item?.precioAdmin);
        if (!Number.isFinite(costo) || costo < 0) return 0;
        return (precio - costo) * cantidad;
    };
    const orderProfit = order => (Array.isArray(order?.productos)
        ? order.productos.reduce((acc, item) => acc + itemProfit(item), 0)
        : 0);
    let totalProfit = 0;
    let deliveredProfit = 0;
    let pendingProfit = 0;
    for (const order of list) {
        const profit = orderProfit(order);
        totalProfit += profit;
        if (order.status === "delivered") deliveredProfit += profit;
        else pendingProfit += profit;
    }

    const days = 14;
    const toDayKey = date => date.toISOString().slice(0, 10);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const daily = [];
    for (let index = days - 1; index >= 0; index -= 1) {
        daily.push({ date: toDayKey(new Date(today.getTime() - index * 86400000)), orders: 0, revenue: 0, ganancia: 0 });
    }
    const dailyByKey = new Map(daily.map(item => [item.date, item]));
    for (const order of list) {
        const time = Date.parse(order?.createdAt || "");
        if (!Number.isFinite(time)) continue;
        const item = dailyByKey.get(toDayKey(new Date(time)));
        if (!item) continue;
        item.orders += 1;
        item.revenue += Number(order.total) || 0;
        item.ganancia += orderProfit(order);
    }

    const last7 = daily.slice(-7).reduce((sum, item) => sum + item.revenue, 0);
    const prev7 = daily.slice(-14, -7).reduce((sum, item) => sum + item.revenue, 0);
    const trendPercent = prev7 > 0
        ? Math.round(((last7 - prev7) / prev7) * 100)
        : (last7 > 0 ? 100 : 0);

    const productMap = new Map();
    for (const order of list) {
        for (const item of Array.isArray(order.productos) ? order.productos : []) {
            const key = String(item?.id ?? item?.nombre ?? "");
            if (!key) continue;
            const current = productMap.get(key) || { nombre: String(item?.nombre || "Producto"), unidades: 0, ingresos: 0, ganancia: 0 };
            current.unidades += Number(item?.cantidad) || 0;
            current.ingresos += Number(item?.subtotal) || 0;
            current.ganancia += itemProfit(item);
            productMap.set(key, current);
        }
    }
    const topProducts = [...productMap.values()]
        .sort((left, right) => right.ingresos - left.ingresos)
        .slice(0, 6);

    const paymentMap = new Map();
    for (const order of list) {
        const key = String(order.metodoPagoNombre || order.metodoPago || "Otro");
        const current = paymentMap.get(key) || { nombre: key, pedidos: 0, ingresos: 0, ganancia: 0 };
        current.pedidos += 1;
        current.ingresos += Number(order.total) || 0;
        current.ganancia += orderProfit(order);
        paymentMap.set(key, current);
    }
    const paymentMethods = [...paymentMap.values()].sort((left, right) => right.ingresos - left.ingresos);

    let distributors = null;
    if (options.includeDistributors) {
        const distributorMap = new Map();
        for (const order of list) {
            const key = String(order.distributorId || "principal");
            const nombre = String(order.distributorName || "Tienda principal");
            const current = distributorMap.get(key) || { id: key, nombre, pedidos: 0, ingresos: 0, ganancia: 0 };
            current.pedidos += 1;
            current.ingresos += Number(order.total) || 0;
            current.ganancia += orderProfit(order);
            distributorMap.set(key, current);
        }
        distributors = [...distributorMap.values()].sort((left, right) => right.ingresos - left.ingresos);
    }

    let visits = null;
    const visitsData = options.visits || null;
    if (visitsData) {
        const visitScope = options.visitStoreKey || null;
        const inScope = key => !visitScope || key === visitScope;
        const totalByStore = visitsData.totalByStore && typeof visitsData.totalByStore === "object"
            ? visitsData.totalByStore
            : {};
        let totalVisits = 0;
        for (const [key, count] of Object.entries(totalByStore)) {
            if (inScope(key)) totalVisits += Number(count) || 0;
        }
        const visitsDaily = [];
        const todayDate = new Date();
        todayDate.setUTCHours(0, 0, 0, 0);
        for (let index = 13; index >= 0; index -= 1) {
            const date = toDayKey(new Date(todayDate.getTime() - index * 86400000));
            const dayData = visitsData.daily && visitsData.daily[date] && typeof visitsData.daily[date] === "object"
                ? visitsData.daily[date]
                : {};
            let count = 0;
            for (const [key, value] of Object.entries(dayData)) {
                if (inScope(key)) count += Number(value) || 0;
            }
            visitsDaily.push({ date, count });
        }
        visits = {
            total: totalVisits,
            today: visitsDaily.length ? visitsDaily[visitsDaily.length - 1].count : 0,
            daily: visitsDaily,
            conversion: (() => {
                const ordersLast14 = daily.reduce((sum, dia) => sum + (Number(dia.orders) || 0), 0);
                const visitsLast14 = visitsDaily.reduce((sum, dia) => sum + (Number(dia.count) || 0), 0);
                if (visitsLast14 <= 0) return 0;
                return Math.min(100, Math.round((ordersLast14 / visitsLast14) * 1000) / 10);
            })()
        };
        if (distributors) {
            distributors = distributors.map(item => ({
                ...item,
                visitas: Number(totalByStore[item.id === "principal" ? "main" : item.id]) || 0
            }));
        }
    }

    return {
        totals: {
            orders: list.length,
            delivered: delivered.length,
            pending: pending.length,
            revenue: totalRevenue,
            deliveredRevenue: sumTotal(delivered),
            pendingRevenue: sumTotal(pending),
            ganancia: totalProfit,
            deliveredGanancia: deliveredProfit,
            pendingGanancia: pendingProfit,
            unitsSold,
            averageTicket: list.length ? Math.round(totalRevenue / list.length) : 0
        },
        trend: { last7, prev7, percent: trendPercent },
        daily,
        topProducts,
        paymentMethods,
        distributors,
        visits
    };
}

function productDistributorPrice(product) {
    const value = Number(product?.precioDistribuidor);
    if (Number.isFinite(value) && value > 0) return value;
    return Number(product?.precio) || 0;
}

function withDistributorPricingFields(product) {
    if (!product || typeof product !== "object") return product;
    const precio = Number(product.precio) || 0;
    const precioAdmin = Number.isFinite(Number(product.precioAdmin)) && Number(product.precioAdmin) > 0
        ? Number(product.precioAdmin)
        : precio;
    return { ...product, precioAdmin, precioEditableLocal: Number(product.precio) !== precioAdmin };
}

function publicProduct(product) {
    if (!product || typeof product !== "object") return product;
    const { precioDistribuidor, precioEditablePorDistribuidor, precioAdmin, precioEditableLocal, ...rest } = product;
    return rest;
}

const MAX_CATEGORIA_LENGTH = 40;
const MAX_SERVICIOS = 12;
const MAX_SERVICIO_LENGTH = 60;

function normalizeCategoria(value) {
    return String(value || "").trim().replace(/\s+/g, " ").slice(0, MAX_CATEGORIA_LENGTH);
}

function normalizeServicios(value) {
    let list = value;
    if (typeof value === "string") {
        list = value.split(/[\n,;]+/);
    }
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const servicios = [];
    for (const item of list) {
        const name = String(item ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_SERVICIO_LENGTH);
        if (!name) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        servicios.push(name);
        if (servicios.length >= MAX_SERVICIOS) break;
    }
    return servicios;
}

function normalizeDescuento(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const descuento = Number(value);
    if (!Number.isFinite(descuento) || descuento <= 0 || descuento >= 100) return null;
    return Math.round(descuento * 100) / 100;
}

function parseBooleanField(value) {
    return value === true || value === "true" || value === "on" || value === 1 || value === "1";
}

async function ensureDistributorCatalogSync() {
    const products = readProducts();
    const list = readDistributors();
    let changed = false;
    for (const distributor of list) {
        if (!Array.isArray(distributor.products)) continue;
        for (const product of products) {
            const newAdmin = productDistributorPrice(product);
            const index = distributor.products.findIndex(item => Number(item?.id) === Number(product.id));
            if (index === -1) {
                distributor.products.push({
                    id: product.id,
                    nombre: product.nombre,
                    descripcion: product.descripcion,
                    categoria: product.categoria || "",
                    imagen: product.imagen,
                    precio: newAdmin,
                    precioAdmin: newAdmin
                });
                changed = true;
                continue;
            }
            const item = distributor.products[index];
            const previousAdmin = Number.isFinite(Number(item.precioAdmin)) && Number(item.precioAdmin) > 0
                ? Number(item.precioAdmin)
                : Number(item.precio) || 0;
            const currentPrice = Number(item.precio) || 0;
            const precio = currentPrice === previousAdmin ? newAdmin : currentPrice;
            if (item.nombre !== product.nombre
                || item.descripcion !== product.descripcion
                || (item.categoria || "") !== (product.categoria || "")
                || item.imagen !== product.imagen
                || Number(item.precioAdmin) !== newAdmin
                || Number(item.precio) !== precio) {
                distributor.products[index] = {
                    ...item,
                    nombre: product.nombre,
                    descripcion: product.descripcion,
                    categoria: product.categoria || "",
                    imagen: product.imagen,
                    precioAdmin: newAdmin,
                    precio
                };
                changed = true;
            }
        }
    }
    if (changed) await writeDistributors(list);
}

async function syncComboToDistributors(combo, action) {
    if (!combo) return;
    const list = readDistributors();
    let changed = false;
    for (const distributor of list) {
        if (!Array.isArray(distributor.combos)) continue;
        if (action === "delete") {
            const before = distributor.combos.length;
            distributor.combos = distributor.combos.filter(item => Number(item?.id) !== Number(combo.id));
            if (distributor.combos.length !== before) changed = true;
            continue;
        }
        if (action === "create") {
            if (distributor.combos.some(item => Number(item?.id) === Number(combo.id))) continue;
            const precioAdmin = productDistributorPrice(combo);
            distributor.combos.push({
                id: combo.id,
                nombre: combo.nombre,
                descripcion: combo.descripcion,
                servicios: combo.servicios || [],
                descuento: combo.descuento ?? null,
                destacado: Boolean(combo.destacado),
                imagen: combo.imagen,
                precio: precioAdmin,
                precioAdmin
            });
            changed = true;
            continue;
        }
        distributor.combos = distributor.combos.map(item => {
            if (Number(item?.id) !== Number(combo.id)) return item;
            changed = true;
            const previousAdmin = Number.isFinite(Number(item.precioAdmin)) && Number(item.precioAdmin) > 0
                ? Number(item.precioAdmin)
                : Number(item.precio) || 0;
            const newAdmin = productDistributorPrice(combo);
            const currentPrice = Number(item.precio) || 0;
            const precio = currentPrice === previousAdmin ? newAdmin : currentPrice;
            return {
                ...item,
                nombre: combo.nombre,
                descripcion: combo.descripcion,
                servicios: combo.servicios || [],
                descuento: combo.descuento ?? null,
                destacado: Boolean(combo.destacado),
                imagen: combo.imagen,
                precioAdmin: newAdmin,
                precio
            };
        });
    }
    if (changed) await writeDistributors(list);
}

async function syncProductToDistributors(product, action) {
    if (!product) return;
    const list = readDistributors();
    let changed = false;
    for (const distributor of list) {
        if (!Array.isArray(distributor.products)) continue;
        if (action === "delete") {
            const before = distributor.products.length;
            distributor.products = distributor.products.filter(item => Number(item?.id) !== Number(product.id));
            if (distributor.products.length !== before) changed = true;
            continue;
        }
        if (action === "create") {
            if (distributor.products.some(item => Number(item?.id) === Number(product.id))) continue;
            const precioAdmin = productDistributorPrice(product);
            distributor.products.push({
                id: product.id,
                nombre: product.nombre,
                descripcion: product.descripcion,
                imagen: product.imagen,
                precio: precioAdmin,
                precioAdmin
            });
            changed = true;
            continue;
        }
        distributor.products = distributor.products.map(item => {
            if (Number(item?.id) !== Number(product.id)) return item;
            changed = true;
            const previousAdmin = Number.isFinite(Number(item.precioAdmin)) && Number(item.precioAdmin) > 0
                ? Number(item.precioAdmin)
                : Number(item.precio) || 0;
            const newAdmin = productDistributorPrice(product);
            const currentPrice = Number(item.precio) || 0;
            const precio = currentPrice === previousAdmin ? newAdmin : currentPrice;
            return {
                ...item,
                nombre: product.nombre,
                descripcion: product.descripcion,
                categoria: product.categoria || "",
                imagen: product.imagen,
                precioAdmin: newAdmin,
                precio
            };
        });
    }
    if (changed) await writeDistributors(list);
}

function sortProductsByName(products) {
    return [...products].sort((left, right) =>
        String(left?.nombre || "").localeCompare(String(right?.nombre || ""), "es", { sensitivity: "base" })
    );
}

function withProductPurchaseCounts(products, orders, esCombo = false) {
    const counts = orders ? countOrderedUnitsByProduct(orders) : null;
    const prefijo = esCombo ? "combo:" : "";
    const withCounts = (Array.isArray(products) ? products : []).map(product => ({
        ...product,
        compras: counts ? (counts.get(`${prefijo}${String(product?.id ?? "")}`) || 0) : (Number(product?.compras) || 0)
    }));
    return sortProductsByName(withCounts);
}

const DISTRIBUTOR_EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function isValidDistributorEmail(email) {
    const value = String(email || "").trim();
    return value.length > 0 && value.length <= 254 && DISTRIBUTOR_EMAIL_PATTERN.test(value);
}

function slugifyDistributorName(name, fallback = "") {
    const base = String(name || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/g, "");
    return base || String(fallback || "").replace(/[^A-Za-z0-9_-]+/g, "-").toLowerCase();
}

function buildUniqueDistributorSlug(name, distributors, currentId = null) {
    const list = Array.isArray(distributors) ? distributors : [];
    const base = slugifyDistributorName(name, `tienda-${crypto.randomBytes(4).toString("hex")}`) || `tienda-${crypto.randomBytes(4).toString("hex")}`;
    const taken = new Set(
        list
            .filter(item => item && item.id !== currentId)
            .map(item => String(item.slug || "").toLowerCase())
            .filter(Boolean)
    );
    let slug = base;
    let suffix = 2;
    while (taken.has(slug)) {
        slug = `${base}-${suffix}`;
        suffix += 1;
    }
    return slug;
}

function distributorStoreSlug(distributor) {
    if (!distributor) return "";
    return distributor.slug || slugifyDistributorName(distributor.name, distributor.id);
}

function findActiveDistributorByStoreKey(distributors, key) {
    const value = String(key || "").trim();
    if (!value) return null;
    return (Array.isArray(distributors) ? distributors : []).find(item =>
        item && item.active && (item.id === value || distributorStoreSlug(item) === value)
    ) || null;
}

async function migrateDistributorSlugs() {
    const distributors = readDistributors();
    let updated = false;
    for (const distributor of distributors) {
        const expected = buildUniqueDistributorSlug(distributor.name, distributors, distributor.id);
        if (!distributor.slug || distributor.slug !== expected) {
            distributor.slug = expected;
            updated = true;
        }
    }
    if (updated) await writeDistributors(distributors);
    return distributors;
}

function readDistributors() {
    const distributors = readJson("distributors", distributorsFile, []);
    const needsCatalog = distributors.some(distributor => !Array.isArray(distributor.products));
    const needsCombos = distributors.some(distributor => !Array.isArray(distributor.combos));
    const needsAccounts = distributors.some(distributor =>
        !distributor.paymentAccounts || typeof distributor.paymentAccounts !== "object"
    );
    const needsStorefront = distributors.some(distributor =>
        !distributor.storefront || typeof distributor.storefront !== "object"
    );
    if (!needsCatalog && !needsCombos && !needsAccounts && !needsStorefront) return distributors;

    const initialCatalog = needsCatalog ? readProducts() : [];
    const initialCombos = needsCombos ? readCombos() : [];
    const initialAccounts = needsAccounts ? readPaymentAccounts() : {};
    let updated = false;
    for (const distributor of distributors) {
        if (!Array.isArray(distributor.products)) {
            distributor.products = initialCatalog.map(product => ({ ...product }));
            updated = true;
        }
        if (!Array.isArray(distributor.combos)) {
            distributor.combos = initialCombos.map(combo => {
                const { precioDistribuidor, ...resto } = combo;
                const precioAdmin = productDistributorPrice(combo);
                return { ...resto, precio: precioAdmin, precioAdmin };
            });
            updated = true;
        }
        if (!distributor.paymentAccounts || typeof distributor.paymentAccounts !== "object") {
            distributor.paymentAccounts = emptyDistributorPaymentAccounts(initialAccounts);
            updated = true;
        } else {
            ensurePaymentMethodColors(distributor.paymentAccounts);
        }
        if (!distributor.storefront || typeof distributor.storefront !== "object") {
            distributor.storefront = { name: distributor.name || "Tienda de distribuidor", logo: "", favicon: "", heroImages: [] };
            updated = true;
        } else {
            if (typeof distributor.storefront.favicon !== "string") {
                distributor.storefront.favicon = "";
                updated = true;
            }
            if (!Array.isArray(distributor.storefront.heroImages)) {
                distributor.storefront.heroImages = [];
                updated = true;
            }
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
    const { passwordHash, products, combos, paymentAccounts, storefront, ...safeDistributor } = distributor;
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
        distributor.storefront?.logo === imagePath ||
        distributor.storefront?.favicon === imagePath ||
        (Array.isArray(distributor.storefront?.heroImages) && distributor.storefront.heroImages.includes(imagePath))
    );
    const mainBranding = readStoreBranding();
    const isUsedByMainStore = mainBranding.logo === imagePath || mainBranding.favicon === imagePath ||
        (Array.isArray(mainBranding.heroImages) && mainBranding.heroImages.includes(imagePath));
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

const PAYMENT_METHOD_COLORS = [
    "#e11d48", "#7c3aed", "#0891b2", "#059669", "#d97706",
    "#dc2626", "#4f46e5", "#0d9488", "#db2777", "#2563eb"
];

function nextPaymentMethodColor(usedColors) {
    const used = usedColors instanceof Set ? usedColors : new Set();
    const free = PAYMENT_METHOD_COLORS.find(color => !used.has(color.toLowerCase()));
    if (free) return free;
    return PAYMENT_METHOD_COLORS[used.size % PAYMENT_METHOD_COLORS.length];
}

function ensurePaymentMethodColors(accounts) {
    if (!accounts || typeof accounts !== "object") return accounts;
    const methods = Array.isArray(accounts.metodosAdicionales) ? accounts.metodosAdicionales : [];
    const used = new Set(
        methods
            .map(method => String(method?.color || "").trim().toLowerCase())
            .filter(Boolean)
    );
    accounts.metodosAdicionales = methods.map(method => {
        if (!method || typeof method !== "object") return method;
        const color = /^#[0-9a-fA-F]{6}$/.test(String(method.color || ""))
            ? method.color
            : nextPaymentMethodColor(used);
        used.add(String(color).toLowerCase());
        return { ...method, color };
    });
    return accounts;
}

function readPaymentAccounts() {
    return ensurePaymentMethodColors(readJson("paymentAccounts", paymentAccountsFile, {
        nequiNombre: "Nequi",
        nequi: process.env.PAYMENT_NEQUI || "",
        daviplataNombre: "Daviplata",
        daviplata: "",
        brebNombre: "Bre-B",
        breb: "",
        whatsapp: "573134875438",
        metodosAdicionales: []
    }));
}

function writePaymentAccounts(accounts) {
    return writeJson("paymentAccounts", paymentAccountsFile, accounts);
}

function normalizeHeroImages(value) {
    const list = Array.isArray(value) ? value : [];
    return Array.from({ length: 4 }, (_, index) => {
        const item = list[index];
        return typeof item === "string" ? item : "";
    });
}

function readStoreBranding() {
    const branding = readJson("storeBranding", storeBrandingFile, {
        name: "Mi Tienda de Streaming",
        logo: "",
        favicon: "",
        heroImages: []
    });
    if (!branding || typeof branding !== "object") {
        return { name: "Mi Tienda de Streaming", logo: "", favicon: "", heroImages: normalizeHeroImages([]) };
    }
    return {
        name: typeof branding.name === "string" ? branding.name : "Mi Tienda de Streaming",
        logo: typeof branding.logo === "string" ? branding.logo : "",
        favicon: typeof branding.favicon === "string" ? branding.favicon : "",
        heroImages: normalizeHeroImages(branding.heroImages)
    };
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

function parseMultipartFiles(buffer, contentType) {
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundaryMatch) throw new Error("Solicitud multipart inválida.");
    const boundary = Buffer.from(`--${boundaryMatch[1] || boundaryMatch[2]}`);
    const fields = {};
    const files = [];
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
            files.push({ fieldName: name, name: filenameMatch[1], mime: mimeMatch ? mimeMatch[1].trim() : "", content });
        } else if (name) {
            fields[name] = content.toString("utf8");
        }
        position = nextBoundary + 2;
    }
    return { fields, files };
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
        ".json": "application/json; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
        ".txt": "text/plain; charset=utf-8"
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
        try {
            sendJson(res, 200, withProductPurchaseCounts(readProducts(), readOrders()).map(publicProduct));
        } catch { sendJson(res, 500, { error: "No se pudo leer el catálogo." }); }
        return;
    }

    if (pathname === "/api/combos" && req.method === "GET") {
        try {
            sendJson(res, 200, withProductPurchaseCounts(readCombos(), readOrders(), true).map(publicProduct));
        } catch { sendJson(res, 500, { error: "No se pudo leer los combos." }); }
        return;
    }

    if (pathname === "/api/admin/combos" && req.method === "GET") {
        if (!requireAdmin(req, res)) return;
        try { sendJson(res, 200, readCombos()); }
        catch { sendJson(res, 500, { error: "No se pudo leer los combos." }); }
        return;
    }

    if (pathname === "/api/distributor/combos" && req.method === "GET") {
        if (!requireDistributor(req, res)) return;
        try {
            const distributor = getActiveDistributor(req);
            if (!distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const distributorOrders = readOrders().filter(order => order.distributorId === distributor.id);
            sendJson(res, 200, withProductPurchaseCounts(
                (distributor.combos || []).map(withDistributorPricingFields),
                distributorOrders,
                true
            ));
        } catch {
            sendJson(res, 500, { error: "No se pudo leer los combos del distribuidor." });
        }
        return;
    }

    if (pathname === "/api/admin/products" && req.method === "GET") {
        if (!requireAdmin(req, res)) return;
        try { sendJson(res, 200, readProducts()); }
        catch { sendJson(res, 500, { error: "No se pudo leer el catálogo." }); }
        return;
    }

    if (pathname === "/api/admin/distributor-prices" && req.method === "PUT") {
        if (!requireAdmin(req, res)) return;
        try {
            const data = JSON.parse((await readBody(req, 128 * 1024)).toString("utf8"));
            const items = Array.isArray(data.items) ? data.items : [];
            const products = readProducts();
            const combos = readCombos();
            const pricesById = new Map();
            const comboPricesById = new Map();
            for (const item of items) {
                const esCombo = item?.tipo === "combo";
                const catalogo = esCombo ? combos : products;
                const entry = catalogo.find(product => Number(product.id) === Number(item?.id));
                if (!entry) continue;
                const price = Number(item?.precioDistribuidor);
                if (!Number.isFinite(price) || price < 0.01 || price > 100000000) {
                    sendJson(res, 400, { error: "Revisa los precios para distribuidores." });
                    return;
                }
                entry.precioDistribuidor = price;
                (esCombo ? comboPricesById : pricesById).set(Number(entry.id), price);
            }
            if (!pricesById.size && !comboPricesById.size) {
                sendJson(res, 400, { error: "No hay productos para actualizar." });
                return;
            }
            if (pricesById.size) await writeProducts(products);
            if (comboPricesById.size) await writeCombos(combos);
            const distributors = readDistributors();
            let distributorsChanged = false;
            for (const distributor of distributors) {
                if (Array.isArray(distributor.products)) {
                    distributor.products = distributor.products.map(product => {
                        const newAdminPrice = pricesById.get(Number(product.id));
                        if (newAdminPrice === undefined) return product;
                        distributorsChanged = true;
                        const previousAdmin = Number.isFinite(Number(product.precioAdmin)) && Number(product.precioAdmin) > 0
                            ? Number(product.precioAdmin)
                            : Number(product.precio) || 0;
                        const currentPrice = Number(product.precio) || 0;
                        const precio = currentPrice === previousAdmin ? newAdminPrice : currentPrice;
                        return { ...product, precioAdmin: newAdminPrice, precio };
                    });
                }
                if (Array.isArray(distributor.combos)) {
                    distributor.combos = distributor.combos.map(combo => {
                        const newAdminPrice = comboPricesById.get(Number(combo.id));
                        if (newAdminPrice === undefined) return combo;
                        distributorsChanged = true;
                        const previousAdmin = Number.isFinite(Number(combo.precioAdmin)) && Number(combo.precioAdmin) > 0
                            ? Number(combo.precioAdmin)
                            : Number(combo.precio) || 0;
                        const currentPrice = Number(combo.precio) || 0;
                        const precio = currentPrice === previousAdmin ? newAdminPrice : currentPrice;
                        return { ...combo, precioAdmin: newAdminPrice, precio };
                    });
                }
            }
            if (distributorsChanged) await writeDistributors(distributors);
            sendJson(res, 200, {
                updated: pricesById.size + comboPricesById.size,
                products: products.map(product => ({
                    id: product.id,
                    nombre: product.nombre,
                    precio: product.precio,
                    precioDistribuidor: product.precioDistribuidor ?? null
                })),
                combos: combos.map(combo => ({
                    id: combo.id,
                    nombre: combo.nombre,
                    precio: combo.precio,
                    precioDistribuidor: combo.precioDistribuidor ?? null
                }))
            });
        } catch (error) {
            console.error("No se pudieron guardar los precios para distribuidores:", error.message);
            sendJson(res, 500, { error: "No se pudieron guardar los precios para distribuidores." });
        }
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
            const distributorOrders = readOrders().filter(order => order.distributorId === distributor.id);
            sendJson(res, 200, withProductPurchaseCounts(
                distributor.products.map(withDistributorPricingFields),
                distributorOrders
            ));
        } catch {
            sendJson(res, 500, { error: "No se pudo leer el catálogo del distribuidor." });
        }
        return;
    }

    const publicStoreMatch = pathname.match(/^\/api\/store\/([A-Za-z0-9_-]+)$/);
    if (publicStoreMatch && req.method === "GET") {
        try {
            const distributor = findActiveDistributorByStoreKey(readDistributors(), publicStoreMatch[1]);
            if (!distributor) {
                sendJson(res, 404, { error: "Esta tienda no está disponible." });
                return;
            }
            res.setHeader("Cache-Control", "no-store");
            const distributorOrders = readOrders().filter(order => order.distributorId === distributor.id);
            sendJson(res, 200, {
                id: distributor.id,
                name: distributor.storefront.name || distributor.name,
                branding: distributor.storefront,
                products: withProductPurchaseCounts(distributor.products, distributorOrders).map(publicProduct),
                combos: withProductPurchaseCounts(distributor.combos || [], distributorOrders, true).map(publicProduct),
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
        let uploadedFavicon = "";
        let brandingSaved = false;
        try {
            const contentTypeHeader = req.headers["content-type"] || "";
            if (!contentTypeHeader.startsWith("multipart/form-data")) {
                sendJson(res, 415, { error: "Envía el nombre, el logo y el favicon en formato de formulario." });
                return;
            }
            const body = await readBody(req, 12 * 1024 * 1024);
            const { fields, files } = parseMultipartFiles(body, contentTypeHeader);
            const logoFile = files.find(file => file.fieldName === "logo") || null;
            const faviconFile = files.find(file => file.fieldName === "favicon") || null;
            const heroFields = ["hero1", "hero2", "hero3", "hero4"];
            const heroFiles = heroFields.map(name => files.find(file => file.fieldName === name) || null);
            const allowedFiles = new Set([logoFile, faviconFile, ...heroFiles].filter(Boolean));
            const unexpectedFile = files.find(file => !allowedFiles.has(file));
            if (unexpectedFile) {
                sendJson(res, 400, { error: "Archivo no permitido en la identidad de la tienda." });
                return;
            }
            const name = String(fields.name || "").trim();
            if (!name || name.length > 100) {
                sendJson(res, 400, { error: "El nombre de la tienda es obligatorio y debe tener hasta 100 caracteres." });
                return;
            }
            for (const [label, file] of [
                ["El logo", logoFile],
                ["El favicon", faviconFile],
                ...heroFiles.map((file, index) => [`La imagen del banner ${index + 1}`, file])
            ]) {
                if (file && (
                    !["image/jpeg", "image/png", "image/webp"].includes(file.mime) ||
                    file.content.length > 5 * 1024 * 1024 ||
                    !validImageFile(file)
                )) {
                    sendJson(res, 400, { error: `${label} debe ser una imagen JPG, PNG o WebP válida de máximo 5 MB.` });
                    return;
                }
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
            const oldFavicon = currentBranding.favicon || "";
            const previousHeroImages = normalizeHeroImages(currentBranding.heroImages);
            const heroImages = [...previousHeroImages];
            const uploadedHeroImages = [];
            for (let index = 0; index < heroFields.length; index += 1) {
                const slot = index + 1;
                if (fields[`removeHero${slot}`] === "true") heroImages[index] = "";
                const heroFile = heroFiles[index];
                if (heroFile) {
                    const savedHero = await saveImageUpload(heroFile);
                    uploadedHeroImages[index] = savedHero;
                    heroImages[index] = savedHero;
                }
            }
            const branding = {
                name,
                logo: fields.removeLogo === "true" ? "" : oldLogo,
                favicon: fields.removeFavicon === "true" ? "" : oldFavicon,
                heroImages
            };
            if (logoFile) {
                uploadedLogo = await saveImageUpload(logoFile);
                branding.logo = uploadedLogo;
            }
            if (faviconFile) {
                uploadedFavicon = await saveImageUpload(faviconFile);
                branding.favicon = uploadedFavicon;
            }

            if (storeBrandingRole === "admin") {
                await writeStoreBranding(branding);
            } else {
                distributor.storefront = branding;
                await writeDistributors(distributors);
            }
            brandingSaved = true;
            if (oldLogo && oldLogo !== branding.logo) await removeUnusedUpload(oldLogo);
            if (oldFavicon && oldFavicon !== branding.favicon) await removeUnusedUpload(oldFavicon);
            for (let index = 0; index < previousHeroImages.length; index += 1) {
                const oldHero = previousHeroImages[index];
                if (oldHero && oldHero !== heroImages[index]) await removeUnusedUpload(oldHero);
            }
            sendJson(res, 200, branding);
        } catch (error) {
            if (!brandingSaved) {
                for (const uploaded of [uploadedLogo, uploadedFavicon, ...uploadedHeroImages]) {
                    if (!uploaded) continue;
                    try {
                        await deleteStoredFile(uploaded, path.join(uploadsDir, path.basename(uploaded)));
                    } catch (cleanupError) {
                        if (cleanupError.code !== "ENOENT") {
                            console.error("No se pudo limpiar la imagen no guardada:", cleanupError.message);
                        }
                    }
                }
            }
            console.error("No se pudo guardar la identidad de la tienda:", error.message);
            sendJson(res, 500, {
                error: brandingSaved
                    ? "La identidad se guardó, pero no se pudo limpiar la imagen anterior."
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
            const colorsById = new Map(
                (Array.isArray(currentAccounts?.metodosAdicionales) ? currentAccounts.metodosAdicionales : [])
                    .filter(method => method && method.id && /^#[0-9a-fA-F]{6}$/.test(String(method.color || "")))
                    .map(method => [String(method.id), String(method.color)])
            );
            const usedColors = new Set(
                additionalMethods
                    .map(method => String(method?.color || colorsById.get(String(method?.id || "")) || "").trim().toLowerCase())
                    .filter(color => /^#[0-9a-f]{6}$/.test(color))
            );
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
                const requestedColor = String(method.color || colorsById.get(id) || "");
                const color = /^#[0-9a-fA-F]{6}$/.test(requestedColor)
                    ? requestedColor
                    : nextPaymentMethodColor(usedColors);
                usedColors.add(color.toLowerCase());
                normalizedMethods.push({ id, nombre, cuenta, color });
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
                ? findActiveDistributorByStoreKey(readDistributors(), storefrontOrderMatch[1])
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
            const referencia = String(fields.referencia || "").trim().slice(0, 60);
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
            const combos = storeDistributor ? (storeDistributor.combos || []) : readCombos();
            const lineItems = [];
            for (const item of payload.productos) {
                const esCombo = item?.tipo === "combo";
                const catalogo = esCombo ? combos : products;
                const producto = catalogo.find(entry => Number(entry.id) === Number(item.id));
                const cantidad = Number(item.cantidad);
                if (!producto || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 99) {
                    sendJson(res, 400, { error: "El carrito contiene un producto o cantidad inválidos." });
                    return;
                }
                if (producto.agotado) {
                    const etiqueta = esCombo ? "El combo" : "";
                    sendJson(res, 400, { error: `${etiqueta ? `${etiqueta} «${producto.nombre}» está agotado` : `«${producto.nombre}» está agotado`}. Quítalo del carrito para continuar.` });
                    return;
                }
                const lineItem = {
                    id: producto.id,
                    nombre: String(producto.nombre),
                    cantidad,
                    precio: Number(producto.precio),
                    subtotal: Number(producto.precio) * cantidad
                };
                if (esCombo) lineItem.tipo = "combo";
                if (storeDistributor) {
                    const precioAdmin = Number(producto.precioAdmin);
                    lineItem.precioAdmin = Number.isFinite(precioAdmin) && precioAdmin > 0
                        ? precioAdmin
                        : Number(producto.precio) || 0;
                }
                lineItems.push(lineItem);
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
                referencia: referencia || null,
                trackingTokenHash: crypto.createHash("sha256").update(trackingToken).digest("hex"),
                productos: lineItems,
                total: lineItems.reduce((sum, item) => sum + item.subtotal, 0),
                createdAt: new Date().toISOString(),
                comprobante: null,
                status: "pending"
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
            sendJson(res, 201, {
                id: order.id,
                trackingToken,
                metodoPago,
                metodoPagoNombre,
                cuentaPago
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
                deliveryText: order.deliveryText || ""
            });
        } catch {
            sendJson(res, 500, { error: "No se pudo consultar el pedido." });
        }
        return;
    }

    if (pathname === "/api/visits" && req.method === "POST") {
        try {
            const data = JSON.parse((await readBody(req, 8 * 1024)).toString("utf8"));
            const requested = String(data.store || "main").trim();
            let storeKey = "main";
            if (requested && requested !== "main") {
                const distributor = findActiveDistributorByStoreKey(readDistributors(), requested);
                if (!distributor) {
                    sendJson(res, 200, { recorded: false });
                    return;
                }
                storeKey = distributor.id;
            }
            await recordStoreVisit(storeKey);
            sendJson(res, 200, { recorded: true });
        } catch {
            sendJson(res, 400, { recorded: false });
        }
        return;
    }

    const statsRole = pathname.match(/^\/api\/(admin|distributor)\/stats$/)?.[1];
    if (statsRole && req.method === "GET") {
        if (!requireRouteRole(statsRole, req, res)) return;
        try {
            if (statsRole === "admin") {
                sendJson(res, 200, buildOrderStats(readOrders(), {
                    includeDistributors: true,
                    visits: readVisits()
                }));
                return;
            }
            const distributor = getActiveDistributor(req);
            if (!distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const orders = readOrders().filter(order => order.distributorId === distributor.id);
            sendJson(res, 200, buildOrderStats(orders, {
                visits: readVisits(),
                visitStoreKey: distributor.id
            }));
        } catch {
            sendJson(res, 500, { error: "No se pudieron calcular las estadísticas." });
        }
        return;
    }

    if (pathname === "/api/admin/reset-orders" && req.method === "POST") {
        if (!requireAdmin(req, res)) return;
        try {
            const orders = readOrders();
            let lastIssued = 0;
            const sequence = readJson("orderSequence", orderSequenceFile, { lastIssued: 0 });
            if (Number.isSafeInteger(sequence?.lastIssued) && sequence.lastIssued > 0) {
                lastIssued = sequence.lastIssued;
            }
            for (const order of orders) {
                const match = String(order?.id || "").match(/^PED-(\d+)$/);
                if (match) lastIssued = Math.max(lastIssued, Number(match[1]));
            }
            for (const order of orders) {
                const filename = typeof order?.comprobante?.filename === "string"
                    ? path.basename(order.comprobante.filename)
                    : "";
                if (!filename) continue;
                try {
                    await deleteStoredFile(`/receipts/${filename}`, path.join(receiptsDir, filename));
                } catch (error) {
                    if (error.code !== "ENOENT") {
                        console.error("No se pudo borrar un comprobante al poner en cero:", error.message);
                    }
                }
            }
            await writeOrders([]);
            await writeVisits({ totalByStore: {}, daily: {} });
            await writeJson("orderSequence", orderSequenceFile, { lastIssued });
            if (isPersistentStorageEnabled()) await setSequenceAtLeast("order-number", lastIssued);
            sendJson(res, 200, {
                reset: true,
                deletedOrders: orders.length,
                lastOrderNumber: lastIssued,
                nextOrderId: `PED-${lastIssued + 1}`
            });
        } catch (error) {
            console.error("No se pudieron poner en cero los pedidos:", error.message);
            sendJson(res, 500, { error: "No se pudieron poner en cero los pedidos." });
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
            const scope = String(url.searchParams.get("scope") || "").trim().toLowerCase();
            const distributorFilter = String(url.searchParams.get("distributorId") || "").trim();
            const orders = readOrders()
                .filter(order => {
                    if (orderListRole === "distributor") return order.distributorId === distributor.id;
                    if (distributorFilter) return order.distributorId === distributorFilter;
                    if (scope === "main") return !order.distributorId;
                    if (scope === "distributor") return Boolean(order.distributorId);
                    return true;
                })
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
            order.deliveryText = deliveryText;
            order.deliveredAt = new Date().toISOString();
            order.status = "delivered";
            await writeOrders(orders);
            sendJson(res, 200, { status: order.status });
        } catch {
            sendJson(res, 400, { error: "No se pudo entregar el pedido." });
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
                slug: buildUniqueDistributorSlug(name, distributors),
                name,
                email,
                phone,
                passwordHash: hashDistributorPassword(password),
                createdAt: new Date().toISOString(),
                active: true,
                products: readProducts().map(product => {
                    const { precioDistribuidor, precioEditablePorDistribuidor, ...resto } = product;
                    const precioAdmin = productDistributorPrice(product);
                    return { ...resto, precio: precioAdmin, precioAdmin };
                }),
                combos: readCombos().map(combo => {
                    const { precioDistribuidor, ...resto } = combo;
                    const precioAdmin = productDistributorPrice(combo);
                    return { ...resto, precio: precioAdmin, precioAdmin };
                }),
                paymentAccounts: cloneInitialPaymentAccounts(),
                storefront: { name: storeName || name, logo: "", favicon: "", heroImages: [] }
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
    if (distributorAdminMatch && req.method === "PATCH") {
        if (!requireAdmin(req, res)) return;
        try {
            const data = JSON.parse((await readBody(req, 16 * 1024)).toString("utf8"));
            const name = String(data.name || "").trim();
            if (!name || name.length > 100) {
                sendJson(res, 400, { error: "El nombre del distribuidor es obligatorio y debe tener hasta 100 caracteres." });
                return;
            }
            const providedEmail = data.email === undefined ? null : String(data.email || "").trim().toLowerCase();
            if (providedEmail !== null && !isValidDistributorEmail(providedEmail)) {
                sendJson(res, 400, { error: "Ingresa un correo electrónico válido para el distribuidor." });
                return;
            }
            const distributors = readDistributors();
            const distributor = distributors.find(item => item.id === distributorAdminMatch[1]);
            if (!distributor) {
                sendJson(res, 404, { error: "Distribuidor no encontrado." });
                return;
            }
            if (providedEmail !== null && distributors.some(item =>
                item.id !== distributor.id && String(item.email || "").toLowerCase() === providedEmail
            )) {
                sendJson(res, 409, { error: "Ya existe un distribuidor con ese correo." });
                return;
            }
            const previousName = distributor.name;
            distributor.name = name;
            if (providedEmail !== null) distributor.email = providedEmail;
            distributor.slug = buildUniqueDistributorSlug(name, distributors, distributor.id);
            if (distributor.storefront && typeof distributor.storefront === "object"
                && (!distributor.storefront.name || distributor.storefront.name === previousName)) {
                distributor.storefront.name = name;
            }
            await writeDistributors(distributors);
            sendJson(res, 200, sanitizeDistributor(distributor));
        } catch (error) {
            console.error("No se pudo actualizar el distribuidor:", error.message);
            sendJson(res, 500, { error: "No se pudo actualizar el distribuidor." });
        }
        return;
    }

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
            await removeUnusedUpload(removed.storefront?.favicon);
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
            ? { authenticated: true, id: distributor.id, slug: distributorStoreSlug(distributor), name: distributor.name }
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
            sendJson(res, 200, { authenticated: true, id: distributor.id, slug: distributorStoreSlug(distributor), name: distributor.name });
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

    const agotadoMatch = pathname.match(/^\/api\/(admin|distributor)\/products\/([^/]+)\/agotado$/);
    if (agotadoMatch && req.method === "PATCH") {
        const role = agotadoMatch[1];
        if (!requireRouteRole(role, req, res)) return;
        try {
            const id = Number(agotadoMatch[2]);
            const data = JSON.parse((await readBody(req, 8 * 1024)).toString("utf8") || "{}");
            const distributors = role === "distributor" ? readDistributors() : null;
            const distributor = distributors ? getActiveDistributor(req, distributors) : null;
            if (role === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const products = distributor ? distributor.products : readProducts();
            const product = products.find(entry => Number(entry.id) === id);
            if (!product) {
                sendJson(res, 404, { error: "Producto no encontrado." });
                return;
            }
            product.agotado = typeof data.agotado === "boolean" ? data.agotado : !product.agotado;
            if (distributor) {
                distributor.products = products;
                await writeDistributors(distributors);
                sendJson(res, 200, withDistributorPricingFields(product));
            } else {
                await writeProducts(products);
                sendJson(res, 200, product);
            }
        } catch (error) {
            sendJson(res, 400, { error: error.message || "No se pudo actualizar la disponibilidad del producto." });
        }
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
                await syncProductToDistributors(removed, "delete");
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
            const categoria = normalizeCategoria(fields.categoria);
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
                const actual = products[index];
                const precioAdmin = distributor
                    ? (Number.isFinite(Number(actual?.precioAdmin)) && Number(actual.precioAdmin) > 0
                        ? Number(actual.precioAdmin)
                        : precio)
                    : undefined;
                const actualizado = distributor
                    ? { ...actual, nombre, descripcion, categoria, precio, imagen: imagePath, precioAdmin }
                    : { ...actual, nombre, descripcion, categoria, precio, imagen: imagePath };
                products[index] = actualizado;
                if (distributor) {
                    distributor.products = products;
                    await writeDistributors(distributors);
                } else {
                    await writeProducts(products);
                    await syncProductToDistributors(products[index], "update");
                }
                uploadedImagePath = "";
                if (file) await removeUnusedUpload(previousImagePath);
                sendJson(res, 200, distributor ? withDistributorPricingFields(products[index]) : products[index]);
            } else {
                const newId = products.reduce((max, product) => Math.max(max, Number(product.id) || 0), 0) + 1;
                const product = distributor
                    ? { id: newId, nombre, descripcion, categoria, precio, precioAdmin: precio, imagen: imagePath, agotado: false }
                    : { id: newId, nombre, descripcion, categoria, precio, imagen: imagePath, agotado: false };
                products.push(product);
                if (distributor) {
                    distributor.products = products;
                    await writeDistributors(distributors);
                } else {
                    await writeProducts(products);
                    await syncProductToDistributors(product, "create");
                }
                uploadedImagePath = "";
                sendJson(res, 201, distributor ? withDistributorPricingFields(product) : product);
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

    const comboAgotadoMatch = pathname.match(/^\/api\/(admin|distributor)\/combos\/([^/]+)\/agotado$/);
    if (comboAgotadoMatch && req.method === "PATCH") {
        const role = comboAgotadoMatch[1];
        if (!requireRouteRole(role, req, res)) return;
        try {
            const id = Number(comboAgotadoMatch[2]);
            const data = JSON.parse((await readBody(req, 8 * 1024)).toString("utf8") || "{}");
            const distributors = role === "distributor" ? readDistributors() : null;
            const distributor = distributors ? getActiveDistributor(req, distributors) : null;
            if (role === "distributor" && !distributor) {
                sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
                return;
            }
            const combos = distributor ? (distributor.combos || []) : readCombos();
            const combo = combos.find(entry => Number(entry.id) === id);
            if (!combo) {
                sendJson(res, 404, { error: "Combo no encontrado." });
                return;
            }
            combo.agotado = typeof data.agotado === "boolean" ? data.agotado : !combo.agotado;
            if (distributor) {
                distributor.combos = combos;
                await writeDistributors(distributors);
                sendJson(res, 200, withDistributorPricingFields(combo));
            } else {
                await writeCombos(combos);
                sendJson(res, 200, combo);
            }
        } catch (error) {
            sendJson(res, 400, { error: error.message || "No se pudo actualizar la disponibilidad del combo." });
        }
        return;
    }

    const comboMatch = pathname.match(/^\/api\/(admin|distributor)\/combos(?:\/([^/]+))?$/);
    if (comboMatch && ["POST", "PUT", "DELETE"].includes(req.method)) {
        const role = comboMatch[1];
        if (!requireRouteRole(role, req, res)) return;
        const distributors = role === "distributor" ? readDistributors() : null;
        const distributor = distributors
            ? getActiveDistributor(req, distributors)
            : null;
        if (role === "distributor" && !distributor) {
            sendJson(res, 401, { error: "Tu sesión expiró. Inicia sesión nuevamente." });
            return;
        }
        const id = comboMatch[2] ? Number(comboMatch[2]) : null;

        if (req.method === "DELETE") {
            const combos = distributor ? (distributor.combos || []) : readCombos();
            const index = combos.findIndex(combo => Number(combo.id) === id);
            if (index === -1) { sendJson(res, 404, { error: "Combo no encontrado." }); return; }
            const [removed] = combos.splice(index, 1);
            if (distributor) {
                distributor.combos = combos;
                await writeDistributors(distributors);
            } else {
                await writeCombos(combos);
                await syncComboToDistributors(removed, "delete");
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
            const servicios = normalizeServicios(fields.servicios);
            const descuento = normalizeDescuento(fields.descuento);
            const destacado = parseBooleanField(fields.destacado);
            const precio = Number(fields.precio);
            if (!nombre || !Number.isFinite(precio) || precio < 0.01 || precio > 100000000) {
                sendJson(res, 400, { error: "Revisa el nombre y el precio del combo." });
                return;
            }

            const combos = distributor ? (distributor.combos || []) : readCombos();
            let index = -1;
            if (req.method === "PUT") {
                index = combos.findIndex(combo => Number(combo.id) === id);
                if (index === -1) { sendJson(res, 404, { error: "Combo no encontrado." }); return; }
                if (!file && !combos[index].imagen) { sendJson(res, 400, { error: "El combo necesita una imagen." }); return; }
            } else if (!file) {
                sendJson(res, 400, { error: "Debes seleccionar una imagen." });
                return;
            }

            let imagePath = index >= 0 ? combos[index].imagen : "";
            const previousImagePath = imagePath;
            if (file) {
                const extension = file.mime === "image/png" ? ".png" : file.mime === "image/webp" ? ".webp" : ".jpg";
                const safeName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${extension}`;
                imagePath = `/uploads/${safeName}`;
                uploadedImagePath = imagePath;
                await saveStoredFile(imagePath, path.join(uploadsDir, safeName), file.content, file.mime);
            }
            if (req.method === "PUT") {
                const actual = combos[index];
                const precioAdmin = distributor
                    ? (Number.isFinite(Number(actual?.precioAdmin)) && Number(actual.precioAdmin) > 0
                        ? Number(actual.precioAdmin)
                        : precio)
                    : undefined;
                const actualizado = distributor
                    ? { ...actual, nombre, descripcion, servicios, descuento, destacado, precio, imagen: imagePath, precioAdmin }
                    : { ...actual, nombre, descripcion, servicios, descuento, destacado, precio, imagen: imagePath };
                combos[index] = actualizado;
                if (distributor) {
                    distributor.combos = combos;
                    await writeDistributors(distributors);
                } else {
                    await writeCombos(combos);
                    await syncComboToDistributors(combos[index], "update");
                }
                uploadedImagePath = "";
                if (file) await removeUnusedUpload(previousImagePath);
                sendJson(res, 200, distributor ? withDistributorPricingFields(combos[index]) : combos[index]);
            } else {
                const newId = combos.reduce((max, combo) => Math.max(max, Number(combo.id) || 0), 0) + 1;
                const combo = distributor
                    ? { id: newId, nombre, descripcion, servicios, descuento, destacado, precio, precioAdmin: precio, imagen: imagePath, agotado: false }
                    : { id: newId, nombre, descripcion, servicios, descuento, destacado, precio, imagen: imagePath, agotado: false };
                combos.push(combo);
                if (distributor) {
                    distributor.combos = combos;
                    await writeDistributors(distributors);
                } else {
                    await writeCombos(combos);
                    await syncComboToDistributors(combo, "create");
                }
                uploadedImagePath = "";
                sendJson(res, 201, distributor ? withDistributorPricingFields(combo) : combo);
            }
        } catch (error) {
            if (uploadedImagePath) {
                try {
                    await deleteStoredFile(
                        uploadedImagePath,
                        path.join(uploadsDir, path.basename(uploadedImagePath))
                    );
                } catch (cleanupError) {
                    console.error("No se pudo limpiar la imagen del combo no guardado:", cleanupError.message);
                }
            }
            sendJson(res, 400, { error: error.message || "No se pudo guardar el combo." });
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
        const distributor = findActiveDistributorByStoreKey(readDistributors(), distributorStoreId);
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
    try {
        await migrateDistributorSlugs();
    } catch (error) {
        console.error("No se pudieron preparar los enlaces cortos de las tiendas:", error.message);
    }
    try {
        await ensureDistributorCatalogSync();
    } catch (error) {
        console.error("No se pudo sincronizar el catálogo con los distribuidores:", error.message);
    }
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
