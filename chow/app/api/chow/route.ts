import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { withBase } from "../../lib/base-path";
import { readSession, secretHash } from "../../lib/auth-crypto";
import { calendarKey, getChowUser } from "../../lib/chow-auth";
import { firebaseSettings } from "../../lib/firebase-auth";
import { trustsPlatformHeaders } from "../../lib/platform-headers";
import { changeGroup, createGroup, ChowError, keepMascot, need, privateGroup, profileSchema, publicGroup, sizeProblem, today, uid } from "../../lib/domain";
import { byteLength, findGroups, insertGroup, keepUp, OWNED_GROUPS, updateGroup, updateProfile } from "../../lib/group-store";
import { notices } from "../../lib/notices";
import { noticeStatements } from "../../lib/notify";
import { pushReady } from "../../lib/notify-push";
import { sendChat, sendReminder } from "../../lib/group-messages";
import { groupRatings } from "../../lib/ratings";
import { getPlus, hasTier, plusSettings, plusView, withoutTier } from "../../lib/plus";
import { OWNER_SPOT, PLUS_SPOT, markPlus, pricesSpots, runsPaid, spotTaker } from "../../lib/plus-spots";
import { mascotId } from "../../lib/mascots";
import type { GroupListing, GroupState, Profile, Bootstrap, Message } from "../../lib/types";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { z } from "zod";

