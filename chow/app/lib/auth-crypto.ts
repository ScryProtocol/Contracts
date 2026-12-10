import { randomBytes, scrypt, timingSafeEqual, createHash, createHmac } from "node:crypto";
import { Buffer } from "node:buffer";

// OWASP's 16 MiB scrypt profile fits the Worker's memory budget.
const COST = { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };
const PREFIX = "scrypt$16384$8$5";
const HEX32 = /^[a-f0-9]{64}$/;
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, Buffer.from(salt, "hex"), 32, COST, (error, key) => error ? reject(error) : resolve(key));
});

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt);
  try { return `${PREFIX}$${salt}$${key.toString("hex")}`; }
  finally { key.fill(0); }
}

export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  const parts = encoded?.split("$");
  const valid = parts?.length === 6 && parts.slice(0, 4).join("$") === PREFIX
    && /^[a-f0-9]{32}$/.test(parts[4]) && HEX32.test(parts[5]);
  // Unknown accounts take the same expensive path as an incorrect password.
  const salt = valid ? parts![4] : "00000000000000000000000000000000";
  const key = await derive(password, salt);
  const expected = Buffer.from(valid ? parts![5] : "0".repeat(64), "hex");
  try { return timingSafeEqual(key, expected) && !!valid; }
  finally { key.fill(0); expected.fill(0); }
}

export const randomSecret = () => randomBytes(32).toString("hex");
export const secretHash = (purpose: string, value: string) => createHash("sha256").update(`${purpose}:${value}`).digest("hex");
/**
 * The key in a link that works without signing in (a calendar feed, "stop these emails", a password reset): made with
 * the deployment's KEY_SECRET, so whoever reads the accounts table, a backup of it included, still can't make one.
 * Without a secret set it falls back to a plain hash of what's in the table, which is fine for a preview and no more.
 */
export const linkKey = (secret: string | undefined, purpose: string, value: string) =>
  secret ? createHmac("sha256", secret).update(`${purpose}:${value}`).digest("hex") : secretHash(purpose, value);
/**
 * A stored "password" that no password matches: for an account whose password Firebase keeps (see
 * app/lib/firebase-auth.ts). Random, so the link keys made from it are still the account's own.
 */
export const noPassword = () => `firebase$${randomBytes(32).toString("hex")}`;
export const recoveryText = (secret: string) => secret.match(/.{1,8}/g)!.join("-");
export const normalizeRecovery = (value: string) => value.replace(/[\s-]/g, "").toLowerCase();
export function validRecovery(value: string, hash: string | null): boolean {
  const normalized = normalizeRecovery(value);
  const actual = Buffer.from(secretHash("recovery", normalized), "hex");
  const expected = Buffer.from(hash && HEX32.test(hash) ? hash : "0".repeat(64), "hex");
  return timingSafeEqual(actual, expected) && HEX32.test(normalized) && !!hash;
}

/** How long a password-reset link works. */
export const RESET_MINUTES = 60;
/**
 * A password-reset link's token: the account, when the link expires, and a key over both and the password hash as it
 * stands, so the link stops working once the password changes (used, or changed another way) or the hour is up.
 * `secret`: the deployment's KEY_SECRET (see linkKey).
 */
export function resetToken(userId: string, passwordHash: string, expires: number, secret?: string): string {
  return `${encodeURIComponent(userId)}.${expires}.${linkKey(secret, "reset", `${userId}:${passwordHash}:${expires}`)}`;
}
export function parseResetToken(token: string): { userId: string; expires: number; key: string } | null {
  const m = /^([^.]{1,200})\.(\d{1,16})\.([a-f0-9]{64})$/.exec(token);
  if (!m) return null;
  try { return { userId: decodeURIComponent(m[1]!), expires: Number(m[2]), key: m[3]! }; } catch { return null; }
}
/** Whether a parsed reset token still holds for the account's password hash now, and hasn't expired. */
export function validReset(parsed: { userId: string; expires: number; key: string }, passwordHash: string, now = Date.now(), secret?: string): boolean {
  const expected = linkKey(secret, "reset", `${parsed.userId}:${passwordHash}:${parsed.expires}`);
  return timingSafeEqual(Buffer.from(parsed.key, "hex"), Buffer.from(expected, "hex")) && parsed.expires >= now;
}

export function isLoopback(request: Request) {
  const url = new URL(request.url);
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}
export const cookieName = (request: Request) => isLoopback(request) ? "chow_session" : "__Host-chow_session";
export const SESSION_SECONDS = 30 * 24 * 60 * 60;
export function sessionCookie(request: Request, secret: string, clear = false): string {
  return `${cookieName(request)}=${clear ? "" : secret}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_SECONDS}${isLoopback(request) ? "" : "; Secure"}`;
}
export function readSession(request: Request): string | null {
  const name = cookieName(request);
  const matches = (request.headers.get("Cookie") || "").split(";").map(x => x.trim()).filter(x => x.startsWith(name + "="));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(name.length + 1);
  return HEX32.test(token) ? token : null;
}
