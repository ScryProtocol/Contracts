import { env } from "cloudflare:workers";
import { clientAddress, requestOrigin } from "../../lib/origin";
import { z } from "zod";
import { getChatGPTUser } from "../../chatgpt-auth";
import { hashPassword, verifyPassword, randomSecret, secretHash, recoveryText, validRecovery, noPassword, isLoopback,
  readSession, sessionCookie, SESSION_SECONDS, RESET_MINUTES, parseResetToken, resetToken, validReset } from "../../lib/auth-crypto";
import { FirebaseAuthError, firebaseDelete, firebaseSettings, firebaseSignIn, firebaseSignUp, firebaseUser, type FirebaseSettings } from "../../lib/firebase-auth";
import { withBase } from "../../lib/base-path";
import { noticeStatements } from "../../lib/notify";
import { readBody } from "../../lib/request-body";
import { refund, reserve, type Bucket, type Held } from "../../lib/auth-limits";
import { adoptAccount, keepInStep, type Account } from "../../lib/firebase-accounts";
import { reportFailure, withRef } from "../../lib/report";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, changeGroup, privateGroup } from "../../lib/domain";
import { updateGroup } from "../../lib/group-store";
import { forgetRatings, ownRatings } from "../../lib/ratings";
import { forgetAiPlans } from "../../lib/ai-plans";
import { forgetReporter, ownReports } from "../../lib/moderation";
import { endPlus, forgetPlus, getPlus, ownPlus, plusSettings } from "../../lib/plus";
import type { GroupState, Profile } from "../../lib/types";

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
class AuthError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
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
 * request they've made to join one, the saved recipes, the scores they've given dinners, the reports they've made,
 * the devices with notifications on, and where their chow+ or chow host stands.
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
    // The recipe book: each recipe with its place in it (its star, chapter and their own note on it).
    const recipes = (await db().prepare("SELECT id, data, saved_at, starred, chapter, note FROM saved_recipes WHERE owner_id=? ORDER BY saved_at").bind(user.userId)
      .all<{ id: string; data: string; saved_at: number; starred: number; chapter: string; note: string }>()).results
      .map(r => ({ id: r.id, savedAt: r.saved_at, starred: !!r.starred, chapter: r.chapter, note: r.note, recipe: JSON.parse(r.data) }));
    // Everything they've said in any group's chat, with the group's name (see db/schema.ts, messages).
    const messages = (await db().prepare("SELECT m.id, m.group_id, json_extract(g.data, '$.name') AS group_name, m.text, m.at FROM messages m LEFT JOIN groups g ON g.id=m.group_id WHERE m.account_id=? ORDER BY m.at").bind(user.userId)
      .all<{ id: string; group_id: string; group_name: string | null; text: string; at: number }>()).results
      .map(r => ({ id: r.id, groupId: r.group_id, group: r.group_name ?? "", text: r.text, at: r.at }));
    // The devices with notifications on: when each was turned on and last confirmed, never its address or keys.
    const devices = (await db().prepare("SELECT created, seen FROM push_subscriptions WHERE account_id=? ORDER BY created").bind(user.userId).all<{ created: number; seen: number }>()).results;
    // The scores they gave dinners, with each dinner's group, date and menu (see app/lib/ratings.ts): their own only. A
    // group's export never holds a score, theirs or anyone's, as the group itself never does.
    const ratings = await ownRatings(db(), user.userId);
    // chow+ or chow host as chow has it (see app/lib/plus.ts): its Stripe customer and how the subscription stands, or null if
    // they never set off to pay. The card and the receipts are Stripe's to give, from its portal.
    const plus = ownPlus(await getPlus(db(), user.userId));
    // What they've reported to whoever runs chow (see app/lib/moderation.ts): what they said of which group, and where
    // it stands. Never what a report quoted of anyone else, and never a report someone made about them.
    const reports = await ownReports(db(), user.userId);
    const body = { exportedAt: new Date().toISOString(), account: { id: user.userId, email: user.email }, profile: profile ? JSON.parse(profile.data) : null, groups, requests, recipes, messages, ratings, reports, devices, plus };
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
    const written = await updateGroup(db(), next, current.version).first<{ id: string }>();
    if (written) return;
    need(retry < 5, "The group changed as you left it. Please try again.", 409);
    const fresh = await db().prepare("SELECT id, data, version FROM groups WHERE id=?").bind(current.id).first<Row>();
    if (!fresh) return;
    current = fresh;
  }
}

