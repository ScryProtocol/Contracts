// Web Push from the server's side (RFC 8030), with nothing but Web Crypto: the VAPID signature that says which
// deployment is sending (RFC 8292), and the payload encrypted to the browser's own keys (RFC 8291, aes128gcm of
// RFC 8188), so the push service carries it without reading it. No `cloudflare:workers` and no `node:` import, so the
// Worker runs it as it is and `node --test` loads it directly (tests/web-push.test.mjs). `fetch` can be handed in.

/** What the service worker (public/sw.js) shows: the notification's words, where tapping it goes (relative to the app), and its tag. */
export type PushMessage = { title: string; body: string; url: string; tag: string };
/** This deployment's VAPID key pair (base64url: the public key uncompressed, 65 bytes; the private scalar, 32) and who runs it. */
export type Vapid = { publicKey: string; privateKey: string; subject: string };
/** One browser's subscription: where to post, and its keys (base64url: an uncompressed P-256 point, and a 16-byte secret). */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushOutcome = "sent" | "gone" | "failed";
/** What became of one push: `status` is the push service's answer, when there was one; `error`, what was thrown instead. */
export type PushResult = { outcome: PushOutcome; status?: number; error?: unknown };

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;

export function b64url(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** The bytes of a base64url string (its padding optional). Throws on anything else: standard base64's `+` and `/` included. */
export function unb64url(text: string): Bytes {
  const bare = text.replace(/={1,2}$/, "");
  if (!/^[A-Za-z0-9_-]*$/.test(bare) || bare.length % 4 === 1) throw new Error("Not base64url.");
  const raw = atob(bare.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (bare.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function concat(...parts: ArrayLike<number>[]): Bytes {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** An uncompressed P-256 public key: 65 bytes, starting 0x04. */
const isPoint = (bytes: Uint8Array) => bytes.length === 65 && bytes[0] === 4;

/**
 * This deployment's VAPID settings: "off" while any of the three is missing (nobody is offered notifications), and
 * "invalid" when they are all set but couldn't sign anything (a key the wrong size, a subject the push services would
 * refuse), which /api/health counts as not fit to serve. Keys of the right sizes may still not be a pair: see
 * vapidUsable, which is asked before they're used.
 */
export function vapidSettings(publicKey?: string, privateKey?: string, subject?: string): Vapid | "off" | "invalid" {
  if (!publicKey || !privateKey || !subject) return "off";
  try {
    if (!isPoint(unb64url(publicKey)) || unb64url(privateKey).length !== 32) return "invalid";
  } catch { return "invalid"; }
  if (!/^(mailto:\S+|https:\/\/\S+)$/.test(subject)) return "invalid";
  return { publicKey, privateKey, subject };
}

/** The last key pair vapidUsable was asked about, and its answer. */
let checked: { pair: string; usable: Promise<boolean> } | null = null;
/**
 * Whether `vapid`'s keys really are a P-256 key pair: the public key a point on the curve, the private key one Web
 * Crypto imports, and the two a pair (a signature by one checks out with the other). vapidSettings only looks at
 * their sizes, so this is what decides whether notifications are offered, and what /api/health says. Asked once an
 * isolate for each pair: the answer is kept.
 */
export function vapidUsable(vapid: Pick<Vapid, "publicKey" | "privateKey">): Promise<boolean> {
  const pair = `${vapid.publicKey} ${vapid.privateKey}`;
  if (checked?.pair !== pair) checked = { pair, usable: checkPair(vapid) };
  return checked.usable;
}
async function checkPair(vapid: Pick<Vapid, "publicKey" | "privateKey">): Promise<boolean> {
  try {
    const point = unb64url(vapid.publicKey);
    const jwk: JsonWebKey = { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33)), d: vapid.privateKey };
    const curve = { name: "ECDSA", namedCurve: "P-256" };
    const [signing, verifying] = await Promise.all([
      crypto.subtle.importKey("jwk", jwk, curve, false, ["sign"]),
      crypto.subtle.importKey("raw", point, curve, false, ["verify"]),
    ]);
    const probe = utf8("chow vapid pair");
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signing, probe);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifying, signature, probe);
  } catch {
    return false;
  }
}

// The signing key, imported once an isolate, and each push service's token, kept until an hour before it expires:
// one signature per service, not one per push.
let signer: { privateKey: string; publicKey: string; key: Promise<CryptoKey> } | null = null;
const tokens = new Map<string, { header: string; exp: number }>();
function signingKey(vapid: Vapid): Promise<CryptoKey> {
  if (signer?.privateKey !== vapid.privateKey || signer.publicKey !== vapid.publicKey) {
    tokens.clear();
    const point = unb64url(vapid.publicKey);
    const jwk: JsonWebKey = { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33)), d: vapid.privateKey };
    const key = crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    // A key that didn't import is tried again next time, not remembered.
    key.catch(() => { if (signer?.key === key) signer = null; });
    signer = { privateKey: vapid.privateKey, publicKey: vapid.publicKey, key };
  }
  return signer.key;
}
/** How long a VAPID token is good for (the services take up to a day), and how long before that a fresh one is made. */
const TOKEN_SECONDS = 12 * 3600, TOKEN_SPARE_MS = 3600 * 1000;

