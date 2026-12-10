// Checking a Firebase Authentication ID token: the signed note a browser gets from Firebase when someone signs in,
// and hands to chow as proof of who they are (see app/lib/firebase-auth.ts, POST /api/auth "firebase"). Nothing here
// talks to the network or reads settings: the caller says which project the token must be for and finds the key.

/** What an ID token says, once it has been checked. Times are in seconds, as the token carries them. */
export type FirebaseClaims = { uid: string; email: string; emailVerified: boolean; authTime: number; issuedAt: number; expires: number };

/** A token that proves nothing: malformed, for another project, expired, or not signed by Google. Safe to show. */
export class TokenError extends Error {}

const b64url = (part: string): Uint8Array<ArrayBuffer> => {
  if (!/^[A-Za-z0-9_-]*$/.test(part)) throw new TokenError("That sign-in didn’t check out. Please sign in again.");
  const text = atob(part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (part.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(text.length));
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
};
const json = (part: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b64url(part)));
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof TokenError) throw error;
  }
  throw new TokenError("That sign-in didn’t check out. Please sign in again.");
};

/** A few minutes' grace between this clock and Google's. */
const SKEW_SECONDS = 300;

/**
 * Checks `token` and returns what it says, or throws TokenError. It must be for `projectId` and from that project's
 * issuer, unexpired, and signed (RS256) by the key its header names, which `keyFor` finds among Google's published
 * ones. `unsigned` is for the Firebase Auth emulator alone, whose tokens carry no signature at all: it accepts only
 * those, so a deployment can never be both.
 */
export async function verifyFirebaseToken(token: string, options: {
  projectId: string;
  keyFor: (kid: string) => Promise<CryptoKey | null>;
  now?: number;
  unsigned?: boolean;
}): Promise<FirebaseClaims> {
  const bad = (why = "That sign-in didn’t check out. Please sign in again.") => new TokenError(why);
  if (typeof token !== "string" || token.length > 4096) throw bad();
  const parts = token.split(".");
  if (parts.length !== 3) throw bad();
  const [head, body, signature] = parts as [string, string, string];
  const header = json(head), claims = json(body);

  if (options.unsigned) {
    if (header.alg !== "none" || signature !== "") throw bad();
  } else {
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.kid.length > 200) throw bad();
    const key = await options.keyFor(header.kid);
    if (!key) throw bad();
    const signed = new TextEncoder().encode(`${head}.${body}`);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(signature), signed);
    if (!ok) throw bad();
  }

  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const whole = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : null);
  const expires = whole(claims.exp), issuedAt = whole(claims.iat), authTime = whole(claims.auth_time);
  if (claims.aud !== options.projectId || claims.iss !== `https://securetoken.google.com/${options.projectId}`) throw bad();
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) throw bad();
  if (expires === null || issuedAt === null || authTime === null) throw bad();
  if (expires <= now) throw bad("That sign-in has expired. Please sign in again.");
  if (issuedAt > now + SKEW_SECONDS || authTime > now + SKEW_SECONDS) throw bad();
  if (typeof claims.email !== "string" || !claims.email) throw bad("Sign in with an email address to use chow.");
  return { uid: claims.sub, email: claims.email, emailVerified: claims.email_verified === true, authTime, issuedAt, expires };
}

/** Google's published signing keys (a JWK set), by key id, ready to verify with. Keys that aren't RSA signing keys are left out. */
export async function importSigningKeys(jwks: unknown): Promise<Map<string, CryptoKey>> {
  const out = new Map<string, CryptoKey>();
  const keys = (jwks as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(keys)) return out;
  for (const jwk of keys as (JsonWebKey & { kid?: string })[]) {
    if (!jwk || jwk.kty !== "RSA" || typeof jwk.kid !== "string" || !jwk.n || !jwk.e) continue;
    try {
      out.set(jwk.kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    } catch { /* one unreadable key doesn't spoil the rest */ }
  }
  return out;
}
