# Despliegue en Railway

La aplicación Node necesita PostgreSQL para conservar pedidos, cuentas, distribuidores, catálogo, imágenes y comprobantes entre despliegues. La configuración de Railway está en `.railway/railway.ts`; declara el servicio web y PostgreSQL. Railway enlaza ambos mediante `DATABASE_URL`. El servicio usa la red privada cifrada de Railway y `DATABASE_SSL=false`, ya que el certificado TLS del PostgreSQL incluido es autofirmado.

## Preparar el proyecto

1. Publica estos cambios en la rama `master` de GitHub; esa es la fuente configurada para Railway.
2. Crea un proyecto vacío en Railway llamado `mi-tienda-streaming` y conecta tu cuenta de GitHub.
3. Instala el SDK de IaC y el CLI de Railway:

   ```powershell
   # Usa Node.js 22 o superior para el CLI de IaC.
   npm install --prefix .railway
   npm install --global @railway/cli
   railway login
   railway link
   ```

4. Desde la raíz del repositorio, revisa y aplica la configuración:

   ```powershell
   railway config plan
   railway config apply
   ```

   Revisa el plan antes de confirmar: creará el servicio `app` y la base `Postgres`.
5. En las variables del servicio `app`, copia desde Render los valores de `ADMIN_EMAIL` y `ADMIN_PASSWORD` (mínimo 12 caracteres). Copia también `PAYMENT_NEQUI` y las variables SMTP si las usas. El archivo IaC preserva estas variables que se configuran manualmente. El primer despliegue no estará saludable hasta que agregues las credenciales de administrador; el servidor no permite iniciar en producción con credenciales predeterminadas.
6. Espera a que PostgreSQL y el servicio estén disponibles. En Railway, genera temporalmente un dominio TCP público para Postgres y un dominio HTTPS para el servicio `app`.

## Transferir la base de datos de Render

Estos pasos suponen que Render tiene PostgreSQL configurado en `DATABASE_URL`. Si está vacío y la aplicación usa archivos locales, `pg_dump` no encontrará esos datos: no continúes con esta transferencia hasta exportarlos desde el almacenamiento de Render. Haz la transferencia en una ventana de mantenimiento para evitar pedidos o cambios que queden escritos solo en una de las bases. No borres el servicio ni la base de Render hasta terminar las verificaciones y decidir que ya no necesitas volver atrás.

1. Instala las herramientas cliente de PostgreSQL (`pg_dump` y `pg_restore`) en tu equipo.
2. Detén temporalmente el servicio web de Render para congelar las escrituras. Deja activa su base de datos.
3. En PowerShell, introduce la URL **externa** de la base de Render y la `DATABASE_PUBLIC_URL` de Railway. El archivo de respaldo contiene datos privados: guárdalo de forma segura y no lo subas al repositorio.

   ```powershell
   function Read-ConnectionString($prompt) {
     $secure = Read-Host $prompt -AsSecureString
     [System.Net.NetworkCredential]::new("", $secure).Password
   }

   $env:PGSSLMODE = "require"
   $env:RENDER_DATABASE_URL = Read-ConnectionString "URL externa PostgreSQL de Render"
   $env:RAILWAY_DATABASE_URL = Read-ConnectionString "DATABASE_PUBLIC_URL de Railway"
   pg_dump --format=custom --no-owner --no-acl --dbname="$env:RENDER_DATABASE_URL" --file=render-backup.dump
   ```

4. Detén el servicio `app` de Railway durante la restauración y restaura sobre la base nueva. `--clean` reemplaza las tablas inicializadas por el arranque vacío de la aplicación:

   ```powershell
   pg_restore --clean --if-exists --exit-on-error --single-transaction --no-owner --no-acl --dbname="$env:RAILWAY_DATABASE_URL" .\render-backup.dump
   ```

5. Borra las variables de conexión de la sesión PowerShell y desactiva el acceso TCP público de Postgres cuando termine la importación:

   ```powershell
   Remove-Item Env:RENDER_DATABASE_URL, Env:RAILWAY_DATABASE_URL, Env:PGSSLMODE
   ```

6. Inicia de nuevo el servicio `app` de Railway. Comprueba el healthcheck `/api/products`, el inicio de sesión administrador, pedidos, imágenes y comprobantes antes de cambiar el tráfico.

## Cambiar el Worker de Cloudflare a Railway

El Worker debe apuntar al dominio HTTPS público del servicio `app` de Railway, no al dominio TCP de PostgreSQL.

1. Instala Wrangler e introduce el dominio HTTPS de Railway como secreto del Worker:

   ```powershell
   npm install --prefix worker
   Set-Location worker
   npx wrangler secret put ORIGIN_URL
   ```

   Cuando Wrangler lo solicite, pega el dominio HTTPS del servicio, por ejemplo `https://app-production-xxxx.up.railway.app` (usa el dominio real de tu servicio).
2. Despliega y comprueba el Worker:

   ```powershell
   npx wrangler deploy
   ```

3. Verifica la tienda y las funciones de administrador y distribuidor desde la URL `workers.dev`. Mantén Render disponible para rollback hasta confirmar que los datos y las operaciones funcionan en Railway.

No guardes URLs de base de datos, contraseñas ni el archivo `render-backup.dump` en Git.
