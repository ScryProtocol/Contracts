import { z } from "zod";
import { ChowError, OPERATOR, SIZE_CAP, need, removeByOperator } from "./domain.ts";
import { byteLength, noticeInserts, updateGroup } from "./group-store.ts";
import { isCaHomeKitchen } from "./home-kitchen.ts";
import { notices, type Notice } from "./notices.ts";
import type { Diner, GroupState, Profile } from "./types";
import { FOOD_SAFETY, REPORT_KINDS, REPORT_NOTE_MAX, REPORT_REASONS, type ReportKind, type ReportReason } from "./words.ts";

/**
 * Reports, and what whoever runs chow does about them. Anyone signed in can say that a group they can see, a
 * household in a group of theirs or a message in its chat is wrong (see app/api/reports): a row in `reports` (see
 * db/schema.ts) with a reason, a few words of their own if they like, and what was reported as it stood then. Nobody
 * in the group is told, and nothing about it changes.
 *
 * The operator reads them and acts through a door of their own (POST /api/moderation, driven by scripts/moderate.mjs):
 * delete a message, take a group off the map, remove a household from a group, or dismiss a report. The door opens to
 * one key, which the Worker makes the first time anyone knocks and keeps in the database (`operator_key`), where the
 * script reads it off the file itself: whoever can read that file runs this deployment, so nothing has to be set for
 * any of this to work. Acting on what a report is about closes every open report about it.
 *
 * Plain module (no Cloudflare imports) so the rules and the statements run under node:test.
 */

/* ---------- reporting ---------- */

const REASONS = REPORT_REASONS.map(r => r.id) as [ReportReason, ...ReportReason[]];
const PICK = "Say what’s wrong first.";
const NOT_A_KITCHEN = "That reason is for home kitchens in California. Choose another.";
/**
 * A report as the form sends it. Strict: nothing else is kept. `targetId`: the household's account, or the message's
 * id; none for a group. `invite`: the code in the link an unlisted group's page was opened with, which is what lets
 * someone outside it see it at all.
 */
export const reportInput = z.object({
  kind: z.enum(REPORT_KINDS),
  groupId: z.string().uuid(),
  targetId: z.string().min(1).max(100).optional(),
  invite: z.string().max(100).optional(),
  reason: z.enum(REASONS, { errorMap: () => ({ message: PICK }) }),
  note: z.string().trim().max(REPORT_NOTE_MAX, `Keep what you add to ${REPORT_NOTE_MAX} characters.`).optional(),
}).strict();
export type ReportInput = z.infer<typeof reportInput>;

/**
 * What a report keeps of what it is about, as it stood when it was made: the group's name; for a household, its name;
 * for a message, who said it (`name`, and `by`, their account), what they said and when. Enough for the report to
 * read once the message has gone or a name has changed, and no more: never an address, and never a food note. A food
 * safety report (see FOOD_SAFETY in ./words.ts) also keeps the home kitchen's `permit` number and the `agency` that
 * issued it, as posted then: what chow has to give that agency once three unrelated ones are made in a calendar
 * year (Health & Safety Code §114367.6(a)(7)), there for whoever reads the reports to pass on.
 */
export type ReportSnapshot = { group: string; name?: string; by?: string; text?: string; at?: number; permit?: string; agency?: string };

/**
 * Files `reporter`'s report, or throws why it can't be: a group they can see (listed, or theirs, or opened by its
 * invite), a household in a group they're in, or a message in its chat, and never their own. Somebody outside a group
 * learns nothing of it here: one that isn't there and one that isn't theirs to see answer alike. Reporting the same
 * thing again while the first report is still open changes that one's reason and words, and adds nothing. "Food safety
 * or hygiene" is a reason only where the law asks for it: a paid group cooking in California (see isCaHomeKitchen).
 */
