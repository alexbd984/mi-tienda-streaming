# Tienda de streaming

Aplicación web con tienda pública, panel administrativo, panel de distribuidores,
gestión de pedidos y almacenamiento local o PostgreSQL.

## Requisitos

- Node.js 20 o superior
- PostgreSQL opcional para persistencia en producción

## Desarrollo local

```powershell
Copy-Item mi-tienda-node/.env.example mi-tienda-node/.env
Set-Location mi-tienda-node
npm install
npm start
```

Abre `http://localhost:3000`.

## Configuración obligatoria

- `ADMIN_EMAIL`: correo del administrador.
- `ADMIN_PASSWORD`: contraseña de al menos 12 caracteres.

## Configuración opcional

- `PORT`: puerto HTTP. Por defecto `3000`.
- `DATABASE_URL`: URL de PostgreSQL para persistencia compartida.
- `DATABASE_SSL=false`: desactiva TLS solo para bases locales compatibles.
- `PAYMENT_NEQUI`: cuenta Nequi inicial.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`: correo saliente.

Nunca subas `mi-tienda-node/.env` ni datos privados al repositorio.

## Comandos

```powershell
npm --prefix mi-tienda-node start
npm --prefix mi-tienda-node test
npm --prefix mi-tienda-node run migrate:postgres -- --confirm-cloud-transfer
```

## Producción

Consulta [DESPLIEGUE.md](DESPLIEGUE.md) para desplegar en Railway y transferir los datos existentes de Render.

## Cloudflare Worker

El Worker ubicado en `worker/index.js` funciona como proxy HTTPS hacia el servidor Node de Railway.
La configuración está en `worker/wrangler.toml`:

- `ORIGIN_URL`: secreto con el dominio HTTPS público del servicio Node de Railway.
- `ALLOWED_ORIGINS`: origen permitido para solicitudes CORS.

Para desplegarlo, instala Wrangler dentro de `worker/`, inicia sesión en Cloudflare y ejecuta:

```powershell
npm install --prefix worker
Set-Location worker
npx wrangler login
npx wrangler secret put ORIGIN_URL
npx wrangler deploy
```

La ruta configurada será `https://mi-tienda-streaming.alexbd984.workers.dev/`.