/**
 * DELETE /api/auth, with the password: the account goes, with its sessions, household, saved recipes and the scores
 * it gave dinners, after leaving every group by the same rules as leaving from People and withdrawing every request
 * still waiting. A group the account owns has to be handed over or closed first, and a group that still holds them
 * says what to settle. Group history keeps what happened, and a report they made to whoever runs chow stays to be
 * dealt with, as nobody's. The password is checked under the sign-in limits: a stolen session gets no run at guessing
 * it here.
 *
 * chow+ or chow host ends with the account: its Stripe customer is deleted, which cancels the subscription at once, with no
 * refund (see endPlus). While Stripe can't be told, the account stays (503): nobody is billed for an account that has gone.
 *
 * An account that signs in with Firebase proves the password to Firebase instead, and sends the ID token that came
 * back within the last few minutes. The Firebase user goes too when chow's own sign-up made it (`firebase_made`);
 * one that was there before chow is someone's sign-in elsewhere, and stays (`signIn: "kept"` in the answer).
 */
export async function DELETE(request: Request) {
  try {
    const input = await readInput(request);
    const user = await getChowUser(request);
    need(user, "Sign in to delete your account.", 401);
    const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(user.userId).first<Account>();
    need(account, "Sign in to delete your account.", 401);
    await allow(request, account.email);
    const fb = firebaseSettings(request);
    let idToken: string | null = null;
    if (fb && account.firebase_uid) {
      idToken = z.string().min(20).max(4096).parse(input.idToken);
      const who = await firebaseUser(fb, idToken).catch((error: unknown) => { strike(request); throw error; });
      need(who.uid === account.firebase_uid, "That sign-in is for a different account.", 401);
      need(Date.now() / 1000 - who.authTime <= RECENT_SECONDS, "Enter your password again to delete your account.", 401);
    } else {
      const password = z.string().min(1).max(128).parse(input.password);
      if (!(await verifyPassword(password, account.password_hash))) { strike(request); throw new AuthError("That password isn't right.", 401); }
    }
    const profileRow = await db().prepare("SELECT data FROM profiles WHERE id=?").bind(user.userId).first<{ data: string }>();
    const profile: Profile | null = profileRow ? JSON.parse(profileRow.data) : null;
    for (const row of await peopleRows(user.userId, "member")) await leave(row, user.userId, profile, "group.leave");
    for (const row of await peopleRows(user.userId, "request")) await leave(row, user.userId, profile, "request.withdraw");
    // Nothing holds them now, so their subscription ends first: once Stripe has let go of the customer, the rest goes in one batch.
    need(await endPlus(plusSettings(env)?.stripe ?? null, await getPlus(db(), user.userId)), "Couldn’t cancel your chow subscription just now, so your account is still here.", 503);
    await db().batch([
      db().prepare("DELETE FROM saved_recipes WHERE owner_id=?").bind(user.userId),
      // What was waiting to be told to them goes too (some of it quotes other people's chat), and how far they had read.
      db().prepare("DELETE FROM notices WHERE account_id=?").bind(user.userId),
      db().prepare("DELETE FROM chat_seen WHERE account_id=?").bind(user.userId),
      // And every score they gave a dinner (see app/lib/ratings.ts), plus their recent AI plan names.
      forgetRatings(db(), user.userId),
      forgetAiPlans(db(), user.userId),
      forgetPlus(db(), user.userId),
      // A report they made stays to be dealt with, without who made it or the words they added (see forgetReporter).
      forgetReporter(db(), user.userId),
      // Every device that had notifications on for them, with the sessions that held them.
      db().prepare("DELETE FROM push_subscriptions WHERE account_id=?").bind(user.userId),
      db().prepare("DELETE FROM chow_sessions WHERE account_id=?").bind(user.userId),
      db().prepare("DELETE FROM profiles WHERE id=?").bind(user.userId),
      db().prepare("DELETE FROM chow_accounts WHERE id=?").bind(user.userId),
    ]);
    // chow's own record is gone; the sign-in itself goes with it only when it was made here.
    const signIn = !idToken || !fb ? undefined : account.firebase_made === 1 && await firebaseDelete(fb, idToken) ? "deleted" : "kept";
    return json({ ok: true, ...(signIn ? { signIn } : {}) }, 200, { "Set-Cookie": sessionCookie(request, "", true) });
  } catch (error) {
    if (error instanceof AuthError || error instanceof FirebaseAuthError) return json({ error: error.message }, error.status, error.status === 429 ? { "Retry-After": "900" } : {});
    if (error instanceof z.ZodError) return json({ error: "Enter your password to delete your account." }, 422);
    const ref = reportFailure("api/auth", error, { action: "delete" });
    return json({ error: withRef("Chow couldn't delete your account. Please try again.", ref), ref }, 500);
  } finally {
    await settle(request);
  }
}

