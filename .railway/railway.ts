import {
  defineRailway,
  github,
  postgres,
  project,
  service,
} from "railway/iac";

export default defineRailway(() => {
  const database = postgres("Postgres");
  const app = service("app", {
    source: github("alexbd984/mi-tienda-streaming", { branch: "master" }),
    build: "npm run build",
    start: "npm start",
    healthcheck: "/api/products",
    healthcheckTimeout: 120,
    env: {
      DATABASE_URL: database.env.DATABASE_URL,
      DATABASE_SSL: "false",
      NODE_ENV: "production",
    },
  });

  return project("mi-tienda-streaming", {
    variables: {
      ignore: [
        "app/ADMIN_EMAIL",
        "app/ADMIN_PASSWORD",
        "app/PAYMENT_NEQUI",
        "app/SMTP_HOST",
        "app/SMTP_PORT",
        "app/SMTP_SECURE",
        "app/SMTP_USER",
        "app/SMTP_PASS",
        "app/SMTP_FROM",
      ],
    },
    resources: [app, database],
  });
});
