# Despliegue en Railway

La aplicación Node necesita PostgreSQL para conservar pedidos, cuentas, distribuidores, catálogo, imágenes y comprobantes entre despliegues. La configuración de Railway está en `.railway/railway.ts`; declara el servicio web y PostgreSQL. Railway enlaza ambos mediante `DATABASE_URL`. El servicio usa la red privada cifrada de Railway y `DATABASE_SSL=false`, ya que el certificado TLS del PostgreSQL incluido es autofirmado.

## Preparar el proyecto

1. Mantén en la rama `master` de GitHub los cambios del backend: es la fuente configurada para Railway. El frontend se publicará directamente con Wrangler, sin conectar Cloudflare Pages a GitHub.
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
6. Espera a que PostgreSQL esté disponible y genera temporalmente un dominio TCP público para obtener `DATABASE_PUBLIC_URL`. No publiques todavía el dominio HTTPS de la app; hazlo después de importar y verificar los datos.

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

6. Inicia de nuevo el servicio `app` de Railway. Comprueba el healthcheck `/api/products`, el inicio de sesión administrador, pedidos, imágenes y comprobantes.

## Correo saliente en Railway

Railway Trial/Free/Hobby bloquea los puertos SMTP salientes. Para esos planes usa Brevo por HTTPS:

1. Crea una cuenta en Brevo y agrega un remitente en **Settings > Senders, Domains, IPs > Senders**. Si el dominio del remitente no está autenticado, Brevo envía un código de verificación a esa dirección. La autenticación del dominio es recomendable para la entrega, pero no es requisito para verificar una dirección individual.
2. Crea una clave API en Brevo. En las variables del servicio `app` de Railway, agrega `BREVO_API_KEY` y `BREVO_FROM` (por ejemplo, `Mi Tienda <tu-remitente-verificado@ejemplo.com>`). No compartas la clave ni la guardes en el repositorio o en el panel de administración.
3. El servidor usa Brevo automáticamente cuando `BREVO_API_KEY` está presente. Sin esa variable, usa la configuración SMTP existente si el plan permite conexiones SMTP.

## Publicar el frontend en Cloudflare Pages

Cloudflare Pages sirve los archivos estáticos. Sus Functions envían las rutas `/api/*` y `/uploads/*` a Railway, así la sesión por cookies conserva el mismo dominio. Pages usa Direct Upload con Wrangler; no conectes el proyecto Pages a GitHub.

1. Cuando hayas verificado los datos en Railway, genera un dominio HTTPS para el servicio `app`. No uses el hostname privado `.railway.internal`, porque Pages necesita alcanzar el backend desde Internet.
2. Autentícate en Cloudflare y crea el proyecto Pages con Wrangler:

   ```powershell
   Set-Location worker
   npx --yes --package=wrangler@4 wrangler login
   npx --yes --package=wrangler@4 wrangler pages project create mi-tienda-streaming-web --production-branch master
   ```

3. Configura el secreto del backend y despliega desde este equipo:

   ```powershell
   npx --yes --package=wrangler@4 wrangler pages secret put RAILWAY_ORIGIN_URL --project-name mi-tienda-streaming-web
   npm run deploy
   ```

   Cuando Wrangler pida el valor, introduce el dominio HTTPS público de Railway. Pages quedará disponible en `https://mi-tienda-streaming-web.pages.dev`.
4. Verifica el catálogo, las sesiones de administrador/distribuidor, las imágenes y pedidos. Railway conserva la integración GitHub únicamente para desplegar el backend; Pages recibe los archivos con Wrangler.

No guardes URLs de base de datos, contraseñas, valores de secretos ni el archivo `render-backup.dump` en Git.
