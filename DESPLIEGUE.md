# Almacenamiento persistente en Render

La aplicación conserva los archivos JSON para desarrollo local. En producción puede usar PostgreSQL para guardar catálogos, distribuidores, cuentas de pago, pedidos, consecutivos, imágenes y comprobantes.

1. Crea una base de datos PostgreSQL y configura `DATABASE_URL` en el servicio web de Render. Usa la URL interna de la base de datos para el servicio; TLS está habilitado por defecto.
2. Despliega la aplicación. Si vas a conservar los datos locales, no crees ni modifiques datos de producción antes de importarlos: la importación solo acepta una base vacía.
3. En tu equipo, coloca la URL externa de PostgreSQL en `mi-tienda-node/.env` y ejecuta:

   ```powershell
   npm --prefix mi-tienda-node run migrate:postgres -- --confirm-cloud-transfer
   ```

   Esta acción transfiere los JSON locales y los archivos de `uploads` y `data/receipts` a PostgreSQL. Revisa antes qué información contienen y no compartas ni subas el archivo `.env`.
4. Reinicia el servicio web de Render para que cargue los datos importados.

Si no deseas transferir datos locales, omite el paso 3 y crea el distribuidor en el panel de producción. No agregues los JSON privados al repositorio.