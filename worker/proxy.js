export async function proxyToRailway(request, originUrl) {
  if (!originUrl) {
    return new Response("RAILWAY_ORIGIN_URL is not configured", { status: 500 });
  }

  let origin;
  try {
    origin = new URL(originUrl);
  } catch {
    return new Response("RAILWAY_ORIGIN_URL is not a valid HTTPS URL", { status: 500 });
  }
  if (origin.protocol !== "https:") {
    return new Response("RAILWAY_ORIGIN_URL must use HTTPS", { status: 500 });
  }

  const incomingUrl = new URL(request.url);
  const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, origin);
  const upstreamRequest = new Request(upstreamUrl, request);
  upstreamRequest.headers.delete("host");
  upstreamRequest.headers.set("X-Forwarded-Host", incomingUrl.host);
  upstreamRequest.headers.set("X-Forwarded-Proto", "https");

  try {
    return await fetch(upstreamRequest);
  } catch (error) {
    console.error("Could not reach the Railway origin:", error);
    return new Response("Could not reach the application server", { status: 502 });
  }
}
