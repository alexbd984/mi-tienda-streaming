const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const outputDir = path.join(rootDir, "pages-dist");
const publicFiles = [
  "index.html",
  "admin.html",
  "distributor.html",
  "cliente-distribuidor.html",
  "script.js",
  "admin.js",
  "distributor.js",
  "style.css",
  "admin.css",
  "robots.txt",
  "sitemap.xml",
];

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
for (const filename of publicFiles) {
  fs.copyFileSync(path.join(rootDir, filename), path.join(outputDir, filename));
}
fs.writeFileSync(
  path.join(outputDir, "_routes.json"),
  JSON.stringify({
    version: 1,
    include: ["/api/*", "/uploads/*", "/admin", "/administracion", "/distributor", "/cliente-distribuidor", "/tienda/*"],
    exclude: [],
  }, null, 2),
);