async function readInput(request: Request) {
  need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
  need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
  const text = await readBody(request, 8192, () => new AuthError("This update is too large.", 413));
  need(text !== null, "Send an update.");
  try { return z.record(z.unknown()).parse(JSON.parse(text)); }
  catch { throw new AuthError("Invalid update."); }
}

// Sign-in limits: attempts that failed, counted for fifteen minutes by the address they came from (100) and by the
// email they were for (20). Each attempt takes its unit from both as it is let in, in one statement with the check
// (see app/lib/auth-limits.ts), so attempts sent all at once are counted like attempts sent one by one: past the
// limit, they are refused before anything is checked. What it took is given back once it's settled, unless it failed
// as a guess or was metered (`strike`), so signing in right never uses any of it, and a refused attempt adds nothing.
// There is no limit for the whole site: one address, or one email, can only ever use up its own.
const WINDOW_MS = 15 * 60 * 1000;
/** How fresh a Firebase sign-in must be to delete the account with it. */
const RECENT_SECONDS = 5 * 60;
function buckets(request: Request, email: string | null): Bucket[] {
  const ip = clientAddress(request).slice(0, 100);
  return [
    { key: "ip:" + secretHash("ip", ip), max: 100 },
    ...(email ? [{ key: "email:" + secretHash("email", email), max: 20 }] : []),
  ];
}
/** What each request took at `allow`, and whether it counts (`strike`): `settle` gives back what doesn't. */
const holds = new WeakMap<Request, { held: Held[]; spent: boolean }>();
/** Lets the attempt in, taking its unit from this address and this email (when one is known for sure), or refuses with 429 once either has failed too often lately. Once a request. */
async function allow(request: Request, email: string | null) {
  if (holds.has(request)) throw new Error("allow: called twice for one request");
  const now = Date.now();
  await db().prepare("DELETE FROM chow_auth_limits WHERE until<?").bind(now).run();
  const held = await reserve(db(), buckets(request, email), now, WINDOW_MS);
  need(held, "Too many attempts. Wait 15 minutes and try again.", 429);
  holds.set(request, { held, spent: false });
}
/** Counts this request's attempt: a failed guess, or one deliberately metered. What `allow` took is then kept. */
function strike(request: Request) {
  const hold = holds.get(request);
  if (!hold) throw new Error("strike: no allow for this request");
  hold.spent = true;
}
/** Gives back what `allow` took, unless the attempt counts. A refund that fails keeps the charge (fail closed). Run as every request ends. */
async function settle(request: Request) {
  const hold = holds.get(request);
  holds.delete(request);
  if (!hold || hold.spent) return;
  try { await refund(db(), hold.held); }
  catch (error) { reportFailure("api/auth", error, { action: "refund" }); }
}
/** Throws `message` as a 401 after counting the failure, unless `ok`. */
function mustHold(ok: unknown, request: Request, message: string): void {
  if (ok) return;
  strike(request);
  throw new AuthError(message, 401);
}

