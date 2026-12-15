const crypto = require("crypto");
const net = require("net");
const tls = require("tls");

function getSmtpConfig(env = process.env) {
    const host = String(env.SMTP_HOST || "").trim();
    const port = Number(env.SMTP_PORT || 587);
    const user = String(env.SMTP_USER || "").trim();
    const password = env.SMTP_PASS || "";
    const from = String(env.SMTP_FROM || user).trim();
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535 ||
        !user || !password || !/^[^<>\s@]+@[^<>\s@]+$/.test(from)) return null;
    return { host, port, user, password, from, secure: env.SMTP_SECURE === "true" || port === 465 };
}

function isGmailSmtpConfig(config) {
    return Boolean(config && config.host === "smtp.gmail.com" &&
        /@(gmail\.com|googlemail\.com)$/i.test(config.user));
}

function buildSmtpMessage(config, recipient, subjectText, messageText) {
    const encodedBody = Buffer.from(messageText, "utf8").toString("base64").match(/.{1,76}/g).join("\r\n");
    const subject = `=?UTF-8?B?${Buffer.from(subjectText, "utf8").toString("base64")}?=`;
    return [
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
        await smtpCommand(socket, reader, buildSmtpMessage(config, recipient, subjectText, messageText), [250]);
        await smtpCommand(socket, reader, "QUIT", [221]);
    } finally {
        reader?.close();
        socket?.end();
    }
}

module.exports = { buildSmtpMessage, getSmtpConfig, isGmailSmtpConfig, sendSmtpMessage };
