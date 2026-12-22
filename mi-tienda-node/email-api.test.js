const assert = require("node:assert/strict");
const test = require("node:test");
const { createBrevoConfig, sendBrevoEmail } = require("./email-api");

test("Brevo configuration validates the sender without exposing the API key", () => {
    assert.equal(createBrevoConfig({}), null);

    const config = createBrevoConfig({
        BREVO_API_KEY: " xkeysib-test-secret ",
        BREVO_FROM: "Mi Tienda <ventas@example.com>"
    });

    assert.equal(config.configured, true);
    assert.equal(config.email, "ventas@example.com");
    assert.equal(config.name, "Mi Tienda");
    assert.equal(config.from, "Mi Tienda <ventas@example.com>");
    assert.equal(config.apiKey, "xkeysib-test-secret");
});

test("Brevo sender must contain a valid email address", () => {
    const config = createBrevoConfig({
        BREVO_API_KEY: "xkeysib-test-secret",
        BREVO_FROM: "Tienda sin dominio"
    });

    assert.equal(config.configured, false);
});

test("Brevo sends the email over HTTPS with the API key and expected payload", async () => {
    const config = createBrevoConfig({
        BREVO_API_KEY: "xkeysib-test-secret",
        BREVO_FROM: "Tienda <ventas@example.com>"
    });
    let request;

    await sendBrevoEmail(config, "cliente@example.com", "Pedido listo", "Tu pedido está listo.", async (url, options) => {
        request = { url, options };
        return { ok: true, status: 201 };
    });

    assert.equal(request.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(request.options.method, "POST");
    assert.equal(request.options.headers["api-key"], "xkeysib-test-secret");
    assert.deepEqual(JSON.parse(request.options.body), {
        sender: { name: "Tienda", email: "ventas@example.com" },
        to: [{ email: "cliente@example.com" }],
        subject: "Pedido listo",
        textContent: "Tu pedido está listo."
    });
});

test("Brevo sender errors explain that the sender must be verified", async () => {
    const config = createBrevoConfig({
        BREVO_API_KEY: "xkeysib-test-secret",
        BREVO_FROM: "ventas@example.com"
    });

    await assert.rejects(
        sendBrevoEmail(config, "cliente@example.com", "Prueba", "Contenido", async () => ({
            ok: false,
            status: 400
        })),
        error => {
            assert.equal(error.code, "BREVO_HTTP_400");
            assert.match(error.message, /BREVO_FROM/);
            assert.match(error.message, /verificado/);
            return true;
        }
    );
});

test("Brevo authentication errors are actionable without revealing the API key", async () => {
    const config = createBrevoConfig({
        BREVO_API_KEY: "xkeysib-test-secret",
        BREVO_FROM: "ventas@example.com"
    });

    await assert.rejects(
        sendBrevoEmail(config, "cliente@example.com", "Prueba", "Contenido", async () => ({
            ok: false,
            status: 401
        })),
        error => {
            assert.match(error.message, /BREVO_API_KEY/);
            assert.doesNotMatch(error.message, /xkeysib-test-secret/);
            return true;
        }
    );
});