function newSession(id: string, passwordHash: string, token: string, now: number) {
  return db().prepare(`
    INSERT INTO chow_sessions (id,account_id,version,expires)
    SELECT ?,id,version,? FROM chow_accounts WHERE id=? AND password_hash=?
  `).bind(secretHash("session", token), now + SESSION_SECONDS * 1000, id, passwordHash);
}

/**
 * Moves an account from before Firebase across, as it proves its password here: a Firebase user is made with that
 * same email and password (or, where Firebase already has that email, the one that password opens), and from then on
 * Firebase keeps the password and chow keeps none. Where Firebase stands on that user's sign-ins is noted as it moves
 * (see adoptAccount), so a reset or a new password after this ends the sessions from before, the first one included.
 * Returns the account's new stored hash, or null when it stays as it is for now: Firebase couldn't be asked, or has
 * that email under a different password, which a reset by email sorts out (see "firebase" below). Never fails the
 * sign-in it rides on.
 */
async function adopt(fb: FirebaseSettings, account: Account, password: string): Promise<string | null> {
  if (account.firebase_uid) return null;
  try { return await adoptNow(fb, account, password); }
  catch (error) { reportFailure("api/auth", error, { action: "adopt" }); return null; }
}
async function adoptNow(fb: FirebaseSettings, account: Account, password: string): Promise<string | null> {
  let signedIn: { uid: string; idToken: string }, made: 0 | 1;
  const fresh = await firebaseSignUp(fb, account.email, password);
  if (fresh === "exists") {
    const theirs = await firebaseSignIn(fb, account.email, password);
    if (!theirs) return null;
    signedIn = theirs; made = 0;
  } else if (fresh) { signedIn = fresh; made = 1; }
  else return null;
  // Unknown (null) when Firebase couldn't say just now: the first Firebase sign-in then measures from when the user
  // was made (see revoked in app/lib/firebase-accounts.ts).
  const since = await firebaseUser(fb, signedIn.idToken).then(u => u.validSince, () => null);
  return adoptAccount(db(), account, signedIn.uid, made, since);
}

/**
 * "firebase": the browser signed in (or up) with Firebase and sends the ID token. Checked (app/lib/firebase-auth.ts),
 * it names a Firebase user; chow finds its account for that user, joins one from before once its address is proven,
 * or makes a new one, and answers with chow's own session. A new account is good for everything at once: nothing
 * waits for its email to be confirmed. Along the way the account is kept in step with Firebase: whether Firebase has
 * seen the email confirmed (noted, and told in the answer as `verified`; nothing depends on it), the email changed,
 * and, when Firebase says older sign-ins no longer count (a password reset or change), every older chow session ended.
 */