/**
 * The Authorization header for a push to `endpoint`: `vapid t=<JWT>, k=<public key>`, the JWT signed ES256 for the
 * push service's origin. Web Crypto's ECDSA signature is already the 64-byte r‖s that JWS wants.
 */
export async function vapidAuthorization(endpoint: string, vapid: Vapid, now: number): Promise<string> {
  const aud = new URL(endpoint).origin;
  const kept = `${vapid.publicKey} ${vapid.subject} ${aud}`;
  const key = await signingKey(vapid);
  const hit = tokens.get(kept);
  if (hit && hit.exp * 1000 - now > TOKEN_SPARE_MS) return hit.header;
  const exp = Math.floor(now / 1000) + TOKEN_SECONDS;
  const part = (value: unknown) => b64url(utf8(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud, exp, sub: vapid.subject })}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(unsigned)));
  const header = `vapid t=${unsigned}.${b64url(signature)}, k=${vapid.publicKey}`;
  tokens.set(kept, { header, exp });
  return header;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}
/** The largest plain text a push carries: the services cap the body at 4096 bytes, of which the header takes 86 and the tag and delimiter 17. */
export const MAX_PLAIN = 3000;
const RECORD_SIZE = 4096;

/**
 * `plain` encrypted for one browser, as the body of the push (RFC 8291, a single aes128gcm record): a fresh ECDH key
 * pair and salt each time, unless `fixed` gives them (the RFC's own example, in the tests). Throws when the
 * subscription's keys aren't an uncompressed P-256 point and a 16-byte secret, or `plain` is over MAX_PLAIN.
 */
export async function encryptPayload(plain: Uint8Array, target: PushTarget, fixed?: { salt: Uint8Array; keys: CryptoKeyPair }): Promise<Bytes> {
  const ua = unb64url(target.p256dh), secret = unb64url(target.auth);
  if (!isPoint(ua) || secret.length !== 16) throw new Error("That subscription's keys aren't right.");
  if (plain.length > MAX_PLAIN) throw new Error(`A push carries at most ${MAX_PLAIN} bytes.`);
  const keys = fixed?.keys ?? await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey) as ArrayBuffer);
  const theirs = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, keys.privateKey, 256));
  const ikm = await hkdf(secret, ecdh, concat(utf8("WebPush: info\0"), ua, as), 32);
  const salt = fixed ? concat(fixed.salt) : crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // One record, so the last: the 0x02 delimiter and no padding.
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aes, concat(plain, [2])));
  const header = new Uint8Array(new ArrayBuffer(21));
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = as.length;
  return concat(header, as, cipher);
}

