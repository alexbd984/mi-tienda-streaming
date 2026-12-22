const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const EMAIL_ADDRESS_PATTERN = /^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/;

function extractEmailAddress(from) {
    const value = String(from || "").trim();
    const match = value.match(/<\s*([^<>]+?)\s*>$/);
    return (match ? match[1] : value).trim();
}

function createResendConfig(environment = process.env) {
    const apiKey = String(environment.RESEND_API_KEY || "").trim();
    if (!apiKey) return null;

    const from = String(environment.RESEND_FROM || "").trim();
    const email = extractEmailAddress(from);
    return {
        apiKey,
        from,
        email,
        configured: EMAIL_ADDRESS_PATTERN.test(email)
    };
}

function resendErrorMessage(status) {
    if (status === 401) return "Resend rechazó la clave API. Verifica RESEND_API_KEY en Railway.";
    if (status === 400 || status === 403 || status === 422) {
        return "Resend rechazó el remitente. Usa RESEND_FROM con una dirección de un dominio verificado; Gmail, Yahoo y Outlook no se aceptan como remitentes de producción.";
    }
    if (status === 429) return "Resend alcanzó su límite de envío. Inténtalo más tarde.";
    return `Resend respondió con HTTP ${status}.`;
}

async function sendResendEmail(config, recipient, subject, text, fetchImplementation = globalThis.fetch) {
    if (!config?.configured) {
        throw new Error("Configura RESEND_FROM con un remitente válido y verificado.");
    }
    if (typeof fetchImplementation !== "function") {
        throw new Error("El servidor no dispone de fetch para conectar con Resend.");
    }

    let response;
    try {
        response = await fetchImplementation(RESEND_EMAILS_URL, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${config.apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ from: config.from, to: [recipient], subject, text }),
            signal: AbortSignal.timeout(10000)
        });
    } catch (error) {
        const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
        const failure = new Error(timeout
            ? "La conexión HTTPS con Resend agotó el tiempo de espera."
            : "No se pudo conectar con Resend por HTTPS.");
        failure.code = typeof error?.code === "string" ? error.code : "RESEND_NETWORK_ERROR";
        throw failure;
    }

    if (!response.ok) {
        const error = new Error(resendErrorMessage(response.status));
        error.code = `RESEND_HTTP_${response.status}`;
        throw error;
    }
}

module.exports = {
    createResendConfig,
    sendResendEmail
};