async function firebaseSession(request: Request, fb: FirebaseSettings, input: Record<string, unknown>, now: number) {
  const idToken = z.string().min(20).max(4096).parse(input.idToken);
  // Nothing here is a guess at a secret chow keeps (Firebase checks the password, and limits that itself), so these
  // count by address alone.
  await allow(request, null);
  const who = await firebaseUser(fb, idToken).catch((error: unknown) => {
    if (error instanceof FirebaseAuthError && error.status === 401) strike(request);
    throw error;
  });
  const email = emailSchema.parse(who.email);
  const verified = who.emailVerified ? now : null;
  let account = await db().prepare("SELECT * FROM chow_accounts WHERE firebase_uid=?").bind(who.uid).first<Account>();
  let created = false;

  if (!account) {
    const same = await db().prepare("SELECT * FROM chow_accounts WHERE email=?").bind(email).first<Account>();
    if (same) {
      need(!same.firebase_uid, "That email is on a chow account with a different sign-in. Sign in with the one you used before.", 409);
      // An account from before Firebase, and someone holding a Firebase sign-in for its address. Using an account
      // of one's own never waits for a confirmed email; being handed somebody else's is another matter. It is theirs
      // once the address is proven to be (a link Firebase emailed it was opened: the reset link, which the sheet
      // offers), never on the say-so of having typed it. Meanwhile the password chow keeps for it still signs in
      // (see "login").
      need(who.emailVerified, "That email already has a chow account. Sign in with the password you used for it, or choose “Forgot your password?” and we’ll email you a link to set a new one.", 409);
      // Like a reset by email: the old password and every old session stop here.
      const joined = await db().prepare("UPDATE chow_accounts SET firebase_uid=?,firebase_made=0,firebase_since=?,password_hash=?,verified=COALESCE(verified,?),version=version+1 WHERE id=? AND firebase_uid IS NULL AND version=?")
        .bind(who.uid, who.validSince, noPassword(), now, same.id, same.version).run();
      need(joined.meta.changes === 1, "Your account changed just now. Please sign in again.", 409);
    } else {
      // The unique index on firebase_uid makes two of these at once land as one account.
      const made = await db().prepare("INSERT OR IGNORE INTO chow_accounts (id,email,password_hash,recovery_hash,version,verified,firebase_uid,firebase_made,firebase_since) VALUES (?,?,?,?,1,?,?,?,?)")
        .bind("email:" + crypto.randomUUID(), email, noPassword(), secretHash("recovery", randomSecret()), verified, who.uid, input.made === true ? 1 : 0, who.validSince).run();
      created = made.meta.changes === 1;
      // New accounts are metered by address, like sign-ups always were.
      if (created) strike(request);
    }
    account = await db().prepare("SELECT * FROM chow_accounts WHERE firebase_uid=?").bind(who.uid).first<Account>();
    need(account, "That email is already in use. Sign in instead.", 409);
  } else {
    // Firebase revoked what came before (a reset, a new password): chow's sessions follow (see keepInStep).
    account = await keepInStep(db(), account, who, email, verified);
    need(account, "Sign in again.", 401);
  }
  const token = randomSecret();
  const session = await newSession(account.id, account.password_hash, token, now).run();
  need(session.meta.changes === 1, "Your account changed just now. Please sign in again.", 409);
  return json({ ok: true, created, verified: account.verified !== null }, 200, { "Set-Cookie": sessionCookie(request, token) });
}