type Row = { id: string; data: string; version: number };
const db = () => env.DB as D1Database;
// Private to the signed-in person, and stored only to be asked about again: an idle poll answers 304 (see conditional).
const headers = { "Cache-Control": "private, no-cache", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
async function profileRow(id: string) { return db().prepare("SELECT * FROM profiles WHERE id = ?").bind(id).first<Row>(); }
function hydrate(g: GroupState, profiles: Map<string, Profile>) {
  g.members = g.members.map(m => {
    const p = profiles.get(m.userId);
    // Membership identities and headcounts remain invariant for existing bookings.
    return p ? { ...m, name: p.name, color: p.color, mascot: mascotId(p.mascot), payNote: p.payNote, diners: m.diners.map(d => p.diners.find(x => x.id === d.id) || d) } : m;
  });
  return g;
}
/** How many of a group's messages the bootstrap carries (a group keeps CHAT_KEEP, see sendChat). */
const CHAT_PAGE = 50;
type ChatRow = { id: string; group_id: string; account_id: string; name: string; text: string; at: number };
/**
 * Each group's chat as the bootstrap carries it (see db/schema.ts): its last CHAT_PAGE messages, oldest first, how
 * many it has, and how far `userId` has read. Read in bounded batches, like profiles.
 */
async function recentChat(groupIds: string[], userId: string): Promise<Map<string, { chat: Message[]; total: number; seen?: number }>> {
  const out = new Map<string, { chat: Message[]; total: number; seen?: number }>();
  for (let i = 0; i < groupIds.length; i += 40) {
    const ids = groupIds.slice(i, i + 40), marks = ids.map(() => "?").join(",");
    const [recent, totals, seen] = await db().batch([
      db().prepare(`SELECT id, group_id, account_id, name, text, at FROM (SELECT m.*, ROW_NUMBER() OVER (PARTITION BY group_id ORDER BY at DESC, id DESC) AS rn FROM messages m WHERE group_id IN (${marks})) WHERE rn<=? ORDER BY group_id, at, id`).bind(...ids, CHAT_PAGE),
      db().prepare(`SELECT group_id, COUNT(*) AS n FROM messages WHERE group_id IN (${marks}) GROUP BY group_id`).bind(...ids),
      db().prepare(`SELECT group_id, at FROM chat_seen WHERE account_id=? AND group_id IN (${marks})`).bind(userId, ...ids),
    ]);
    for (const id of ids) out.set(id, { chat: [], total: 0 });
    for (const r of recent.results as ChatRow[]) out.get(r.group_id)!.chat.push({ id: r.id, userId: r.account_id, name: r.name, text: r.text, at: r.at });
    for (const r of totals.results as { group_id: string; n: number }[]) out.get(r.group_id)!.total = r.n;
    for (const r of seen.results as { group_id: string; at: number }[]) out.get(r.group_id)!.seen = r.at;
  }
  return out;
}
/**
 * The body as JSON with an ETag over it, or 304 with no body when the browser's If-None-Match already names it: the
 * 20-second poll then costs a few hundred bytes while nothing has changed.
 */
async function conditional(request: Request, body: Bootstrap) {
  const text = JSON.stringify(body);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const etag = `"${[...new Uint8Array(digest)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("")}"`;
  const known = (request.headers.get("If-None-Match") ?? "").split(",").map(t => t.trim().replace(/^W\//, ""));
  if (known.includes(etag)) return new Response(null, { status: 304, headers: { ...headers, ETag: etag } });
  return new Response(text, { status: 200, headers: { ...headers, ETag: etag, "Content-Type": "application/json" } });
}
/**
 * Everything the app shows, in one answer. Own groups are served as they stand today (usual weeks and ongoing spots
 * rolled forward, see privateGroup), and saved so once a day a group (see keepUp): a dinner shown stays, whoever saves
 * next. Where paid spots need their group owner's chow host, that day's save also pauses the ones in a group whose
 * owner's has ended, and every group and listing whose owner isn't on it says so (`paidSpotsOff`, see spotsOff).
 * Listed groups are read from their listings alone (see findGroups), and never carry a score.
 */
export async function GET(request: Request) {
  try {
    const user = await getChowUser(request);
    const fb = firebaseSettings(request);
    const invite = new URL(request.url).searchParams.get("invite");
    // chow+ and chow host, where this deployment offers them: the account's row as it stands, with nothing asked of Stripe here.
    const plus = plusSettings(env);
    const [profile, found, plusRow] = await Promise.all([user ? profileRow(user.userId) : null, findGroups(db(), user?.userId ?? null, invite), user && plus ? getPlus(db(), user.userId) : null]);
    const myPlus = user ? plusView(plus, plusRow, !!env.ANTHROPIC_API_KEY) : undefined;
    const mine = (g: GroupState) => !!user && g.members.some(m => m.userId === user.userId);
    const own = await keepUp(db(), found.groups.filter(s => mine(s.group)), undefined, !!plus);
    const invited = invite && found.groups.find(s => s.group.inviteCode === invite)?.group;
    const off = plus ? await spotsOff(invited ? [...own, invited] : own, found.listings, found.owners) : null;
    const profiles = new Map<string, Profile>();
    const people = [...new Set(own.flatMap(g => g.members.map(m => m.userId)))];
    if (people.length) {
      // D1 parameter limit: read in bounded batches.
      for (let i = 0; i < people.length; i += 80) {
        const ids = people.slice(i, i + 80);
        const result = await db().prepare(`SELECT id,data FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<Row>();
        for (const r of result.results) profiles.set(r.id, JSON.parse(r.data));
      }
    }
    // Chat lives in its own table: each group gets its last messages, their count and this account's read mark.
    // So do the scores finished dinners got (see app/lib/ratings.ts): each group they're a member of gets, by dinner,
    // how many households scored it, the average once two have, and their own score. Never who gave what; and never
    // on a listing or an invite's preview, which are made from the group alone (see publicGroup).
    if (own.length) {
      const ids = own.map(g => g.id);
      const [chats, scores] = await Promise.all([recentChat(ids, user!.userId), groupRatings(db(), ids, user!.userId)]);
      for (const g of own) {
        const rated = scores.get(g.id);
        if (rated) g.ratings = rated;
        const c = chats.get(g.id);
        if (!c) continue;
        g.chat = c.chat;
        g.chatTotal = c.total;
        if (c.seen !== undefined) g.chatSeen = c.seen;
      }
    }
    // Their own calendar feed, once they have a household: the link is theirs alone (see app/api/calendar).
    const key = user && profile ? await calendarKey(user.userId) : null;
    const vapid = user ? await pushReady() : "off";
    const here = typeof vapid !== "string" && !!(await db().prepare("SELECT 1 AS x FROM push_subscriptions WHERE session_id=? AND account_id=? LIMIT 1")
      .bind(secretHash("session", readSession(request) ?? ""), user!.userId).first());
    const body: Bootstrap = {
      user: user ? { id: user.userId, name: user.fullName || "Your household", email: user.email, notify: user.notify, signIn: user.signIn } : null,
      auth: { ...(fb ? { firebase: fb } : {}), ...(trustsPlatformHeaders(env) ? { move: true } : {}) },
      profile: profile ? JSON.parse(profile.data) : null,
      listings: found.listings.map(l => (off?.has(l.id) ? { ...l, paidSpotsOff: true as const } : l)),
      groups: own.map(g => ({ ...privateGroup(hydrate(g, profiles), user!.userId), ...(off?.has(g.id) ? { paidSpotsOff: true as const } : {}) })),
      inviteGroup: invited ? { ...publicGroup(invited, user?.userId), ...(off?.has(invited.id) ? { paidSpotsOff: true as const } : {}) } : null,
      ...(user && key ? { calendar: `${withBase("/api/calendar")}?u=${encodeURIComponent(user.userId)}&k=${key}` } : {}),
      // Notifications on this device, where they're set up (see app/api/push).
      ...(typeof vapid !== "string" ? { push: { key: vapid.publicKey, here } } : {}),
      // Where this account stands with chow+ and chow host (see app/api/plus).
      ...(myPlus ? { plus: myPlus } : {}),
    };
    return conditional(request, body);
  } catch (e) { return failure(e, { method: "GET" }); }
}
/**
 * The groups, of those the answer shows (`whole`: the account's own, and the one an invite names; `listings`: the
 * rest, whose owners `owners` names), where paid spots can't be taken for now, by id: the ones that need their
 * owner's chow host (see runsPaid: spots that cost, outside California's home kitchens) and whose owner isn't on it, by
 * the owners' rows as they stand, with nothing asked of Stripe. So the screens say it before anyone tries, and never
 * offer a household something that is the owner's to get. A failure to read is only logged: nothing is said to be off,
 * and the change itself still asks (see POST).
 */
async function spotsOff(whole: GroupState[], listings: GroupListing[], owners: Map<string, string>): Promise<Set<string>> {
  const owned = new Map<string, string>();
  for (const g of whole) if (runsPaid(g)) owned.set(g.id, g.ownerId);
  for (const l of listings) { const owner = owners.get(l.id); if (owner && runsPaid(l)) owned.set(l.id, owner); }
  if (!owned.size) return new Set();
  const without = await withoutTier(db(), [...new Set(owned.values())], "plusplus")
    .catch(e => { reportFailure("api/chow", e, { reading: "plus" }); return new Set<string>(); });
  return new Set([...owned].flatMap(([id, owner]) => (without.has(owner) ? [id] : [])));
}
export async function POST(request: Request) {
  let action: string | undefined;
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    const origin = request.headers.get("Origin");
    need(origin === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    // A saved dinner can carry a recipe of up to ~14 KB of UTF-8 text on top of its menu and notes.
    const raw = await readBody(request, 24000, () => new ChowError("This update is too large.", 413));
    need(raw !== null, "Send an update.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid update.", 400);
    action = z.string().max(40).parse(input.action);
    const actor = user.userId;
    if (action === "profile.save") {
      const parsed = profileSchema.parse(input);
      const old = await profileRow(actor);
      const previous: Profile | null = old ? JSON.parse(old.data) : null;
      const diners = parsed.diners.map((d, i) => ({ ...d, id: previous ? (d.id || previous.diners[i]?.id || uid()) : uid() }));
      need(new Set(diners.map(d => d.id)).size === diners.length, "Each diner needs a distinct identity.");
      if (previous) need(diners.every(d => previous.diners.some(p => p.id === d.id)) || diners.length !== previous.diners.length, "Keep the existing diners when editing names.");
      // An older client omits the character: keep the one already saved.
      const mascot = keepMascot(parsed.mascot, previous);
      const payNote = parsed.payNote?.trim();
      const next = JSON.stringify({ name: parsed.name, color: parsed.color, ...(mascot ? { mascot } : {}), ...(payNote ? { payNote } : {}), diners });
      if (!old) {
        const r = await db().prepare("INSERT OR IGNORE INTO profiles (id,data,version) VALUES (?,?,1)").bind(actor, next).run();
        need(r.meta.changes === 1, "Your profile changed. Reload and try again.", 409);
      } else {
        const sameHousehold = previous!.diners.length === diners.length && diners.every(d => previous!.diners.some(p => p.id === d.id));
        // Atomic exclusion with group acceptance: size edits cannot race an approval. Closed groups hold nobody.
        const saved = await updateProfile(db(), actor, next, old.version, !sameHousehold);
        need(saved, "To change household size, leave your groups first; otherwise refresh and retry.", 409);
      }
      return json({ ok: true });
    }
    const profileRecord = await profileRow(actor);
    need(profileRecord, "Set up your household first.");
    const profile: Profile = JSON.parse(profileRecord.data);
    if (action === "chat.send") {
      // A message is a row of its own (see db/schema.ts): no group's version moves, so chat never makes a booking retry
      // and a group's document stays small however much is said. Members only, in a group still open, as the write
      // itself checks (see sendChat): a removal or a close at the same moment can't let one more through.
      const groupId = z.string().uuid().parse(input.groupId);
      const said = z.string().trim().min(1, "Say something first.").max(1000).parse(input.text);
      const message: Message = { id: uid(), userId: actor, name: profile.name, text: said, at: Date.now() };
      const sent = await sendChat(db(), groupId, message);
      need(sent !== "member", "Join this group first.", 403);
      need(sent !== "closed", "This group has closed.", 410);
      return json({ ok: true, groupId });
    }
    if (action === "meal.remind") {
      // The cook's nudge to everyone who hasn't answered for one of their dinners: a notice each, once a day a dinner.
      const groupId = z.string().uuid().parse(input.groupId), mealId = z.string().max(100).parse(input.mealId);
      const row = await db().prepare("SELECT data FROM groups WHERE id=?").bind(groupId).first<Row>();
      need(row, "Group not found.", 404);
      const g: GroupState = JSON.parse(row.data);
      need(!g.closed, "This group has closed.", 410);
      need(g.members.some(m => m.userId === actor), "Join this group first.", 403);
      const d = g.dinners.find(x => x.id === mealId);
      need(d, "Dinner not found.", 404);
      need(d.cookId === actor, "Only the cook can send a nudge.", 403);
      need(d.date >= today(g), "That dinner has passed.");
      const quiet = g.members.filter(m => m.userId !== actor && !d.rsvps?.[m.userId]).map(m => m.userId);
      need(quiet.length, "Everyone has answered already.");
      // The once-a-day check and the notices are one statement (see sendReminder): two presses at once nudge once.
      const nudged = await sendReminder(db(), groupId, mealId, quiet, { group: g.name, date: d.date, cook: profile.name, menu: d.menu }, Date.now());
      need(nudged, "You’ve nudged everyone about this dinner today. Once a day is plenty.", 429);
      return json({ ok: true, groupId, nudged: quiet.length });
    }
    // Where this deployment offers chow host, running paid spots in a group needs its owner's (see app/lib/plus-spots.ts):
    // to price them, and for anyone to take one. Never the households taking them, who need nothing; and never in a
    // paid group cooking in California, where cooks and diners pay chow nothing (see plusFree there). Each owner is
    // asked about once a request, so a retry below never asks Stripe twice.
    const plus = plusSettings(env);
    const asked = new Map<string, Promise<boolean>>();
    const runs = (ownerId: string) => {
      const known = asked.get(ownerId) ?? hasTier(db(), plus!, ownerId, "plusplus");
      asked.set(ownerId, known);
      return known;
    };
    if (action === "group.create") {
      const g = createGroup(actor, profile, input);
      // A new group with a price on its spots is its maker's to run: nothing is made without their chow host.
      if (plus && runsPaid(g)) need(await runs(actor), PLUS_SPOT, 402);
      need(await insertGroup(db(), g, profileRecord.version), `Refresh your profile and retry. Each account can own up to ${OWNED_GROUPS} open groups.`, 409);
      return json({ ok: true, groupId: g.id });
    }
    const groupId = z.string().uuid().parse(input.groupId);
    // Each compare-and-swap serializes the whole group's seat allocations and approvals.
    for (let retry = 0; retry < 8; retry++) {
      const row = await db().prepare("SELECT * FROM groups WHERE id=?").bind(groupId).first<Row>();
      need(row, "Group not found.", 404);
      const guardId = action === "request.approve" ? z.string().max(200).parse(input.userId) : actor;
      const guard = await profileRow(guardId);
      need(guard, "This household is unavailable.");
      const currentProfile: Profile = JSON.parse(guard.data);
      const g: GroupState = JSON.parse(row.data);
      const next = changeGroup(g, actor, action === "request.approve" ? profile : currentProfile, action, input, action === "request.approve" ? currentProfile : undefined);
      // Whether the change waits on the owner's chow host, read off the group before and after it, once the rules have
      // had their say: a paid spot taken, by anyone, or the spots priced. So every other refusal comes first, nothing
      // is written on this one, and an ongoing spot started here is saved marked, to pause when the owner's chow host
      // ends (see keepUp). Only the owner is ever told it is theirs to get (402); anyone else, that it is the owner's.
      const taken = plus ? spotTaker(g, next, actor) : null;
      if (taken || (plus && pricesSpots(g, next))) {
        const owner = next.ownerId === actor;
        need(await runs(next.ownerId), owner ? PLUS_SPOT : OWNER_SPOT, owner ? 402 : 409);
        if (taken?.ongoing) markPlus(next, taken.who);
      }
      const serialized = JSON.stringify(next);
      // A group grown full takes on nothing new, but can always settle up, shrink and close (see sizeProblem).
      const tooBig = sizeProblem(g, next, action, input, byteLength(serialized));
      need(!tooBig, tooBig);
      // What this change means to the people in the group goes in the same batch, and lands only if the write did
      // (see noticeStatements): told once, and never of a change that didn't happen.
      const [wrote] = await db().batch([
        updateGroup(db(), next, row.version, serialized, { id: guardId, version: guard.version }),
        ...noticeStatements(notices(g, next, actor, Date.now()), true),
      ]);
      if (wrote.results.length) return json({ ok: true, groupId });
    }
    throw new ChowError("Someone else just updated the group. Please try again.", 409);
  } catch (e) { return failure(e, { method: "POST", action }); }
}
function failure(e: unknown, context: Record<string, unknown>) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => `${i.path.join(".")}: ${i.message}`).slice(0, 3).join(" · ") }, 422);
  const ref = reportFailure("api/chow", e, context);
  return json({ error: withRef("Chow couldn't save or load that. Please try again.", ref), ref }, 500);
}
