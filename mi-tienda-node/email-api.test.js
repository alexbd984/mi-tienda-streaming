const assert = require("node:assert/strict");
const test = require("node:test");
const { createResendConfig, sendResendEmail } = require("./email-api");

test("Resend configuration validates the sender without exposing the API key", () => {
    assert.equal(createResendConfig({}), null);

    const config = createResendConfig({
        RESEND_API_KEY: " re_test_secret ",
        RESEND_FROM: "Mi Tienda <ventas@example.com>"
    });

    assert.equal(config.configured, true);
    assert.equal(config.email, "ventas@example.com");
    assert.equal(config.from, "Mi Tienda <ventas@example.com>");
    assert.equal(config.apiKey, "re_test_secret");
});

test("Resend sender must contain a valid email address", () => {
    const config = createResendConfig({
        RESEND_API_KEY: "re_test_secret",
        RESEND_FROM: "Tienda sin dominio"
    });

    assert.equal(config.configured, false);
});

test("Resend sends the email over HTTPS with the API key and expected payload", async () => {
    const config = createResendConfig({
        RESEND_API_KEY: "re_test_secret",
        RESEND_FROM: "Tienda <ventas@example.com>"
    });
    let request;

    await sendResendEmail(config, "cliente@example.com", "Pedido listo", "Tu pedido está listo.", async (url, options) => {
        request = { url, options };
        return { ok: true, status: 200 };
    });

    assert.equal(request.url, "https://api.resend.com/emails");
    assert.equal(request.options.method, "POST");
    assert.equal(request.options.headers.Authorization, "Bearer re_test_secret");
    assert.deepEqual(JSON.parse(request.options.body), {
        from: "Tienda <ventas@example.com>",
        to: ["cliente@example.com"],
        subject: "Pedido listo",
        text: "Tu pedido está listo."
    });
});

test("Resend sender errors identify the verified-domain requirement", async () => {
    const config = createResendConfig({
        RESEND_API_KEY: "re_test_secret",
        RESEND_FROM: "ventas@example.com"
    });

    await assert.rejects(
        sendResendEmail(config, "cliente@example.com", "Prueba", "Contenido", async () => ({
            ok: false,
            status: 400
        })),
        error => {
            assert.equal(error.code, "RESEND_HTTP_400");
            assert.match(error.message, /dominio verificado/);
            assert.match(error.message, /Gmail/);
            return true;
        }
    );
});

test("Resend authentication errors are actionable without revealing the API key", async () => {
    const config = createResendConfig({
        RESEND_API_KEY: "re_test_secret",
        RESEND_FROM: "ventas@example.com"
    });

    await assert.rejects(
        sendResendEmail(config, "cliente@example.com", "Prueba", "Contenido", async () => ({
            ok: false,
            status: 401
        })),
        error => {
            assert.match(error.message, /RESEND_API_KEY/);
            assert.doesNotMatch(error.message, /re_test_secret/);
            return true;
        }
    );
});