export async function POST(request: Request) {
  let action: string | undefined;
  try {
    const input = await readInput(request);
    action = z.enum(["signup", "login", "recover", "logout", "notify", "forgot", "reset", "password", "email", "firebase"]).parse(input.action);
    const now = Date.now();
    if (action === "logout") {
      const token = readSession(request);
      // The session goes, and notifications to this device with it (see app/api/push), whatever the device does.
      if (token) await db().batch([
        db().prepare("DELETE FROM chow_sessions WHERE id=?").bind(secretHash("session", token)),
        db().prepare("DELETE FROM push_subscriptions WHERE session_id=?").bind(secretHash("session", token)),
      ]);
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
    // With Firebase set up, it keeps the passwords and sends the mail; what follows then serves only the accounts from
    // before it, until each has moved across (see adopt).
    const fb = firebaseSettings(request);
    if (action === "firebase") {
      need(fb, "This chow signs in with an email and password of its own.", 400);
      return await firebaseSession(request, fb, input, now);
    }
    if (action === "forgot") {
      // A reset link by email, if that address has an account: the answer never says whether it does.
      const email = emailSchema.parse(input.email);
      await allow(request, email);
      // Every ask is metered, whoever it's for: it can send mail.
      strike(request);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE email=?").bind(email).first<Account>();
      if (fb) {
        // Firebase sends the link (the browser asks it to, next). An account from before has no Firebase user to send
        // one to yet, so it gets one here, with a password nobody knows: the link is then the only way in to it, and
        // opening it proves the address, which joins the two (see firebaseSession).
        if (account && !account.firebase_uid) await firebaseSignUp(fb, email, randomSecret());
        return json({ ok: true });
      }
      // chow's own link holds for an hour and for the password as it stands (see resetToken); the sender mails it (see
      // app/lib/notify.ts). It points at APP_ORIGIN and nowhere a request names, except on this machine itself.
      const origin = env.APP_ORIGIN || (isLoopback(request) ? requestOrigin(request) : "");
      if (account && origin) {
        const expires = now + RESET_MINUTES * 60 * 1000;
        const link = `${origin}${withBase("/")}?reset=${resetToken(account.id, account.password_hash, expires, env.KEY_SECRET)}`;
        await db().batch(noticeStatements([{ kind: "reset", groupId: "", to: [account.id], at: now, payload: { link } }]));
      }
      return json({ ok: true });
    }
    if (action === "reset") {
      // The link from chow's own email, with a new password: once, within the hour. Every old session goes. Limited by
      // the address asking alone: the account a token names is no proof of anything, and must not be lockable by it.
      need(!fb, "That link is from before. Ask for a new one from “Forgot your password?”.", 410);
      const parsed = parseResetToken(z.string().max(400).parse(input.token));
      await allow(request, null);
      mustHold(parsed, request, "That reset link isn’t right. Ask for a new one.");
      const password = passwordSchema.parse(input.password);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(parsed!.userId).first<Account>();
      mustHold(account && validReset(parsed!, account.password_hash, now, env.KEY_SECRET), request, "That reset link has expired or was already used. Ask for a new one.");
      const passwordHash = await hashPassword(password);
      const token = randomSecret();
      const result = await db().batch([
        db().prepare("UPDATE chow_accounts SET password_hash=?,version=version+1 WHERE id=? AND password_hash=?").bind(passwordHash, account!.id, account!.password_hash),
        newSession(account!.id, passwordHash, token, now),
      ]);
      need(result[0]!.meta.changes === 1 && result[1]!.meta.changes === 1, "That reset link was already used. Ask for a new one.", 409);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }
    if (action === "password" || action === "email") {
      // Signed in, with the password: a new password signs every other device out and this one in afresh; a new email
      // is told to the old address, so a change that wasn't theirs can be put back with the password or recovery code.
      // An account that signs in with Firebase changes both there (see app/lib/firebase-client.ts), not here.
      const user = await getChowUser(request);
      need(user, "Sign in first.", 401);
      const given = z.string().min(1).max(128).parse(action === "password" ? input.current : input.password);
      const account = await db().prepare("SELECT * FROM chow_accounts WHERE id=?").bind(user.userId).first<Account>();
      need(account, "Sign in first.", 401);
      need(!account.firebase_uid, "Reload chow and try that again.", 409);
      await allow(request, account.email);
      mustHold(await verifyPassword(given, account.password_hash), request, "That password isn't right.");
      if (action === "password") {
        const fresh = passwordSchema.parse(input.password);
        const passwordHash = await hashPassword(fresh);
        const token = randomSecret();
        const result = await db().batch([
          db().prepare("UPDATE chow_accounts SET password_hash=?,version=version+1 WHERE id=? AND password_hash=?").bind(passwordHash, account.id, account.password_hash),
          newSession(account.id, passwordHash, token, now),
        ]);
        need(result[0]!.meta.changes === 1 && result[1]!.meta.changes === 1, "Your password changed elsewhere just now. Sign in again.", 409);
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
    await allow(request, email);
    // Login must allow old passwords even if the creation policy later changes.
    const password = action === "login"
      ? z.string().min(1).max(128).parse(input.password)
      : passwordSchema.parse(input.password);
    const token = randomSecret();
    const account = await db().prepare("SELECT * FROM chow_accounts WHERE email=?").bind(email).first<Account>();
    await db().batch([
      db().prepare("DELETE FROM chow_sessions WHERE expires<=?").bind(now),
      // Devices whose session has gone get no more notifications (they'd get none anyway: see app/lib/notify-push.ts).
      db().prepare("DELETE FROM push_subscriptions WHERE session_id NOT IN (SELECT id FROM chow_sessions)"),
    ]);
    // The password chow keeps: none for an account Firebase signs in (its stored hash matches nothing, and saying so
    // here keeps the answer the same for it as for no account at all).
    const stored = account && !account.firebase_uid ? account.password_hash : null;

    if (action === "login") {
      mustHold(await verifyPassword(password, stored), request, "Email or password isn't right.");
      const result = await newSession(account!.id, account!.password_hash, token, now).run();
      need(result.meta.changes === 1, "Your password changed. Please sign in again.", 401);
      // Signed in; and from here on, by Firebase, where that is set up (a session holds by the account's version,
      // not its stored hash, so this one stays good).
      if (fb) await adopt(fb, account!, password);
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }

    if (action === "signup") {
      // New accounts are Firebase's to make where it is set up: the browser signs up there and comes back with "firebase".
      need(!fb, "Create your account from the sign-in screen: reload chow and try again.", 409);
      // Every sign-up is metered, taken or not: it makes an account, and says whether an email has one.
      strike(request);
      // Linking requires proof of the existing platform identity. Email matching is never proof.
      const link = input.linkLegacy === true;
      const legacy = link ? await getChatGPTUser() : null;
      need(!link || legacy, "Sign in to your existing Chow account first.", 401);
      need(!account, "That email is already in use. Sign in or use your recovery code.", 409);
      const id = legacy?.userId || "email:" + crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const recovery = randomSecret();
      const result = await db().batch([
        // No confirmation link can be sent from here (that is Firebase's doing), so the account counts as confirmed.
        db().prepare("INSERT OR IGNORE INTO chow_accounts (id,email,password_hash,recovery_hash,version,verified) VALUES (?,?,?,?,1,?)")
          .bind(id, email, passwordHash, secretHash("recovery", recovery), now),
        newSession(id, passwordHash, token, now),
      ]);
      need(result[0]!.meta.changes === 1 && result[1]!.meta.changes === 1,
        "This account already has email sign-in. Sign in or use your recovery code.", 409);
      return json({ ok: true, recoveryCode: recoveryText(recovery) }, 200, { "Set-Cookie": sessionCookie(request, token) });
    }

    // "recover": the code saved at sign-up, for an account chow still keeps the password of.
    const recoveryCode = z.string().max(200).parse(input.recoveryCode);
    mustHold(validRecovery(recoveryCode, account && !account.firebase_uid ? account.recovery_hash : null), request, "Email or recovery code isn't right.");
    const passwordHash = await hashPassword(password);
    const recovery = randomSecret();
    // Compare-and-swap consumes the recovery code once; versioning revokes every old session.
    const result = await db().batch([
      db().prepare("UPDATE chow_accounts SET password_hash=?,recovery_hash=?,version=version+1 WHERE id=? AND recovery_hash=? AND version=?")
        .bind(passwordHash, secretHash("recovery", recovery), account!.id, account!.recovery_hash, account!.version),
      newSession(account!.id, passwordHash, token, now),
    ]);
    need(result[0]!.meta.changes === 1 && result[1]!.meta.changes === 1,
      "That recovery code has already been used. Use the latest code.", 409);
    if (fb) await adopt(fb, { ...account!, password_hash: passwordHash }, password);
    return json({ ok: true, recoveryCode: recoveryText(recovery) }, 200, { "Set-Cookie": sessionCookie(request, token) });
  } catch (error) {
    if (error instanceof AuthError || error instanceof FirebaseAuthError) return json({ error: error.message }, error.status, error.status === 429 ? { "Retry-After": "900" } : {});
    if (error instanceof z.ZodError) return json({ error: error.issues.map(x => x.message).slice(0, 2).join(" ") }, 422);
    // Never the email or password: only what failed and where.
    const ref = reportFailure("api/auth", error, { action });
    return json({ error: withRef("Chow couldn't sign you in. Please try again.", ref), ref }, 500);
  } finally {
    await settle(request);
  }
}
