import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { z } from "zod";
import { getChatGPTUser } from "../../chatgpt-auth";
import { hashPassword, verifyPassword, randomSecret, secretHash, recoveryText, validRecovery,
  readSession, sessionCookie, SESSION_SECONDS } from "../../lib/auth-crypto";

type Account = { id: string; email: string; password_hash: string; recovery_hash: string; version: number };
const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
class AuthError extends Error { constructor(message: string, readonly status = 400) { super(message); } }
function need(value: unknown, message: string, status = 400): asserts value { if (!value) throw new AuthError(message, status); }

const emailSchema = z.string().trim().toLowerCase().max(254).email();
const passwordSchema = z.string().min(8, "Use at least 8 characters for your password.").max(128);

export async function GET(request: Request) {
  // Platform identity is used only by the explicit migration flow, never as the new login.
  if (new URL(request.url).searchParams.get("legacy") !== "1") return json({ legacyName: null });
  const user = await getChatGPTUser();
  return json({ legacyName: user?.displayName || null });
}

async function readInput(request: Request) {
  need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
  need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
  const reader = request.body?.getReader();
  need(reader, "Send an update.");
  let size = 0, text = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      need(size <= 4096, "This update is too large.", 413);
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
  try { return z.record(z.unknown()).parse(JSON.parse(text)); }
  catch { throw new AuthError("Invalid update."); }
}

async function rateLimit(request: Request, email: string) {
  const now = Date.now(), end = now + 15 * 60 * 1000;
  const ip = (request.headers.get("CF-Connecting-IP") || "unknown").slice(0, 100);
  const buckets = [
    { key: "ip:" + secretHash("ip", ip), max: 100 },
    { key: "email:" + secretHash("email", email), max: 20 },
    { key: "global", max: 500 },
  ];
  const results = await db().batch([
    db().prepare("DELETE FROM chow_auth_limits WHERE until<?").bind(now),
    ...buckets.map(b => db().prepare(`
      INSERT INTO chow_auth_limits (id,attempts,until) VALUES (?,1,?)
      ON CONFLICT(id) DO UPDATE SET attempts=CASE WHEN until<=? THEN 1 ELSE attempts+1 END,
        until=CASE WHEN until<=? THEN excluded.until ELSE until END
      RETURNING attempts
    `).bind(b.key, end, now, now)),
  ]);
  need(buckets.every((b, i) => Number((results[i + 1].results[0] as { attempts: number })?.attempts) <= b.max),
    "Too many attempts. Wait 15 minutes and try again.", 429);
}

function newSession(id: string, passwordHash: string, token: string, now: number) {
  return db().prepare(`
    INSERT INTO chow_sessions (id,account_id,version,expires)
    SELECT ?,id,version,? FROM chow_accounts WHERE id=? AND password_hash=?
  `).bind(secretHash("session", token), now + SESSION_SECONDS * 1000, id, passwordHash);
}

export async function POST(request: Request) {
  try {
    const input = await readInput(request);
    const action = z.enum(["signup", "login", "recover", "logout"]).parse(input.action);
    const now = Date.now();
    if (action === "logout") {
      const token = readSession(request);
      if (token) await db().prepare("DELETE FROM chow_sessions WHERE id=?").bind(secretHash("session", token)).run();
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", true) });
    }
    const email = emailSchema.parse(input.email);
    await rateLimit(request, email);
    // Login must allow old passwords even if the creation policy later changes.
    const password = action === "login"
      ? z.string().min(1).max(128).parse(input.password)
      : passwordSchema.parse(input.password);
    const token = randomSecret();
    const account = await db().prepare("SELECT * FROM chow_accounts WHERE email=?").bind(email).first<Account>();
    await db().prepare("DELETE FROM chow_sessions WHERE expires<=?").bind(now).run();

    if (action === "login") {
      need(await verifyPassword(password, account?.password_hash || null), "Email or password isn't right.", 401);
      const result = await newSession(account!.id, account!.password_hash, token, now).run();
      need(result.meta.changes === 1, "Your password changed. Please sign in again.", 401);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }

    if (action === "signup") {
      // Linking requires proof of the existing platform identity. Email matching is never proof.
      const link = input.linkLegacy === true;
      const legacy = link ? await getChatGPTUser() : null;
      need(!link || legacy, "Sign in to your existing Chow account first.", 401);
      need(!account, "That email is already in use. Sign in or use your recovery code.", 409);
      const id = legacy?.userId || "email:" + crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const recovery = randomSecret();
      const result = await db().batch([
        db().prepare("INSERT OR IGNORE INTO chow_accounts (id,email,password_hash,recovery_hash,version) VALUES (?,?,?,?,1)")
          .bind(id, email, passwordHash, secretHash("recovery", recovery)),
        newSession(id, passwordHash, token, now),
      ]);
      need(result[0].meta.changes === 1 && result[1].meta.changes === 1,
        "This account already has email sign-in. Sign in or use your recovery code.", 409);
      return json({ ok: true, recoveryCode: recoveryText(recovery) }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }

    const recoveryCode = z.string().max(200).parse(input.recoveryCode);
    need(validRecovery(recoveryCode, account?.recovery_hash || null), "Email or recovery code isn't right.", 401);
    const passwordHash = await hashPassword(password);
    const recovery = randomSecret();
    // Compare-and-swap consumes the recovery code once; versioning revokes every old session.
    const result = await db().batch([
      db().prepare("UPDATE chow_accounts SET password_hash=?,recovery_hash=?,version=version+1 WHERE id=? AND recovery_hash=? AND version=?")
        .bind(passwordHash, secretHash("recovery", recovery), account!.id, account!.recovery_hash, account!.version),
      newSession(account!.id, passwordHash, token, now),
    ]);
    need(result[0].meta.changes === 1 && result[1].meta.changes === 1,
      "That recovery code has already been used. Use the latest code.", 409);
    return json({ ok: true, recoveryCode: recoveryText(recovery) }, 200, { "Set-Cookie": sessionCookie(request, token) });
  } catch (error) {
    if (error instanceof AuthError) return json({ error: error.message }, error.status, error.status === 429 ? { "Retry-After": "900" } : {});
    if (error instanceof z.ZodError) return json({ error: error.issues.map(x => x.message).slice(0, 2).join(" ") }, 422);
    console.error("Chow authentication failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "Chow couldn't sign you in. Please try again." }, 500);
  }
}
