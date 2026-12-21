const ALLOWED_METHODS = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request, env),
      });
    }

    if (!env.ORIGIN_URL) {
      return new Response("ORIGIN_URL is not configured", { status: 500 });
    }

    const originUrl = env.ORIGIN_URL;
    let origin;
    let requestUrl;

    try {
      origin = new URL(originUrl);
      requestUrl = new URL(request.url);
    } catch {
      return new Response("ORIGIN_URL is not a valid HTTPS URL", { status: 500 });
    }

    if (origin.protocol !== "https:") {
      return new Response("ORIGIN_URL must use HTTPS", { status: 500 });
    }

    const upstreamUrl = new URL(requestUrl.pathname + requestUrl.search, origin);
    const upstreamHeaders = new Headers(request.headers);
    upstreamHeaders.set("Host", origin.host);
    upstreamHeaders.set("X-Forwarded-Host", requestUrl.host);
    upstreamHeaders.set("X-Forwarded-Proto", "https");

    let upstreamRequest;
    try {
      upstreamRequest = new Request(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        body: request.body,
        redirect: "manual",
        duplex: "half",
      });
    } catch (error) {
      return new Response(`Unable to create upstream request: ${error.message}`, {
        status: 502,
      });
    }

    let response;
    try {
      response = await fetch(upstreamRequest);
    } catch (error) {
      return new Response(`Could not reach the origin server: ${error.message}`, {
        status: 502,
        headers: corsHeaders(request, env),
      });
    }

    const responseHeaders = new Headers(response.headers);
    for (const name of [
      "Access-Control-Allow-Origin",
      "Access-Control-Allow-Credentials",
      "Access-Control-Allow-Headers",
      "Access-Control-Allow-Methods",
    ]) {
      responseHeaders.delete(name);
    }
    for (const [name, value] of corsHeaders(request, env)) {
      responseHeaders.set(name, value);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  },
};

function corsHeaders(request, env) {
  const requestOrigin = request.headers.get("Origin");
  const allowedOrigins = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const allowedOrigin =
    allowedOrigins.length === 0 ||
    (requestOrigin && allowedOrigins.includes(requestOrigin))
      ? requestOrigin || "*"
      : "";

  const headers = new Headers();
  if (allowedOrigin) headers.set("Access-Control-Allow-Origin", allowedOrigin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Requested-With",
  );
  headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
  headers.set("Vary", "Origin");
  return headers;
}