export async function fileReport(db: D1Database, reporter: string, input: ReportInput, at = Date.now()): Promise<void> {
  const row = await db.prepare("SELECT data FROM groups WHERE id=?").bind(input.groupId).first<{ data: string }>();
  const g = row ? JSON.parse(row.data) as GroupState : null;
  const member = !!g?.members.some(m => m.userId === reporter);
  let targetId = "", about: ReportSnapshot;
  if (input.kind === "group") {
    const seen = !!g && !g.closed && (g.listed || member || g.requests.some(r => r.userId === reporter) || (!!input.invite && input.invite === g.inviteCode));
    need(g && seen, "Group not found.", 404);
    need(input.targetId === undefined, "A group is reported as a whole.");
    about = { group: g.name };
  } else {
    need(g && member, "Join this group first.", 403);
    need(!g.closed, "This group has closed.", 410);
    need(input.targetId, input.kind === "member" ? "Choose the household to report." : "Choose the message to report.");
    targetId = input.targetId;
    if (input.kind === "member") {
      const m = g.members.find(x => x.userId === targetId);
      need(m, "That household isn’t in this group any more.", 404);
      need(m.userId !== reporter, "That’s your own household.");
      // By the name it goes by now, as the reporter saw it: the group's own copy can be an older one.
      const saved = await db.prepare("SELECT data FROM profiles WHERE id=?").bind(m.userId).first<{ data: string }>();
      about = { group: g.name, name: saved ? (JSON.parse(saved.data) as Profile).name : m.name };
    } else {
      const said = await db.prepare("SELECT account_id, name, text, at FROM messages WHERE id=? AND group_id=?").bind(targetId, g.id)
        .first<{ account_id: string; name: string; text: string; at: number }>();
      need(said, "That message has gone.", 404);
      need(said.account_id !== reporter, "That’s your own message.");
      about = { group: g.name, name: said.name, by: said.account_id, text: said.text, at: said.at };
    }
  }
  if (input.reason === FOOD_SAFETY) {
    need(isCaHomeKitchen(g), NOT_A_KITCHEN);
    const { permit, agency } = g.homeKitchen ?? {};
    about = { ...about, ...(permit ? { permit } : {}), ...(agency ? { agency } : {}) };
  }
  await db.prepare(`INSERT INTO reports (id,kind,group_id,target_id,reporter_id,reason,note,snapshot,at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
    ON CONFLICT (reporter_id,kind,group_id,target_id) WHERE resolved IS NULL DO UPDATE SET reason=excluded.reason, note=excluded.note`)
    .bind(crypto.randomUUID(), input.kind, input.groupId, targetId, reporter, input.reason, input.note ?? "", JSON.stringify(about), at).run();
}

/** A report as whoever made it gets it back: what they said, about which group, and where it stands. Never what it quoted of anyone else. */
export type OwnReport = { kind: ReportKind; groupId: string; group: string; reason: string; note: string; at: number; resolved: number | null; outcome: string | null };
/** Every report `userId` has made that chow still holds, oldest first, for their own copy of their data (see GET /api/auth?export=1). */
export async function ownReports(db: D1Database, userId: string): Promise<OwnReport[]> {
  const { results } = await db.prepare("SELECT kind, group_id, reason, note, snapshot, at, resolved, outcome FROM reports WHERE reporter_id=? ORDER BY at, id").bind(userId).all<Row>();
  return results.map(r => ({ kind: r.kind, groupId: r.group_id, group: snapshotOf(r).group, reason: r.reason, note: r.note, at: r.at, resolved: r.resolved, outcome: r.outcome }));
}
/**
 * The statement that takes `userId` off every report they made, for the batch that deletes their account (see DELETE
 * /api/auth): who made it and the words they added go, and what was reported stays to be dealt with, as nobody's. A
 * report must not vanish because whoever was driven to make it has left.
 */
export function forgetReporter(db: D1Database, userId: string): D1PreparedStatement {
  return db.prepare("UPDATE reports SET reporter_id=NULL, note='' WHERE reporter_id=?").bind(userId);
}

/* ---------- the operator's door ---------- */

const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
/**
 * The operator's key (see operator_key in db/schema.ts): 32 random bytes as hex, made the first time it is asked for
 * and the same from then on. Two askers at once both get the one that landed.
 */
export async function operatorKey(db: D1Database): Promise<string> {
  await db.prepare("INSERT OR IGNORE INTO operator_key (id,key,made) VALUES (1,?,?)").bind(hex(crypto.getRandomValues(new Uint8Array(32))), Date.now()).run();
  return (await db.prepare("SELECT key FROM operator_key WHERE id=1").first<{ key: string }>())!.key;
}
/** Whether `given` is the operator's key, compared by digest so the time it takes says nothing of how close a guess was. Asking makes the key if there is none yet. */
export async function isOperator(db: D1Database, given: string): Promise<boolean> {
  const key = await operatorKey(db);
  if (!given) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`operator:${text}`)));
  const [a, b] = await Promise.all([digest(given), digest(key)]);
  let differ = 0;
  for (let i = 0; i < a.length; i++) differ |= a[i]! ^ b[i]!;
  return differ === 0;
}

