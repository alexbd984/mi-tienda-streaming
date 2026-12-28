const fs = require("fs");
const path = require("path");

const databaseUrl = process.env.DATABASE_URL;
const { Pool } = databaseUrl ? require("pg") : { Pool: null };
const pool = databaseUrl
    ? new Pool({
        connectionString: databaseUrl,
        ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: true },
        max: 5
    })
    : null;
const cachedValues = new Map();

if (pool) {
    pool.on("error", error => {
        console.error("Error en la conexión con PostgreSQL:", error.message);
    });
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function writeLocalJson(filePath, value) {
    fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${filePath}.tmp`, filePath);
}

async function initializePersistentStorage() {
    if (!pool) return;
    await pool.query(`
        CREATE TABLE IF NOT EXISTS mi_tienda_state (
            key TEXT PRIMARY KEY,
            value JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS mi_tienda_files (
            path TEXT PRIMARY KEY,
            content_type TEXT NOT NULL,
            content BYTEA NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS mi_tienda_sequences (
            key TEXT PRIMARY KEY,
            value BIGINT NOT NULL
        )
    `);
    const result = await pool.query("SELECT key, value FROM mi_tienda_state");
    for (const row of result.rows) cachedValues.set(row.key, row.value);
}

function isPersistentStorageEnabled() {
    return Boolean(pool);
}

function readJson(key, filePath, fallbackValue) {
    if (pool) {
        const value = cachedValues.has(key) ? cachedValues.get(key) : fallbackValue;
        return clone(value);
    }
    if (!fs.existsSync(filePath)) {
        fs.writeFileSync(filePath, JSON.stringify(fallbackValue, null, 2));
    }
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function writeJson(key, filePath, value) {
    const copy = clone(value);
    if (pool) {
        await pool.query(
            `INSERT INTO mi_tienda_state (key, value, updated_at)
             VALUES ($1, $2::jsonb, now())
             ON CONFLICT (key) DO UPDATE
             SET value = EXCLUDED.value, updated_at = now()`,
            [key, JSON.stringify(copy)]
        );
        cachedValues.set(key, copy);
        return;
    }
    writeLocalJson(filePath, copy);
}

async function saveFile(fileKey, filePath, content, contentType) {
    if (pool) {
        await pool.query(
            `INSERT INTO mi_tienda_files (path, content_type, content, updated_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT (path) DO UPDATE
             SET content_type = EXCLUDED.content_type,
                 content = EXCLUDED.content,
                 updated_at = now()`,
            [fileKey, contentType, content]
        );
        return;
    }
    fs.writeFileSync(filePath, content, { flag: "wx" });
}

async function readFile(fileKey, filePath, fallbackContentType) {
    if (pool) {
        const result = await pool.query(
            "SELECT content_type, content FROM mi_tienda_files WHERE path = $1",
            [fileKey]
        );
        if (result.rowCount) {
            return {
                contentType: result.rows[0].content_type,
                content: result.rows[0].content
            };
        }
    }
    try {
        return {
            contentType: fallbackContentType,
            content: fs.readFileSync(filePath)
        };
    } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
    }
}

async function deleteFile(fileKey, filePath) {
    if (pool) {
        await pool.query("DELETE FROM mi_tienda_files WHERE path = $1", [fileKey]);
    }
    try {
        fs.unlinkSync(filePath);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
}

async function reserveSequenceValue(key, firstValue) {
    if (!pool) throw new Error("PostgreSQL no está configurado.");
    const result = await pool.query(
        `INSERT INTO mi_tienda_sequences (key, value)
         VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE
         SET value = mi_tienda_sequences.value + 1
         RETURNING value`,
        [key, firstValue]
    );
    return Number(result.rows[0].value);
}

async function setSequenceAtLeast(key, value) {
    if (!pool) return;
    await pool.query(
        `INSERT INTO mi_tienda_sequences (key, value)
         VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE
         SET value = GREATEST(mi_tienda_sequences.value, EXCLUDED.value)`,
        [key, value]
    );
}

function getPool() {
    return pool;
}

async function closeStorage() {
    if (pool) await pool.end();
}

module.exports = {
    closeStorage,
    deleteFile,
    getPool,
    initializePersistentStorage,
    isPersistentStorageEnabled,
    readFile,
    readJson,
    reserveSequenceValue,
    setSequenceAtLeast,
    saveFile,
    writeJson
};
