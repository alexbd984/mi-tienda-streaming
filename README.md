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
- `BREVO_API_KEY` y `BREVO_FROM`: correo saliente por Brevo HTTPS; el remitente debe estar agregado y verificado en Brevo.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`: alternativa SMTP, si el alojamiento permite conexiones salientes.

Railway Trial/Free/Hobby bloquea SMTP saliente. En esos planes configura las variables de Brevo directamente en Railway; cuando existe `BREVO_API_KEY`, el servidor prioriza Brevo y no expone la clave al panel. Brevo permite verificar un remitente individual con un código enviado a esa dirección; autenticar el dominio es recomendable, pero no obligatorio para crear el remitente.

Nunca subas `mi-tienda-node/.env` ni datos privados al repositorio.

## Comandos

```powershell
npm --prefix mi-tienda-node start
npm --prefix mi-tienda-node test
npm --prefix mi-tienda-node run migrate:postgres -- --confirm-cloud-transfer
```

## Producción

Consulta [DESPLIEGUE.md](DESPLIEGUE.md) para desplegar en Railway y transferir los datos existentes de Render.

## Cloudflare Pages

Cloudflare Pages publica el frontend mediante Wrangler, sin conectar Pages a GitHub. Las Pages Functions en `worker/functions/` envían `/api/*` y `/uploads/*` a Railway, manteniendo las cookies en el mismo dominio.

Configura el secreto `RAILWAY_ORIGIN_URL` del proyecto Pages con el dominio HTTPS público del servicio de Railway. No uses la dirección privada `.railway.internal`.
El panel de administración está disponible en `/admin` y también en `/administracion`.

Para crear el proyecto Pages y desplegar directamente desde este equipo:

```powershell
Set-Location worker
npx --yes --package=wrangler@4 wrangler login
npx --yes --package=wrangler@4 wrangler pages project create mi-tienda-streaming-web --production-branch master
npx --yes --package=wrangler@4 wrangler pages secret put RAILWAY_ORIGIN_URL --project-name mi-tienda-streaming-web
npm run deploy
```

Railway conserva su conexión GitHub para desplegar el backend; Cloudflare Pages no queda conectado a GitHub.
