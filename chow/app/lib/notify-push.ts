import { env } from "cloudflare:workers";
import type { NoticeKind, NoticePayload } from "./notices";
import { ACCOUNT, renderChatPush, renderPush } from "./notify-text.ts";
import { reportFailure } from "./report";
import { oneAtATime } from "./one-at-a-time";
import { isLoopbackOrigin, pushDone, pushEndpointOk, sendPush, vapidSettings, vapidUsable, type PushMessage, type PushOutcome, type PushResult, type PushTarget, type Vapid } from "./web-push";

// Delivering notices (see notices.ts) to people's own devices, as Web Push: a pass of its own over the same rows the
// email sender reads (notify.ts), marking them `pushed` as it goes, so email and push never wait for each other. Every
// notice about a group goes to every device of its account that turned notifications on (app/api/push) and is still
// signed in; chat as one notification per group a run, and none for what's already been read. Nothing about the
// account itself (a reset link, a changed email) is ever pushed. With no VAPID keys set there is nobody to push to,
// and each notice is marked done as it comes, so the queue never grows.

const db = () => env.DB as D1Database;
/** This deployment's VAPID keys, or "off" or "invalid" (see vapidSettings), by their sizes alone: see pushReady. */
export const pushSettings = () => vapidSettings(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT);
/** This deployment's VAPID keys once Web Crypto has taken them as a pair (see vapidUsable), else "off" or "invalid": what's offered, used and reported. */
export async function pushReady(): Promise<Vapid | "off" | "invalid"> {
  const vapid = pushSettings();
  if (typeof vapid === "string") return vapid;
  return (await vapidUsable(vapid)) ? vapid : "invalid";
}
/** Whether the app itself runs on this machine (a test's), so a stand-in push service here may be posted to (see pushEndpointOk). */
export const pushLoopback = () => isLoopbackOrigin(env.APP_ORIGIN);

export type PushReport = { sent: number; skipped: number; failed: number; gone: number; dropped: number };
/** Notices still unpushed after this long are let go: a late buzz about last night helps nobody. */
export const PUSH_STALE_MS = 6 * 60 * 60 * 1000;
/**
 * A notice no device took while one was still there to (see pushDone) is tried again at the next run, for this long,
 * then let go: one device whose service keeps refusing mustn't hold its notices past the half hour after which
 * /api/health says the sender isn't running.
 */
const RETRY_MS = 20 * 60 * 1000;
/** At most this many pushes a run; the rest wait for the next. */
const MAX_PUSHES = 200;
/** How long a push service keeps one for a device that's away (s): half a day, and an hour for chat, which moves on. */
const TTL = 12 * 3600, CHAT_TTL = 3600;

type Row = { id: string; account_id: string; kind: NoticeKind; group_id: string; payload: string; created: number; group_name: string | null; seen: number | null };
type Device = PushTarget & { id: string; account_id: string };
/** The host a push went to, for the log: never the endpoint's path, which is the device's own address. */
const hostOf = (endpoint: string) => { try { return new URL(endpoint).host; } catch { return "?"; } };
const report = (result: PushResult, endpoint: string, more: Record<string, unknown> = {}) =>
  reportFailure("push", result.error ?? new Error(`Push service answered ${result.status}`), { status: result.status, host: hostOf(endpoint), ...more });

/** The devices of these accounts that asked for notifications, on a session still good: signed out, expired or a password changed since, and they get nothing. */
async function liveDevices(accountIds: string[], now: number): Promise<Map<string, Device[]>> {
  const out = new Map<string, Device[]>();
  for (let i = 0; i < accountIds.length; i += 80) {
    const ids = accountIds.slice(i, i + 80);
    const rows = (await db().prepare(`
      SELECT p.id, p.account_id, p.endpoint, p.p256dh, p.auth FROM push_subscriptions p
      JOIN chow_sessions s ON s.id=p.session_id AND s.account_id=p.account_id AND s.expires>?
      JOIN chow_accounts a ON a.id=p.account_id AND a.version=s.version
      WHERE p.account_id IN (${ids.map(() => "?").join(",")})`).bind(now, ...ids).all<Device>()).results;
    for (const d of rows) out.set(d.account_id, [...(out.get(d.account_id) ?? []), d]);
  }
  return out;
}

/**
 * Pushes what's waiting, up to a few hundred notices a run, and says what became of them. One run at a time here: a
 * call while one is going (the cron trigger and POST /api/notices at once) joins it, rather than reading the same
 * notices and pushing them twice.
 */
