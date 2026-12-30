import { proxyToRailway } from "../proxy.js";

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) {
    return proxyToRailway(request, env.RAILWAY_ORIGIN_URL);
  }

  if (url.pathname === "/administracion") {
    url.pathname = "/admin";
    return next(new Request(url, request));
  }

  if (/^\/tienda\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
    url.pathname = "/cliente-distribuidor";
    return next(new Request(url, request));
  }

  return next();
}
