import { env } from "cloudflare:workers";
import { clientAddress, requestOrigin } from "../../lib/origin";
import { z } from "zod";
import { getChatGPTUser } from "../../chatgpt-auth";
import { hashPassword, verifyPassword, randomSecret, secretHash, recoveryText, validRecovery,
  readSession, sessionCookie, SESSION_SECONDS, RESET_MINUTES, parseResetToken, resetToken, validReset } from "../../lib/auth-crypto";
import { withBase } from "../../lib/base-path";
import { noticeStatements } from "../../lib/notify";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, changeGroup, privateGroup } from "../../lib/domain";
import type { GroupState, Profile } from "../../lib/types";

type Account = { id: string; email: string; password_hash: string; recovery_hash: string; version: number };
const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
class AuthError extends Error { constructor(message: string, readonly status = 400) { super(message); } }
function need(value: unknown, message: string, status = 400): asserts value { if (!value) throw new AuthError(message, status); }

const emailSchema = z.string().trim().toLowerCase().max(254).email();
const passwordSchema = z.string().min(8, "Use at least 8 characters for your password.").max(128);

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get("export") === "1") return exportAccount(request);
  // Platform identity is used only by the explicit migration flow, never as the new login.
  if (params.get("legacy") !== "1") return json({ legacyName: null });
  const user = await getChatGPTUser();
  return json({ legacyName: user?.displayName || null });
}

type Row = { id: string; data: string; version: number };
/** The groups `userId` is in (`member`) or has asked to join (`request`), found by index (see group_people in db/schema.ts). */
async function peopleRows(userId: string, kind: "member" | "request"): Promise<Row[]> {
  return (await db().prepare("SELECT g.id, g.data, g.version FROM groups g JOIN group_people p ON p.group_id=g.id WHERE p.account_id=? AND p.kind=?").bind(userId, kind).all<Row>()).results;
}

/**
 * GET /api/auth?export=1: everything Chow holds about the signed-in account, as one JSON file to keep: the account,
 * the household, each group they're in as its members see it (closed ones included: their record is kept), each
 * request they've made to join one, and the saved recipes.
 */
async function exportAccount(request: Request) {
  try {
    const user = await getChowUser(request);
    need(user, "Sign in to download your data.", 401);
    const profile = await db().prepare("SELECT data FROM profiles WHERE id=?").bind(user.userId).first<{ data: string }>();
    const groups = (await peopleRows(user.userId, "member")).map(r => privateGroup(JSON.parse(r.data) as GroupState, user.userId));
    const requests = (await peopleRows(user.userId, "request")).flatMap(r => {
      const g = JSON.parse(r.data) as GroupState;
      return g.requests.filter(x => x.userId === user.userId).map(x => ({ groupId: g.id, group: g.name, ...x }));
    }).sort((a, b) => a.at - b.at);
    const recipes = (await db().prepare("SELECT id, data, saved_at FROM saved_recipes WHERE owner_id=? ORDER BY saved_at").bind(user.userId).all<{ id: string; data: string; saved_at: number }>()).results
      .map(r => ({ id: r.id, savedAt: r.saved_at, recipe: JSON.parse(r.data) }));
    // Everything they've said in any group's chat, with the group's name (see db/schema.ts, messages).
    const messages = (await db().prepare("SELECT m.id, m.group_id, json_extract(g.data, '$.name') AS group_name, m.text, m.at FROM messages m LEFT JOIN groups g ON g.id=m.group_id WHERE m.account_id=? ORDER BY m.at").bind(user.userId)
      .all<{ id: string; group_id: string; group_name: string | null; text: string; at: number }>()).results
      .map(r => ({ id: r.id, groupId: r.group_id, group: r.group_name ?? "", text: r.text, at: r.at }));
    const body = { exportedAt: new Date().toISOString(), account: { id: user.userId, email: user.email }, profile: profile ? JSON.parse(profile.data) : null, groups, requests, recipes, messages };
    return json(body, 200, { "Content-Disposition": `attachment; filename="chow-${new Date().toISOString().slice(0, 10)}.json"` });
  } catch (error) {
    if (error instanceof AuthError) return json({ error: error.message }, error.status);
    const ref = reportFailure("api/auth", error, { action: "export" });
    return json({ error: withRef("Chow couldn't put your data together. Please try again.", ref), ref }, 500);
  }
}

