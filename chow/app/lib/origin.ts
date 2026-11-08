// Behind nginx the Worker's request.url carries the internal scheme
// (http://…), while the browser's Origin header carries the public one
// (https://pogchamp.tv). Prefer X-Forwarded-Proto so the same-origin
// CSRF check compares against what the browser actually used.
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("X-Forwarded-Proto");
  return proto ? `${proto}://${url.host}` : url.origin;
}

/**
 * The visitor's network address, for rate limits: the last hop of X-Forwarded-For, which the reverse proxy appends
 * after whatever the visitor sent, else Cloudflare's own header at its edge, else "unknown". Either header is the
 * visitor's to write until the proxy sets it, so the README says what nginx must set and drop.
 */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("X-Forwarded-For");
  const last = forwarded?.split(",").pop()?.trim();
  return last || request.headers.get("CF-Connecting-IP") || "unknown";
}
