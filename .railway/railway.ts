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
    resources: [app, database],
  });
});