export const pushPending = oneAtATime(pushRun);
async function pushRun(now = Date.now()): Promise<PushReport> {
  const result: PushReport = { sent: 0, skipped: 0, failed: 0, gone: 0, dropped: 0 };
  const vapid = await pushReady();
  if (typeof vapid === "string") {
    result.skipped = (await db().prepare("UPDATE notices SET pushed=? WHERE pushed IS NULL").bind(now).run()).meta.changes;
    return result;
  }
  result.dropped = (await db().prepare("UPDATE notices SET pushed=? WHERE pushed IS NULL AND created<?").bind(now, now - PUSH_STALE_MS).run()).meta.changes;
  const rows = (await db().prepare(`
    SELECT n.id, n.account_id, n.kind, n.group_id, n.payload, n.created, json_extract(g.data, '$.name') AS group_name, cs.at AS seen
    FROM notices n LEFT JOIN groups g ON g.id=n.group_id LEFT JOIN chat_seen cs ON cs.group_id=n.group_id AND cs.account_id=n.account_id
    WHERE n.pushed IS NULL ORDER BY n.created LIMIT 300`).all<Row>()).results;
  if (!rows.length) return result;
  const devices = await liveDevices([...new Set(rows.map((r) => r.account_id))], now);
  const payload = (r: Row): NoticePayload => { try { return JSON.parse(r.payload) as NoticePayload; } catch { return {}; } };

  // What to send: a notification for each notice, and one for each account's new messages in each group.
  const done: string[] = [];
  const jobs: { accountId: string; message: PushMessage; ttl: number; topic: string; ids: string[]; created: number }[] = [];
  const chats = new Map<string, Row[]>();
  for (const r of rows) {
    if (ACCOUNT.has(r.kind) || !devices.has(r.account_id) || (r.kind === "chat" && r.seen !== null && r.seen >= r.created)) {
      result.skipped++;
      done.push(r.id);
    } else if (r.kind === "chat") {
      const key = `${r.account_id} ${r.group_id}`;
      chats.set(key, [...(chats.get(key) ?? []), r]);
    } else {
      const p = payload(r);
      if (r.group_name && !p.group) p.group = r.group_name;
      // The notice's own id as its tag and topic: tried again after a run where every device failed, it still shows once.
      const message = renderPush({ kind: r.kind, payload: p }, r.group_id, r.id);
      if (message) jobs.push({ accountId: r.account_id, message, ttl: TTL, topic: r.id.replace(/-/g, ""), ids: [r.id], created: r.created });
      else { result.skipped++; done.push(r.id); }
    }
  }
  for (const lines of chats.values()) {
    const first = lines[0]!;
    const said = lines.map(payload).map((p) => ({ name: String(p.name ?? "Someone"), text: String(p.text ?? "") }));
    jobs.push({ accountId: first.account_id, message: renderChatPush(first.group_name ?? "your group", said, first.group_id), ttl: CHAT_TTL, topic: first.group_id.replace(/-/g, ""), ids: lines.map((l) => l.id), created: first.created });
  }

  // Each to every one of the account's devices, those in parallel. A notice is done once a device took it, or once
  // no device is left to take it (each one gone); a device that failed is tried again at the next run, for a while
  // (see RETRY_MS), even when another went: a gone one is no delivery.
  const loopback = pushLoopback();
  const gone = new Set<string>();
  const kept = new Map<string, { sent: boolean; fails: number }>();
  let budget = MAX_PUSHES;
  for (const job of jobs) {
    const mine = (devices.get(job.accountId) ?? []).filter((d) => !gone.has(d.id));
    if (!mine.length) { result.skipped += job.ids.length; done.push(...job.ids); continue; }
    if (mine.length > budget) break;
    budget -= mine.length;
    const outcomes = await Promise.all(mine.map(async (d): Promise<PushOutcome> => {
      if (!pushEndpointOk(d.endpoint, loopback)) { gone.add(d.id); return "gone"; }
      const sent = await sendPush(d, job.message, vapid, { ttl: job.ttl, topic: job.topic, urgency: "normal", now });
      const state = kept.get(d.id) ?? { sent: false, fails: 0 };
      if (sent.outcome === "gone") gone.add(d.id);
      else if (sent.outcome === "sent") kept.set(d.id, { sent: true, fails: 0 });
      else { kept.set(d.id, { ...state, fails: state.fails + 1 }); report(sent, d.endpoint); }
      return sent.outcome;
    }));
    for (const o of outcomes) result[o]++;
    if (pushDone(outcomes) || now - job.created >= RETRY_MS) done.push(...job.ids);
  }

  await settle(gone, kept, now);
  for (let i = 0; i < done.length; i += 80) {
    const ids = done.slice(i, i + 80);
    await db().prepare(`UPDATE notices SET pushed=? WHERE id IN (${ids.map(() => "?").join(",")})`).bind(now, ...ids).run();
  }
  return result;
}

/** What the run learnt about each device: a subscription the service says is gone is forgotten, the rest note how they did. */
async function settle(gone: Set<string>, kept: Map<string, { sent: boolean; fails: number }>, now: number) {
  const statements = [
    ...[...gone].map((id) => db().prepare("DELETE FROM push_subscriptions WHERE id=?").bind(id)),
    ...[...kept].filter(([id]) => !gone.has(id)).map(([id, s]) => s.sent
      ? db().prepare("UPDATE push_subscriptions SET sent=?, failed=? WHERE id=?").bind(now, s.fails, id)
      : db().prepare("UPDATE push_subscriptions SET failed=failed+? WHERE id=?").bind(s.fails, id)),
  ];
  for (let i = 0; i < statements.length; i += 50) await db().batch(statements.slice(i, i + 50));
}

/** "Send a test" from the household sheet: one notification to one device, now. A device the service says is gone is the caller's to forget. */
export async function pushTest(target: PushTarget, vapid: Vapid, now: number): Promise<PushOutcome> {
  if (!pushEndpointOk(target.endpoint, pushLoopback())) return "gone";
  const sent = await sendPush(target, { title: "chow", body: "Notifications are on for this device. This is how they’ll look.", url: "", tag: "test" }, vapid, { ttl: 300, urgency: "high", now });
  if (sent.outcome === "failed") report(sent, target.endpoint, { test: true });
  return sent.outcome;
}
