const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const {
    closeStorage,
    getPool,
    initializePersistentStorage
} = require("./storage");

const dataDir = path.join(__dirname, "data");
const uploadsDir = path.join(__dirname, "uploads");
const receiptsDir = path.join(dataDir, "receipts");
const jsonFiles = [
    ["products", "products.json"],
    ["paymentAccounts", "payment-accounts.json"],
    ["storeBranding", "store-branding.json"],
    ["orders", "orders.json"],
    ["orderSequence", "order-sequence.json"],
    ["distributors", "distributors.json"]
];

function contentTypeFor(filePath) {
    switch (path.extname(filePath).toLowerCase()) {
        case ".jpg":
        case ".jpeg":
            return "image/jpeg";
        case ".png":
            return "image/png";
        case ".webp":
            return "image/webp";
        default:
            return "application/octet-stream";
    }
}

function readFiles(directory, prefix) {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => {
            const filePath = path.join(directory, entry.name);
            return {
                key: `${prefix}/${entry.name}`,
                contentType: contentTypeFor(filePath),
                content: fs.readFileSync(filePath)
            };
        });
}

async function migrate() {
    if (!process.argv.includes("--confirm-cloud-transfer")) {
        throw new Error("Confirma la transferencia explícita con --confirm-cloud-transfer.");
    }
    await initializePersistentStorage();
    const pool = getPool();
    if (!pool) throw new Error("Configura DATABASE_URL antes de migrar.");

    const values = jsonFiles.flatMap(([key, filename]) => {
        const filePath = path.join(dataDir, filename);
        if (!fs.existsSync(filePath)) return [];
        return [{ key, value: JSON.parse(fs.readFileSync(filePath, "utf8")) }];
    });
    const files = [
        ...readFiles(uploadsDir, "/uploads"),
        ...readFiles(receiptsDir, "/receipts")
    ];

    await pool.query("BEGIN");
    try {
        const stateCount = await pool.query("SELECT count(*)::int AS count FROM mi_tienda_state");
        const fileCount = await pool.query("SELECT count(*)::int AS count FROM mi_tienda_files");
        if (stateCount.rows[0].count || fileCount.rows[0].count) {
            throw new Error("La base de datos no está vacía; no se sobrescribió ningún dato.");
        }
        for (const entry of values) {
            await pool.query(
                "INSERT INTO mi_tienda_state (key, value) VALUES ($1, $2::jsonb)",
                [entry.key, JSON.stringify(entry.value)]
            );
        }
        for (const file of files) {
            await pool.query(
                "INSERT INTO mi_tienda_files (path, content_type, content) VALUES ($1, $2, $3)",
                [file.key, file.contentType, file.content]
            );
        }
        await pool.query("COMMIT");
        console.log(`Transferidos ${values.length} archivos de datos y ${files.length} archivos multimedia.`);
    } catch (error) {
        await pool.query("ROLLBACK");
        throw error;
    }
}

migrate()
    .catch(error => {
        console.error("No se pudieron transferir los datos locales:", error.message);
        process.exitCode = 1;
    })
    .finally(closeStorage);
