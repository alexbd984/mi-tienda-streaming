const BREVO_EMAILS_URL = "https://api.brevo.com/v3/smtp/email";
const EMAIL_ADDRESS_PATTERN = /^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/;

function extractSender(from) {
    const value = String(from || "").trim();
    const match = value.match(/^(.*?)\s*<\s*([^<>]+?)\s*>$/);
    return {
        name: match ? match[1].trim().replace(/^["']|["']$/g, "") : "Mi Tienda",
        email: (match ? match[2] : value).trim()
    };
}

function createBrevoConfig(environment = process.env) {
    const apiKey = String(environment.BREVO_API_KEY || "").trim();
    if (!apiKey) return null;

    const from = String(environment.BREVO_FROM || "").trim();
    const sender = extractSender(from);
    return {
        apiKey,
        from,
        name: sender.name || "Mi Tienda",
        email: sender.email,
        configured: EMAIL_ADDRESS_PATTERN.test(sender.email)
    };
}

function brevoErrorMessage(status) {
    if (status === 401) return "Brevo rechazó la clave API. Verifica BREVO_API_KEY en Railway.";
    if (status === 400 || status === 403 || status === 422) {
        return "Brevo rechazó el remitente o el destinatario. Verifica que BREVO_FROM esté agregado y verificado en Brevo.";
    }
    if (status === 429) return "Brevo alcanzó su límite de envío. Inténtalo más tarde.";
    return `Brevo respondió con HTTP ${status}.`;
}

async function sendBrevoEmail(config, recipient, subject, text, fetchImplementation = globalThis.fetch) {
    if (!config?.configured) {
        throw new Error("Configura BREVO_FROM con un remitente válido y verificado.");
    }
    if (typeof fetchImplementation !== "function") {
        throw new Error("El servidor no dispone de fetch para conectar con Brevo.");
    }

    let response;
    try {
        response = await fetchImplementation(BREVO_EMAILS_URL, {
            method: "POST",
            headers: {
                "api-key": config.apiKey,
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify({
                sender: { name: config.name, email: config.email },
                to: [{ email: recipient }],
                subject,
                textContent: text
            }),
            signal: AbortSignal.timeout(10000)
        });
    } catch (error) {
        const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
        const failure = new Error(timeout
            ? "La conexión HTTPS con Brevo agotó el tiempo de espera."
            : "No se pudo conectar con Brevo por HTTPS.");
        failure.code = typeof error?.code === "string" ? error.code : "BREVO_NETWORK_ERROR";
        throw failure;
    }

    if (!response.ok) {
        const error = new Error(brevoErrorMessage(response.status));
        error.code = `BREVO_HTTP_${response.status}`;
        throw error;
    }
}

module.exports = {
    createBrevoConfig,
    sendBrevoEmail
};
