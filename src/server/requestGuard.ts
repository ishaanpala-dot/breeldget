/**
 * Breeldget has no login because it only serves this computer. These checks keep that
 * true: without them, any website open in the same browser could call the local API,
 * either directly (cross-site request) or by pointing its own domain at 127.0.0.1
 * (DNS rebinding).
 */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function parseHost(host: string | null): URL | null {
  if (!host) return null;
  try {
    return new URL(`http://${host}`);
  } catch {
    return null;
  }
}

/** Returns the reason to refuse a request, or null to allow it. */
export function getRefusalReason(request: { method: string; headers: Headers }): string | null {
  const host = parseHost(request.headers.get("host"));
  if (!host || !LOOPBACK_HOSTS.has(host.hostname)) {
    return "Breeldget only answers requests made from this computer.";
  }
  if (READ_METHODS.has(request.method)) return null;

  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const crossOrigin = origin !== null && origin !== `http://${host.host}`;
  const crossSite = fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none";
  if (crossOrigin || crossSite) return "This change was requested by another website.";
  return null;
}
