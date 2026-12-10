// A browser's side of Web Push, for the tests (tests/web-push.test.mjs, tests/push-integration.mjs): keys of its own
// to subscribe with, and reading back what a push service was handed, as a browser would (RFC 8291).
import { b64url, unb64url } from "../app/lib/web-push.ts";

const subtle = crypto.subtle;
const utf8 = (text) => new TextEncoder().encode(text);
const hkdf = async (salt, ikm, info, bytes) => new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info },
  await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), bytes * 8));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

/** Opens one aes128gcm record: reads the header, derives the key and nonce with the browser's private key, and decrypts. */
export async function decrypt(body, uaPublic, uaPrivateKey, auth) {
  const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset).getUint32(16), idlen = body[20];
  const as = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
  const theirs = await subtle.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: theirs }, uaPrivateKey, 256));
  const ikm = await hkdf(auth, ecdh, join(utf8("WebPush: info\0"), uaPublic, as), 32);
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const key = await subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const padded = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, key, cipher));
  return { salt, rs, idlen, as, plain: padded.slice(0, -1), delimiter: padded.at(-1) };
}

/** A browser's subscription to `endpoint`, as PushSubscription.toJSON() gives it, and a way to read what's sent to it. */
export async function browser(endpoint) {
  const keys = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPublic = new Uint8Array(await subtle.exportKey("raw", keys.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const target = { endpoint, p256dh: b64url(uaPublic), auth: b64url(auth) };
  return {
    target,
    subscription: { endpoint, expirationTime: null, keys: { p256dh: target.p256dh, auth: target.auth } },
    read: (body) => decrypt(body, uaPublic, keys.privateKey, auth),
    /** The JSON a push carried. */
    message: async (body) => JSON.parse(new TextDecoder().decode((await decrypt(body, uaPublic, keys.privateKey, auth)).plain)),
  };
}

/** A VAPID Authorization header's parts: the JWT's header and claims, the signed text and signature, and the public key. */
export function readVapid(header) {
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header ?? "");
  if (!m) return null;
  const json = (part) => JSON.parse(new TextDecoder().decode(unb64url(part)));
  return { head: json(m[1]), claims: json(m[2]), signed: utf8(`${m[1]}.${m[2]}`), signature: unb64url(m[3]), key: m[4] };
}
