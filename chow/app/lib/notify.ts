import { env } from "cloudflare:workers";
import { secretHash } from "./auth-crypto";
import { withBase } from "./base-path";
import type { Notice, NoticeKind, NoticePayload } from "./notices";
import { ACCOUNT, NEEDED, renderChatDigest, renderNotice, type Mail } from "./notify-text.ts";
import { reportFailure } from "./report";
import type { NotifyLevel } from "./types";

// Delivering notices (see notices.ts) as email: saved with the change that caused them, sent later by the cron trigger
// or POST /api/notices, one email per notice and one digest per group for chat, as each account asked. With no email
// provider set (RESEND_API_KEY and NOTIFY_FROM), each is logged as one line and marked sent, so the queue never grows.

const db = () => env.DB as D1Database;
export const notifyLevel = (v: unknown): NotifyLevel => (v === "some" || v === "none" ? v : "all");
/** How long chat waits before it's sent, so a conversation arrives as one email, not twenty. */
export const CHAT_WAIT_MS = 15 * 60 * 1000;
/** Notices still unsent after this long are let go, with a line in the log, rather than tried for ever. */
const GIVE_UP_MS = 24 * 60 * 60 * 1000;

/** The key in an account's manage-email link (see GET /api/notices): from its password hash, so a new password makes a new one and the old stops working. */
export const notifyKey = (userId: string, passwordHash: string) => secretHash("notify", `${userId}:${passwordHash}`);
export const manageUrl = (origin: string, userId: string, passwordHash: string) => `${origin}${withBase("/api/notices")}?prefs=1&u=${encodeURIComponent(userId)}&k=${notifyKey(userId, passwordHash)}`;
const groupLink = (origin: string, groupId: string) => `${origin}${withBase("/")}${groupId ? `?g=${encodeURIComponent(groupId)}` : ""}`;

/**
 * Statements saving `items`, one row per recipient. `gated`: in the same batch as a group's compare-and-swap write, the
 * rows land only if that write did: each insert asks `changes()=1`, true after the write of one row and after each
 * insert of one row, false from the first thing that changed nothing on.
 */
export function noticeStatements(items: Notice[], gated = false): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  for (const n of items) for (const to of n.to) {
    const sql = gated
      ? "INSERT INTO notices (id,account_id,kind,group_id,payload,created) SELECT ?,?,?,?,?,? WHERE changes()=1"
      : "INSERT INTO notices (id,account_id,kind,group_id,payload,created) VALUES (?,?,?,?,?,?)";
    out.push(db().prepare(sql).bind(crypto.randomUUID(), to, n.kind, n.groupId, JSON.stringify(n.payload), n.at));
  }
  return out;
}

type Row = { id: string; account_id: string; kind: NoticeKind; group_id: string; payload: string; created: number; email: string; notify: string; password_hash: string; group_name: string | null };
export type SendReport = { provider: "resend" | "log"; sent: number; logged: number; skipped: number; failed: number; waiting: number; dropped: number };

/** One email on its way: by Resend when it's set up, else one line in the log. Never the message, only who and what about. */
async function deliver(provider: SendReport["provider"], to: string, mail: Mail): Promise<"sent" | "logged" | "failed"> {
  const who = to.replace(/^(.).*(@.*)$/, "$1…$2");
  if (provider === "log") {
    console.log(JSON.stringify({ level: "info", where: "notify", unsent: true, to: who, subject: mail.subject }));
    return "logged";
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.NOTIFY_FROM, to: [to], subject: mail.subject, text: mail.text }), signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return "sent";
    reportFailure("notify", new Error(`Resend answered ${res.status}`), { to: who, subject: mail.subject });
    return "failed";
  } catch (e) {
    reportFailure("notify", e, { to: who, subject: mail.subject });
    return "failed";
  }
}

/** Sends what's waiting, up to a few hundred notices a run, and says what became of each. `origin`: the app's address for links. */
export async function sendPending(origin: string, now = Date.now()): Promise<SendReport> {
  const provider: SendReport["provider"] = env.RESEND_API_KEY && env.NOTIFY_FROM ? "resend" : "log";
  const report: SendReport = { provider, sent: 0, logged: 0, skipped: 0, failed: 0, waiting: 0, dropped: 0 };
  const rows = (await db().prepare(`
    SELECT n.id, n.account_id, n.kind, n.group_id, n.payload, n.created, a.email, a.notify, a.password_hash, json_extract(g.data, '$.name') AS group_name
    FROM notices n JOIN chow_accounts a ON a.id=n.account_id LEFT JOIN groups g ON g.id=n.group_id
    WHERE n.sent IS NULL ORDER BY n.created LIMIT 300`).all<Row>()).results;
  const done: string[] = [];
  const outcome = (r: "sent" | "logged" | "failed", ids: string[]) => {
    if (r === "failed") { report.failed += ids.length; return; }
    report[r] += ids.length;
    done.push(...ids);
  };
  const payload = (r: Row): NoticePayload => { try { return JSON.parse(r.payload) as NoticePayload; } catch { return {}; } };
  const byAccount = new Map<string, Row[]>();
  for (const r of rows) byAccount.set(r.account_id, [...(byAccount.get(r.account_id) ?? []), r]);
  for (const [accountId, mine] of byAccount) {
    const level = notifyLevel(mine[0]!.notify), email = mine[0]!.email, manage = manageUrl(origin, accountId, mine[0]!.password_hash);
    for (const r of mine.filter((x) => x.kind !== "chat")) {
      const wanted = ACCOUNT.has(r.kind) || level === "all" || (level === "some" && NEEDED.has(r.kind));
      if (!wanted) { report.skipped++; done.push(r.id); continue; }
      const p = payload(r);
      if (r.group_name && !p.group) p.group = r.group_name;
      // About the account itself, an address of its own: the old one, told its email changed.
      const to = ACCOUNT.has(r.kind) && typeof p.email === "string" && p.email ? p.email : email;
      outcome(await deliver(provider, to, renderNotice({ kind: r.kind, payload: p }, groupLink(origin, r.group_id), manage)), [r.id]);
    }
    // Chat, one digest per group, once its oldest message has waited its turn.
    const chats = new Map<string, Row[]>();
    for (const r of mine.filter((x) => x.kind === "chat")) chats.set(r.group_id, [...(chats.get(r.group_id) ?? []), r]);
    for (const [groupId, lines] of chats) {
      if (level !== "all") { report.skipped += lines.length; done.push(...lines.map((l) => l.id)); continue; }
      if (now - lines[0]!.created < CHAT_WAIT_MS) { report.waiting += lines.length; continue; }
      const said = lines.map(payload).map((p) => ({ name: String(p.name ?? "Someone"), text: String(p.text ?? "") }));
      outcome(await deliver(provider, email, renderChatDigest(lines[0]!.group_name ?? "your group", said, groupLink(origin, groupId), manage)), lines.map((l) => l.id));
    }
  }
  for (let i = 0; i < done.length; i += 80) {
    const ids = done.slice(i, i + 80);
    await db().prepare(`UPDATE notices SET sent=? WHERE id IN (${ids.map(() => "?").join(",")})`).bind(now, ...ids).run();
  }
  const old = await db().prepare("UPDATE notices SET sent=? WHERE sent IS NULL AND created<?").bind(now, now - GIVE_UP_MS).run();
  report.dropped = old.meta.changes;
  if (report.dropped) console.log(JSON.stringify({ level: "warn", where: "notify", dropped: report.dropped, reason: "unsent for a day" }));
  return report;
}