/**
 * `message` as the bytes a push carries: its JSON, with the body shortened by whole characters (an ellipsis marking
 * the cut) until it fits MAX_PLAIN. Throws when even no body at all wouldn't fit.
 */
export function pushBytes(message: PushMessage): Bytes {
  const encode = (m: PushMessage) => utf8(JSON.stringify(m));
  const whole = encode(message);
  if (whole.length <= MAX_PLAIN) return whole;
  const chars = [...message.body];
  const cut = (n: number) => encode({ ...message, body: chars.slice(0, n).join("") + "…" });
  if (cut(0).length > MAX_PLAIN) throw new Error(`A push carries at most ${MAX_PLAIN} bytes.`);
  let lo = 0, hi = chars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cut(mid).length <= MAX_PLAIN) lo = mid; else hi = mid - 1;
  }
  return cut(lo);
}

/** The push services browsers subscribe with: Chrome's (and Edge's FCM), Firefox's, Windows' and Apple's. */
const SERVICES = ["fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com"];
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
/** Whether `origin` (the app's own APP_ORIGIN) is plain http on this machine: a test's, never a deployment's. */
export function isLoopbackOrigin(origin: string | undefined): boolean {
  try { const url = new URL(origin ?? ""); return url.protocol === "http:" && LOOPBACK.includes(url.hostname); }
  catch { return false; }
}
/**
 * Whether chow may post to `endpoint`, an address a visitor handed it: https to one of the browsers' push services
 * (the host itself, or one under it), on the usual port. `loopback`: the app itself runs on this machine (see
 * isLoopbackOrigin), so a test's stand-in on plain http here is allowed too. Checked as it's given and again as it's used.
 */
export function pushEndpointOk(endpoint: string, loopback: boolean): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.username || url.password) return false;
  if (url.protocol === "https:") return !url.port && SERVICES.some((s) => url.hostname === s || url.hostname.endsWith("." + s));
  return loopback && url.protocol === "http:" && LOOPBACK.includes(url.hostname);
}
/**
 * Whether a notice pushed to each of its account's devices, with these outcomes, is done with: a device took it, or
 * no device is left to take it (every one gone). One that failed while the rest were gone is still owed a delivery,
 * so it isn't done, and is tried again.
 */
export const pushDone = (outcomes: PushOutcome[]) => outcomes.includes("sent") || outcomes.every((o) => o === "gone");
/** A Topic header's value: up to 32 base64url characters (a newer push with the same topic replaces one not yet delivered). */
const TOPIC = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * One push to one browser: encrypted, signed, and posted. `ttl`: seconds the service keeps it for a device that's
 * away. The service's 201 (or 200, 202) is "sent"; 404 and 410, "gone" (the browser let the subscription go, so the
 * caller forgets it); anything else, or nothing at all, "failed". Nothing is reported here: the caller logs, with
 * `status`, never the endpoint.
 */
export async function sendPush(target: PushTarget, message: PushMessage, vapid: Vapid, opts: {
  ttl: number; topic?: string; urgency?: "normal" | "high"; now: number; fetcher?: typeof fetch;
}): Promise<PushResult> {
  try {
    const body = await encryptPayload(pushBytes(message), target);
    const headers: Record<string, string> = {
      Authorization: await vapidAuthorization(target.endpoint, vapid, opts.now),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(Math.max(0, Math.floor(opts.ttl))),
      Urgency: opts.urgency ?? "normal",
    };
    if (opts.topic && TOPIC.test(opts.topic)) headers.Topic = opts.topic;
    // Called bare, never as a method: the Worker's own fetch refuses to run with another `this`.
    const fetcher = opts.fetcher ?? fetch;
    const res = await fetcher(target.endpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(10000) });
    await res.body?.cancel().catch(() => {});
    const outcome: PushOutcome = res.status === 404 || res.status === 410 ? "gone" : [200, 201, 202].includes(res.status) ? "sent" : "failed";
    return { outcome, status: res.status };
  } catch (error) {
    return { outcome: "failed", error };
  }
}