/**
 * Applies `action` for `userId` to the group in `row` under compare-and-swap, reading it again when it moved on. A
 * closed group is history and holds nobody, and a request no longer waiting has nothing to withdraw: both are left as
 * they are. What still holds them is said in a 409.
 */
async function leave(row: Row, userId: string, profile: Profile | null, action: "group.leave" | "request.withdraw") {
  let current = row;
  for (let retry = 0; ; retry++) {
    const g: GroupState = JSON.parse(current.data);
    if (g.closed) return;
    if (action === "group.leave" && !g.members.some(m => m.userId === userId)) return;
    if (action === "request.withdraw" && !g.requests.some(r => r.userId === userId && r.status === "pending")) return;
    need(action !== "group.leave" || g.ownerId !== userId, `You own ${g.name}. Hand it over to a host, or close it, before deleting your account.`, 409);
    let next: GroupState;
    // Neither action reads the household, so an account that never set one up (and so is in no group) is fine here.
    try { next = changeGroup(g, userId, profile as Profile, action, {}); }
    catch (e) { throw new AuthError(`${g.name}: ${e instanceof ChowError ? e.message : "you can't leave it yet."}`, 409); }
    const written = await db().prepare("UPDATE groups SET data=?,version=version+1 WHERE id=? AND version=? RETURNING id")
      .bind(JSON.stringify(next), current.id, current.version).first<{ id: string }>();
    if (written) return;
    need(retry < 5, "The group changed as you left it. Please try again.", 409);
    const fresh = await db().prepare("SELECT id, data, version FROM groups WHERE id=?").bind(current.id).first<Row>();
    if (!fresh) return;
    current = fresh;
  }
}

/**
 * DELETE /api/auth, with the password: the account goes, with its sessions, household and saved recipes, after
 * leaving every group by the same rules as leaving from People and withdrawing every request still waiting. A group
 * the account owns has to be handed over or closed first, and a group that still holds them says what to settle.
 * Group history keeps what happened. The password is checked under the sign-in limits: a stolen session gets no run
 * at guessing it here.
 */
export async function DELETE(request: Request) {
  try {
    const input = await readInput(request);
    const user = await getChowUser(request);
    need(user, "Sign in to delete your account.", 401);
    const password = z.string().min(1).max(128).parse(input.password);
    const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(user.userId).first<Account>();
    need(account, "Sign in to delete your account.", 401);
    await rateLimit(request, account.email);
    need(await verifyPassword(password, account.password_hash), "That password isn't right.", 401);
    const profileRow = await db().prepare("SELECT data FROM profiles WHERE id=?").bind(user.userId).first<{ data: string }>();
    const profile: Profile | null = profileRow ? JSON.parse(profileRow.data) : null;
    for (const row of await peopleRows(user.userId, "member")) await leave(row, user.userId, profile, "group.leave");
    for (const row of await peopleRows(user.userId, "request")) await leave(row, user.userId, profile, "request.withdraw");
    await db().batch([
      db().prepare("DELETE FROM saved_recipes WHERE owner_id=?").bind(user.userId),
      db().prepare("DELETE FROM chow_sessions WHERE account_id=?").bind(user.userId),
      db().prepare("DELETE FROM profiles WHERE id=?").bind(user.userId),
      db().prepare("DELETE FROM chow_accounts WHERE id=?").bind(user.userId),
    ]);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", true) });
  } catch (error) {
    if (error instanceof AuthError) return json({ error: error.message }, error.status, error.status === 429 ? { "Retry-After": "900" } : {});
    if (error instanceof z.ZodError) return json({ error: "Enter your password to delete your account." }, 422);
    const ref = reportFailure("api/auth", error, { action: "delete" });
    return json({ error: withRef("Chow couldn't delete your account. Please try again.", ref), ref }, 500);
  }
}

async function readInput(request: Request) {
  need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
  need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
  const text = await readBody(request, 4096, () => new AuthError("This update is too large.", 413));
  need(text !== null, "Send an update.");
  try { return z.record(z.unknown()).parse(JSON.parse(text)); }
  catch { throw new AuthError("Invalid update."); }
}

