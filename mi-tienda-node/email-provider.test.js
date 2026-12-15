const assert = require("node:assert/strict");
const test = require("node:test");
const { buildSmtpMessage, getSmtpConfig, isGmailSmtpConfig } = require("./email-provider");

test("getSmtpConfig requires valid credentials and a valid sender address", () => {
    assert.equal(getSmtpConfig({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "587" }), null);
    assert.equal(getSmtpConfig({
        SMTP_HOST: "smtp.example.test",
        SMTP_PORT: "65536",
        SMTP_USER: "sender@example.test",
        SMTP_PASS: "dummy",
        SMTP_FROM: "sender@example.test"
    }), null);

    assert.deepEqual(getSmtpConfig({
        SMTP_HOST: " smtp.example.test ",
        SMTP_PORT: "465",
        SMTP_USER: "sender@example.test",
        SMTP_PASS: "dummy",
        SMTP_FROM: "sender@example.test"
    }), {
        host: "smtp.example.test",
        port: 465,
        user: "sender@example.test",
        password: "dummy",
        from: "sender@example.test",
        secure: true
    });
});

test("isGmailSmtpConfig accepts only Gmail SMTP accounts", () => {
    assert.equal(isGmailSmtpConfig({ host: "smtp.gmail.com", user: "admin@gmail.com" }), true);
    assert.equal(isGmailSmtpConfig({ host: "smtp.gmail.com", user: "admin@googlemail.com" }), true);
    assert.equal(isGmailSmtpConfig({ host: "smtp.example.test", user: "admin@gmail.com" }), false);
    assert.equal(isGmailSmtpConfig({ host: "smtp.gmail.com", user: "admin@example.test" }), false);
    assert.equal(isGmailSmtpConfig(null), false);
});

test("buildSmtpMessage encodes UTF-8 headers and body as MIME base64", () => {
    const body = "Información de entrega: contraseña segura";
    const message = buildSmtpMessage(
        { from: "store@example.test" },
        "customer@example.test",
        "Confirmación de compra",
        body
    );

    assert.match(message, /^From: <store@example\.test>\r\n/m);
    assert.match(message, /^To: <customer@example\.test>\r\n/m);
    assert.match(message, /^Subject: =\?UTF-8\?B\?.+\?=\r\n/m);
    assert.match(message, /^Content-Transfer-Encoding: base64\r\n/m);
    assert.ok(message.includes(Buffer.from(body, "utf8").toString("base64")));
    assert.ok(message.endsWith("\r\n."));
    assert.doesNotMatch(message, /Información de entrega/);
});
