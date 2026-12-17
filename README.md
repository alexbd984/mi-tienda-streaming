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

Consulta [DESPLIEGUE.md](DESPLIEGUE.md) para PostgreSQL y Render.