/* ---------- what the operator sees ---------- */

type Row = { id: string; kind: ReportKind; group_id: string; target_id: string; reporter_id: string | null; reason: string; note: string; snapshot: string; at: number; resolved: number | null; outcome: string | null };
/** A report as the operator lists it. `reporter`: the account that made it, null once that account has gone. */
export type Report = { id: string; kind: ReportKind; groupId: string; targetId: string; reporter: string | null; reason: string; note: string; at: number; resolved: number | null; outcome: string | null; about: ReportSnapshot };
function snapshotOf(r: Pick<Row, "snapshot">): ReportSnapshot {
  try { return JSON.parse(r.snapshot) as ReportSnapshot; } catch { return { group: "" }; }
}
const shown = (r: Row): Report => ({ id: r.id, kind: r.kind, groupId: r.group_id, targetId: r.target_id, reporter: r.reporter_id, reason: r.reason, note: r.note, at: r.at, resolved: r.resolved, outcome: r.outcome, about: snapshotOf(r) });

/** How many reports one listing gives: the oldest first, so nothing waits behind newer ones. */
export const REPORTS_LISTED = 200;
/** How long a report is kept once it's dealt with: long enough to see a pattern, never for good. */
export const REPORTS_KEPT_DAYS = 90;

/** The reports still open, oldest first; with `all`, the ones dealt with in the last REPORTS_KEPT_DAYS too. */
export async function listReports(db: D1Database, all = false): Promise<Report[]> {
  const { results } = await db.prepare(`SELECT * FROM reports ${all ? "" : "WHERE resolved IS NULL "}ORDER BY at, id LIMIT ?`).bind(REPORTS_LISTED).all<Row>();
  return results.map(shown);
}

/** The one report `ref` names: its id, or enough of the start of it to be the only one. */
async function reportRow(db: D1Database, ref: string): Promise<Row> {
  need(/^[0-9a-f-]{4,36}$/i.test(ref), "Name a report by its id, or the first few characters of it.", 400);
  const { results } = await db.prepare("SELECT * FROM reports WHERE id LIKE ?1 || '%' ORDER BY id LIMIT 2").bind(ref.toLowerCase()).all<Row>();
  need(results.length, "No report with that id.", 404);
  need(results.length === 1, "More than one report starts like that. Give more of its id.", 409);
  return results[0]!;
}

/**
 * A report with what it is about as that stands now, for the operator to decide by: the group (still listed, held off
 * the map, closed), the household reported or whose message it was (its name, who is in it and their notes, how to
 * reach its account, whether it is still in the group), whether the message is still there, who reported it, and how
 * many other open reports are about the same thing.
 */
export type ReportDetail = Report & {
  now: {
    group: { name: string; description: string; area: string; listed: boolean; held: boolean; closed: boolean; households: number; owner: string } | null;
    household: { id: string; email: string | null; name: string | null; diners: Pick<Diner, "name" | "diet">[]; payNote?: string; inGroup: boolean; owner: boolean } | null;
    message: boolean | null;
    reporterEmail: string | null;
    others: number;
  };
};
export async function showReport(db: D1Database, ref: string): Promise<ReportDetail> {
  const row = await reportRow(db, ref), report = shown(row);
  const stored = await db.prepare("SELECT data FROM groups WHERE id=?").bind(row.group_id).first<{ data: string }>();
  const g = stored ? JSON.parse(stored.data) as GroupState : null;
  const email = async (id: string | null | undefined) => (id ? (await db.prepare("SELECT email FROM chow_accounts WHERE id=?").bind(id).first<{ email: string }>())?.email ?? null : null);
  // Whose household this is about: the one reported, or the one whose message it was.
  const who = row.kind === "member" ? row.target_id : row.kind === "message" ? report.about.by : undefined;
  const saved = who ? await db.prepare("SELECT data FROM profiles WHERE id=?").bind(who).first<{ data: string }>() : null;
  const profile = saved ? JSON.parse(saved.data) as Profile : null;
  const message = row.kind === "message" ? !!(await db.prepare("SELECT 1 AS x FROM messages WHERE id=?").bind(row.target_id).first()) : null;
  const others = (await db.prepare("SELECT COUNT(*) AS n FROM reports WHERE kind=?1 AND group_id=?2 AND target_id=?3 AND resolved IS NULL AND id<>?4")
    .bind(row.kind, row.group_id, row.target_id, row.id).first<{ n: number }>())?.n ?? 0;
  return {
    ...report,
    now: {
      group: g ? { name: g.name, description: g.description, area: g.area, listed: !!g.listed, held: !!g.mapHold, closed: !!g.closed, households: g.members.length, owner: g.ownerId } : null,
      household: who ? {
        id: who, email: await email(who), name: profile?.name ?? null, diners: (profile?.diners ?? []).map(d => ({ name: d.name, diet: d.diet })),
        ...(profile?.payNote ? { payNote: profile.payNote } : {}), inGroup: !!g?.members.some(m => m.userId === who), owner: g?.ownerId === who,
      } : null,
      message, reporterEmail: await email(row.reporter_id), others,
    },
  };
}