async function rateLimit(request: Request, email: string) {
  const now = Date.now(), end = now + 15 * 60 * 1000;
  const ip = clientAddress(request).slice(0, 100);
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
  let action: string | undefined;
  try {
    const input = await readInput(request);
    action = z.enum(["signup", "login", "recover", "logout", "notify", "forgot", "reset", "password", "email"]).parse(input.action);
    const now = Date.now();
    if (action === "logout") {
      const token = readSession(request);
      if (token) await db().prepare("DELETE FROM chow_sessions WHERE id=?").bind(secretHash("session", token)).run();
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", true) });
    }
    if (action === "notify") {
      // What the account wants email about (see app/lib/notify.ts): the one setting kept on the account itself.
      const user = await getChowUser(request);
      need(user, "Sign in first.", 401);
      const level = z.enum(["all", "some", "none"], { errorMap: () => ({ message: "Choose everything, requests and bookings, or nothing." }) }).parse(input.notify);
      await db().prepare("UPDATE chow_accounts SET notify=? WHERE id=?").bind(level, user.userId).run();
      return json({ ok: true });
    }
    if (action === "forgot") {
      // A reset link by email, if that address has an account: the answer never says whether it does. The link holds
      // for an hour and for the password as it stands (see resetToken); the sender mails it (see app/lib/notify.ts).
      const email = emailSchema.parse(input.email);
      await rateLimit(request, email);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE email=?").bind(email).first<Account>();
      if (account) {
        const expires = now + RESET_MINUTES * 60 * 1000;
        const link = `${env.APP_ORIGIN || requestOrigin(request)}${withBase("/")}?reset=${resetToken(account.id, account.password_hash, expires)}`;
        await db().batch(noticeStatements([{ kind: "reset", groupId: "", to: [account.id], at: now, payload: { link } }]));
      }
      return json({ ok: true });
    }
    if (action === "reset") {
      // The link from the email, with a new password: once, within the hour. Every old session goes.
      const parsed = parseResetToken(z.string().max(400).parse(input.token));
      need(parsed, "That reset link isn’t right. Ask for a new one.", 401);
      const password = passwordSchema.parse(input.password);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(parsed.userId).first<Account>();
      await rateLimit(request, account?.email ?? parsed.userId);
      need(account && validReset(parsed, account.password_hash, now), "That reset link has expired or was already used. Ask for a new one.", 401);
      const passwordHash = await hashPassword(password);
      const token = randomSecret();
      const result = await db().batch([
        db().prepare("UPDATE chow_accounts SET password_hash=?,version=version+1 WHERE id=? AND password_hash=?").bind(passwordHash, account.id, account.password_hash),
        newSession(account.id, passwordHash, token, now),
      ]);
      need(result[0].meta.changes === 1 && result[1].meta.changes === 1, "That reset link was already used. Ask for a new one.", 409);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }
    if (action === "password" || action === "email") {
      // Signed in, with the password: a new password signs every other device out and this one in afresh; a new email
      // is told to the old address, so a change that wasn't theirs can be put back with the password or recovery code.
      const user = await getChowUser(request);
      need(user, "Sign in first.", 401);
      const given = z.string().min(1).max(128).parse(action === "password" ? input.current : input.password);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(user.userId).first<Account>();
      need(account, "Sign in first.", 401);
      await rateLimit(request, account.email);
      need(await verifyPassword(given, account.password_hash), "That password isn't right.", 401);
      if (action === "password") {
        const passwordHash = await hashPassword(passwordSchema.parse(input.password));
        const token = randomSecret();
        const result = await db().batch([
          db().prepare("UPDATE chow_accounts SET password_hash=?,version=version+1 WHERE id=? AND password_hash=?").bind(passwordHash, account.id, account.password_hash),
          newSession(account.id, passwordHash, token, now),
        ]);
        need(result[0].meta.changes === 1 && result[1].meta.changes === 1, "Your password changed elsewhere just now. Sign in again.", 409);
        return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token) });
      }
      const next = emailSchema.parse(input.email);
      need(next !== account.email, "That’s already your email.");
      need(!(await db().prepare("SELECT 1 AS x FROM chow_accounts WHERE email=?").bind(next).first()), "That email is already in use.", 409);
      await db().batch([
        db().prepare("UPDATE chow_accounts SET email=? WHERE id=? AND email=?").bind(next, account.id, account.email),
        ...noticeStatements([{ kind: "emailChanged", groupId: "", to: [account.id], at: now, payload: { to: next, email: account.email } }]),
      ]);
      return json({ ok: true, email: next });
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
    // Never the email or password: only what failed and where.
    const ref = reportFailure("api/auth", error, { action });
    return json({ error: withRef("Chow couldn't sign you in. Please try again.", ref), ref }, 500);
  }
}
