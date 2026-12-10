// The headers every answer from the Worker carries, set at its door (build/sites-worker.ts). No setting of chow's
// own is read here: the caller says what the page may connect to.

/**
 * The Content-Security-Policy for chow's pages. Everything is the site's own, with these exceptions, each because
 * something on the page needs it:
 *   - inline scripts and styles: the framework writes the page's data into inline scripts, and React writes style
 *     attributes; so this policy is not what stops an injected script. What does is that nothing chow shows is ever
 *     written as HTML: every word a person typed is a text node.
 *   - map tiles from OpenStreetMap (components/hotspot-map.tsx), and data:/blob: images the map and avatars draw;
 *   - `connect`: where the page may send requests besides chow itself: Firebase's sign-in endpoints, where that is used.
 * `frame-ancestors 'none'`: chow is never shown inside another site's frame.
 */
export function contentSecurityPolicy(connect: readonly string[] = []): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "font-src 'self' data:",
    `connect-src ${["'self'", ...connect].join(" ")}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Where Firebase's browser SDK sends sign-in requests: the two Google endpoints, or the test stand-in alone. */
export const firebaseConnect = (emulator?: string): string[] =>
  emulator ? [emulator] : ["https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com"];

/**
 * `response` with the security headers set, whatever set them before: no MIME sniffing, no framing, a referrer that
 * names the site but not the page (a group's invite code is in the address), no device features but the location the
 * map asks for, and, on pages, the policy above. Strict-Transport-Security is the TLS terminator's to send (nginx).
 */
export function withSecurityHeaders(response: Response, options: { connect?: readonly string[] } = {}): Response {
  // A WebSocket upgrade and its like pass through untouched.
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "geolocation=(self), camera=(), microphone=(), payment=(), usb=()");
  if ((headers.get("Content-Type") ?? "").toLowerCase().startsWith("text/html")) headers.set("Content-Security-Policy", contentSecurityPolicy(options.connect));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
