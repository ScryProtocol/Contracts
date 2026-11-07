// Behind nginx the Worker's request.url carries the internal scheme
// (http://…), while the browser's Origin header carries the public one
// (https://pogchamp.tv). Prefer X-Forwarded-Proto so the same-origin
// CSRF check compares against what the browser actually used.
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("X-Forwarded-Proto");
  return proto ? `${proto}://${url.host}` : url.origin;
}
