import { env } from "cloudflare:workers";
import { z } from "zod";
import { readSession, secretHash } from "../../lib/auth-crypto";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, need } from "../../lib/domain";
import { pushLoopback, pushReady, pushTest } from "../../lib/notify-push";
import { requestOrigin } from "../../lib/origin";
import { takeTurn } from "../../lib/rate-limit";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { b64url, pushEndpointOk, unb64url, type PushTarget } from "../../lib/web-push";

// Notifications on this device (Web Push, see app/lib/notify-push.ts): one route with an `action`, for the signed-in
// account's own devices only.
//   - "subscribe": the browser's subscription, kept for the session that sent it (so signing out ends it), one row per
//     endpoint: a shared browser goes to whoever is signed in on it now. An account keeps its newest few devices.
//   - "unsubscribe": that endpoint's row goes, if it is theirs.
//   - "test": one notification to that device, now.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
/** How many devices an account keeps notifications on: the ones most recently confirmed. */
const DEVICES = 10;
/** Turning them on and off: 20 s of a rolling 10 minutes each (see takeTurn), so 30 at once. A test: 30 s of 5 minutes. */
const TURN = { spacing: 20_000, window: 600_000 }, TEST = { spacing: 30_000, window: 300_000 };
const NOT_OURS = "That browser’s notifications aren’t ones chow can send to.";

/** A browser's key, base64url (padded or not) of exactly `bytes` bytes, and for the public key an uncompressed point: kept unpadded. */
const browserKey = (bytes: number, point = false) => z.string().max(100).transform((value, ctx) => {
  try {
    const raw = unb64url(value);
    if (raw.length === bytes && (!point || raw[0] === 4)) return b64url(raw);
  } catch { /* not base64url */ }
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: "That browser’s notification keys aren’t right. Turn notifications off and on again." });
  return z.NEVER;
});
const endpoint = z.string({ required_error: NOT_OURS }).max(1000, NOT_OURS).url(NOT_OURS);
const subscribeInput = z.object({ subscription: z.object({ endpoint, keys: z.object({ p256dh: browserKey(65, true), auth: browserKey(16) }) }) });
const endpointInput = z.object({ endpoint });
/** A subscription's row id: one per browser subscription, whoever it belongs to now. */
const rowId = (address: string) => secretHash("push", address);

export async function POST(request: Request) {
  let action: string | undefined;
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 4000, () => new ChowError("This update is too large.", 413));
    need(raw !== null, "Send an update.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid update.", 400);
    const asked = z.enum(["subscribe", "unsubscribe", "test"]).safeParse(input.action);
    need(asked.success, "Choose subscribe, unsubscribe or test.", 422);
    action = asked.data;
    const vapid = await pushReady();
    need(typeof vapid !== "string", "Notifications aren’t set up here.", 503);
    const now = Date.now();
    const wait = (seconds: number) => json({ error: "Give it a moment, then try again." }, 429, { "Retry-After": String(seconds) });

    if (action === "test") {
      const { endpoint: address } = endpointInput.parse(input);
      if (!await takeTurn(`push-test:${user.userId}`, now, TEST.spacing, TEST.window)) return wait(TEST.spacing / 1000);
      const id = rowId(address);
      const device = await db().prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE id=? AND account_id=?").bind(id, user.userId).first<PushTarget>();
      need(device, "Turn notifications on first.", 404);
      const outcome = await pushTest(device, vapid, now);
      if (outcome === "sent") {
        await db().prepare("UPDATE push_subscriptions SET sent=?, failed=0 WHERE id=?").bind(now, id).run();
        return json({ ok: true });
      }
      if (outcome === "gone") {
        await db().prepare("DELETE FROM push_subscriptions WHERE id=?").bind(id).run();
        return json({ error: "This device’s notifications had lapsed. Turn them on again.", gone: true }, 410);
      }
      await db().prepare("UPDATE push_subscriptions SET failed=failed+1 WHERE id=?").bind(id).run();
      return json({ error: "That didn’t get through. Please try again." }, 502);
    }

    if (!await takeTurn(`push:${user.userId}`, now, TURN.spacing, TURN.window)) return wait(TURN.spacing / 1000);
    if (action === "unsubscribe") {
      const { endpoint: address } = endpointInput.parse(input);
      await db().prepare("DELETE FROM push_subscriptions WHERE id=? AND account_id=?").bind(rowId(address), user.userId).run();
      return json({ ok: true });
    }
    const { subscription } = subscribeInput.parse(input);
    need(pushEndpointOk(subscription.endpoint, pushLoopback()), NOT_OURS, 422);
    // The session as getChowUser found it: the row holds while that session does.
    const session = secretHash("session", readSession(request) ?? "");
    await db().batch([
      db().prepare(`INSERT INTO push_subscriptions (id,account_id,session_id,endpoint,p256dh,auth,created,seen,failed) VALUES (?,?,?,?,?,?,?,?,0)
        ON CONFLICT(id) DO UPDATE SET account_id=excluded.account_id, session_id=excluded.session_id, p256dh=excluded.p256dh, auth=excluded.auth, seen=excluded.seen, failed=0`)
        .bind(rowId(subscription.endpoint), user.userId, session, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, now, now),
      db().prepare("DELETE FROM push_subscriptions WHERE account_id=? AND id NOT IN (SELECT id FROM push_subscriptions WHERE account_id=? ORDER BY seen DESC, created DESC LIMIT ?)")
        .bind(user.userId, user.userId, DEVICES),
    ]);
    return json({ ok: true });
  } catch (e) { return failure(e, action); }
}

function failure(e: unknown, action?: string) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  // Our own words where a check has them; anything else malformed is a subscription chow can't use.
  if (e instanceof z.ZodError) return json({ error: e.issues.find((i) => i.code === "custom")?.message ?? NOT_OURS }, 422);
  const ref = reportFailure("api/push", e, { action });
  return json({ error: withRef("Chow couldn’t change notifications just now. Please try again.", ref), ref }, 500);
}