/* ---------- what the operator does ---------- */

/** Closes every open report about one thing, saying what was done: `targetId` alone names a message, as message ids are their own. */
const resolving = (db: D1Database, kind: ReportKind, groupId: string | null, targetId: string, outcome: string, at: number) =>
  db.prepare("UPDATE reports SET resolved=?1, outcome=?2 WHERE kind=?3 AND (?4 IS NULL OR group_id=?4) AND target_id=?5 AND resolved IS NULL").bind(at, outcome, kind, groupId, targetId);
/** Lets go of reports dealt with more than REPORTS_KEPT_DAYS ago, as others are dealt with, so they never pile up. */
const pruning = (db: D1Database, at: number) => db.prepare("DELETE FROM reports WHERE resolved IS NOT NULL AND resolved<?").bind(at - REPORTS_KEPT_DAYS * 24 * 60 * 60 * 1000);

/** Closes report `ref` with nothing done: looked at, and nothing to act on. */
export async function dismissReport(db: D1Database, ref: string, at = Date.now()): Promise<Report> {
  const row = await reportRow(db, ref);
  need(row.resolved === null, "That report is closed already.", 409);
  await db.batch([db.prepare("UPDATE reports SET resolved=?1, outcome='dismissed' WHERE id=?2 AND resolved IS NULL").bind(at, row.id), pruning(db, at)]);
  return { ...shown(row), resolved: at, outcome: "dismissed" };
}

/**
 * Deletes message `messageId` from its group's chat, for everyone. What was waiting to tell the rest of the group of
 * it goes too, so no email or notification quotes it afterwards, and every open report about it is closed. One that
 * has gone already (deleted before, or past the 2,000 a group keeps) just has its reports closed. `resolved`: how many.
 */
export async function removeMessage(db: D1Database, messageId: string, at = Date.now()): Promise<{ deleted: boolean; groupId: string | null; resolved: number }> {
  const m = await db.prepare("SELECT id, group_id, name, text, at FROM messages WHERE id=?").bind(messageId).first<{ id: string; group_id: string; name: string; text: string; at: number }>();
  const done = await db.batch([
    ...(m ? [
      db.prepare("DELETE FROM messages WHERE id=?").bind(m.id),
      db.prepare("DELETE FROM notices WHERE kind='chat' AND group_id=?1 AND created=?2 AND json_extract(payload, '$.name')=?3 AND json_extract(payload, '$.text')=?4").bind(m.group_id, m.at, m.name, m.text),
    ] : []),
    resolving(db, "message", null, messageId, m ? "message deleted" : "message already gone", at),
    pruning(db, at),
  ]);
  const resolved = done[done.length - 2]!.meta.changes;
  need(m || resolved, "No message with that id.", 404);
  return { deleted: !!m, groupId: m?.group_id ?? null, resolved };
}

/**
 * Saves what `change` makes of group `groupId`, under the same compare-and-swap as every other change to a group (see
 * updateGroup), reading it again when someone else's change landed first. `tell`: notices that land only with it.
 */
async function changeStored(db: D1Database, groupId: string, change: (g: GroupState) => { next: GroupState; tell?: Notice[] }): Promise<{ before: GroupState; after: GroupState }> {
  for (let retry = 0; retry < 8; retry++) {
    const row = await db.prepare("SELECT data, version FROM groups WHERE id=?").bind(groupId).first<{ data: string; version: number }>();
    need(row, "No group with that id.", 404);
    const before = JSON.parse(row.data) as GroupState;
    const { next, tell = [] } = change(before);
    const data = JSON.stringify(next);
    need(byteLength(data) <= SIZE_CAP, "This group’s record is full, so nothing more can be saved to it.", 409);
    const [wrote] = await db.batch([updateGroup(db, next, row.version, data), ...noticeInserts(db, tell, true)]);
    if (wrote!.results.length) return { before, after: next };
  }
  throw new ChowError("The group kept changing as this was saved. Try again.", 409);
}

/**
 * Takes group `groupId` off the map and holds it off (see GroupState.mapHold): it leaves the Find screen and its
 * public page at once, no host can list it again, and everything else about it carries on, by invite link. Every open
 * report about the group is closed. Done twice, it is still held from the first time.
 */
export async function unlistGroup(db: D1Database, groupId: string, at = Date.now()): Promise<{ name: string; resolved: number }> {
  const { after } = await changeStored(db, groupId, g => {
    need(!g.closed, "This group has closed, so it is off the map already.", 410);
    return { next: { ...g, listed: false, mapHold: g.mapHold ?? { at } } };
  });
  const [closed] = await db.batch([resolving(db, "group", groupId, "", "taken off the map", at), pruning(db, at)]);
  return { name: after.name, resolved: closed!.meta.changes };
}
/** Lifts the hold on group `groupId` (see unlistGroup): it stays off the map until one of its hosts lists it again, which they now can. */
export async function relistGroup(db: D1Database, groupId: string): Promise<{ name: string; held: boolean }> {
  const { before, after } = await changeStored(db, groupId, g => {
    const next = { ...g };
    delete next.mapHold;
    return { next };
  });
  return { name: after.name, held: !!before.mapHold };
}

/**
 * Removes `userId`'s household from group `groupId`, as a host removes one anyway and whoever in the group they owe
 * or are owed by (see removeByOperator in ./domain.ts): what they still cooked waits for a replacement cook, and what
 * was owed with them on it is written off, by chow. They are told so by chow, and every open report about them in
 * that group is closed. Never the group's owner.
 */
export async function removeHousehold(db: D1Database, groupId: string, userId: string, at = Date.now()): Promise<{ name: string; group: string; resolved: number }> {
  const { before } = await changeStored(db, groupId, g => {
    const next = removeByOperator(g, userId, at);
    // Whoever went hears it was chow's doing, not a host's (see noticeWords in ./notify-text.ts).
    const tell = notices(g, next, OPERATOR, at).map(n => (n.kind === "removed" ? { ...n, payload: { ...n.payload, by: "chow" } } : n));
    return { next, tell };
  });
  const [closed] = await db.batch([resolving(db, "member", groupId, userId, "household removed", at), pruning(db, at)]);
  return { name: before.members.find(m => m.userId === userId)?.name ?? "", group: before.name, resolved: closed!.meta.changes };
}

const id = z.string().min(1).max(200);
/** What the operator's door takes (see POST /api/moderation): one thing to look at or do, named, with what it needs and nothing else. */
const operatorInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), all: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("show"), report: id }).strict(),
  z.object({ action: z.literal("dismiss"), report: id }).strict(),
  z.object({ action: z.literal("message.delete"), messageId: id }).strict(),
  z.object({ action: z.literal("group.unlist"), groupId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("group.relist"), groupId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("household.remove"), groupId: z.string().uuid(), userId: id }).strict(),
]);
export type OperatorInput = z.infer<typeof operatorInput>;
/** Does the one thing `input` asks of the operator's door, and answers with what the operator is then told. The caller has checked the key. */
export async function operate(db: D1Database, input: unknown, at = Date.now()): Promise<{ action: OperatorInput["action"]; answer: Record<string, unknown> }> {
  const v = operatorInput.parse(input);
  switch (v.action) {
    case "list": return { action: v.action, answer: { reports: await listReports(db, v.all === true) } };
    case "show": return { action: v.action, answer: { report: await showReport(db, v.report) } };
    case "dismiss": return { action: v.action, answer: { ok: true, report: await dismissReport(db, v.report, at) } };
    case "message.delete": return { action: v.action, answer: { ok: true, ...await removeMessage(db, v.messageId, at) } };
    case "group.unlist": return { action: v.action, answer: { ok: true, ...await unlistGroup(db, v.groupId, at) } };
    case "group.relist": return { action: v.action, answer: { ok: true, ...await relistGroup(db, v.groupId) } };
    case "household.remove": return { action: v.action, answer: { ok: true, ...await removeHousehold(db, v.groupId, v.userId, at) } };
  }
}
