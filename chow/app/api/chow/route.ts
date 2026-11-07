import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { withBase } from "../../lib/base-path";
import { calendarKey, getChowUser } from "../../lib/chow-auth";
import { changeGroup, createGroup, ChowError, keepMascot, need, privateGroup, profileSchema, publicGroup, rollForward, uid } from "../../lib/domain";
import { mascotId } from "../../lib/mascots";
import type { GroupState, Profile, Bootstrap } from "../../lib/types";
import { z } from "zod";

type Row = { id: string; data: string; version: number };
const db = () => env.DB as D1Database;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" } });
async function profileRow(id: string) { return db().prepare("SELECT * FROM profiles WHERE id = ?").bind(id).first<Row>(); }
async function allGroups() { return (await db().prepare("SELECT * FROM groups").all<Row>()).results; }
function hydrate(g: GroupState, profiles: Map<string, Profile>) {
  g.members = g.members.map(m => {
    const p = profiles.get(m.userId);
    // Membership identities and headcounts remain invariant for existing bookings.
    return p ? { ...m, name: p.name, color: p.color, mascot: mascotId(p.mascot), diners: m.diners.map(d => p.diners.find(x => x.id === d.id) || d) } : m;
  });
  return g;
}
const fitsRow = (serialized: string) => new TextEncoder().encode(serialized).byteLength < 750000;
/**
 * A group with its households' usual weeks rolled forward to today (see rollForward), saved with the same
 * compare-and-swap as any change, so reloads advance the weeks even when nobody changes anything. Whoever saves
 * first wins; anyone else finds the work done. If it can't be saved now, the next load or change saves the same.
 */
async function rolled(row: Row): Promise<GroupState> {
  let current = row;
  for (let retry = 0; retry < 4; retry++) {
    const g: GroupState = JSON.parse(current.data);
    const next = rollForward(g);
    if (!next) return g;
    const serialized = JSON.stringify(next);
    if (!fitsRow(serialized)) return g;
    const result = await db().prepare("UPDATE groups SET data=?,version=version+1 WHERE id=? AND version=?").bind(serialized, current.id, current.version).run();
    if (result.meta.changes === 1) return next;
    const fresh = await db().prepare("SELECT * FROM groups WHERE id=?").bind(current.id).first<Row>();
    if (!fresh) return g;
    current = fresh;
  }
  return JSON.parse(current.data);
}
export async function GET(request: Request) {
  try {
    const user = await getChowUser(request);
    const rows = await allGroups();
    const data = rows.map(r => JSON.parse(r.data) as GroupState);
    const profile = user ? await profileRow(user.userId) : null;
    const mine = (g: GroupState) => !!user && g.members.some(m => m.userId === user.userId);
    // Only your own groups are rolled forward, and only the ones where someone saved a usual week can change.
    const own = (await Promise.all(rows.filter((_, i) => mine(data[i])).map(rolled))).filter(mine);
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
    const invite = new URL(request.url).searchParams.get("invite");
    const invited = invite && data.find(g => g.inviteCode === invite);
    // Their own calendar feed, once they have a household: the link is theirs alone (see app/api/calendar).
    const key = user && profile ? await calendarKey(user.userId) : null;
    const body: Bootstrap = {
      user: user ? { id: user.userId, name: user.fullName || "Your household" } : null,
      profile: profile ? JSON.parse(profile.data) : null,
      listings: data.filter(g => g.listed || !!user && (g.members.some(m => m.userId === user.userId) || g.requests.some(r => r.userId === user.userId && r.status !== "accepted"))).map(g => publicGroup(g, user?.userId)),
      groups: own.map(g => privateGroup(hydrate(g, profiles), user!.userId)),
      inviteGroup: invited ? publicGroup(invited, user?.userId) : null,
      ...(user && key ? { calendar: `${withBase("/api/calendar")}?u=${encodeURIComponent(user.userId)}&k=${key}` } : {}),
    };
    return json(body);
  } catch (e) { return failure(e); }
}
export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    const origin = request.headers.get("Origin");
    need(origin === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await limitedBody(request);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: Record<string, unknown>;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid update.", 400);
    const action = z.string().max(40).parse(input.action);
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
      const next = JSON.stringify({ name: parsed.name, color: parsed.color, ...(mascot ? { mascot } : {}), diners });
      if (!old) {
        const r = await db().prepare("INSERT OR IGNORE INTO profiles (id,data,version) VALUES (?,?,1)").bind(actor, next).run();
        need(r.meta.changes === 1, "Your profile changed. Reload and try again.", 409);
      } else {
        const sameHousehold = previous!.diners.length === diners.length && diners.every(d => previous!.diners.some(p => p.id === d.id));
        // Atomic exclusion with group acceptance: size edits cannot race an approval.
        const r = await db().prepare(`UPDATE profiles SET data=?,version=version+1 WHERE id=? AND version=? AND (? OR NOT EXISTS (
          SELECT 1 FROM groups, json_each(groups.data,'$.members') m WHERE json_extract(m.value,'$.userId')=?
        ))`).bind(next, actor, old.version, sameHousehold ? 1 : 0, actor).run();
        need(r.meta.changes === 1, "To change household size, leave your groups first; otherwise refresh and retry.", 409);
      }
      return json({ ok: true });
    }
    const profileRecord = await profileRow(actor);
    need(profileRecord, "Set up your household first.");
    const profile: Profile = JSON.parse(profileRecord.data);
    if (action === "group.create") {
      const g = createGroup(actor, profile, input);
      const r = await db().prepare(`INSERT INTO groups (id,data,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM profiles WHERE id=? AND version=?) AND (SELECT COUNT(*) FROM groups WHERE json_extract(data,'$.ownerId')=?) < 20`)
        .bind(g.id, JSON.stringify(g), actor, profileRecord.version, actor).run();
      need(r.meta.changes === 1, "Refresh your profile and retry. Each account can own up to 20 groups.", 409);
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
      const serialized = JSON.stringify(next);
      need(fitsRow(serialized), "This group's history is full. Start a fresh group.");
      const result = await db().prepare(`UPDATE groups SET data=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND version=?)`)
        .bind(serialized, groupId, row.version, guardId, guard.version).run();
      if (result.meta.changes === 1) return json({ ok: true, groupId });
    }
    throw new ChowError("Someone else just updated the group. Please try again.", 409);
  } catch (e) { return failure(e); }
}
async function limitedBody(request: Request) {
  const reader = request.body?.getReader();
  need(reader, "Send an update.", 400);
  const decoder = new TextDecoder();
  let size = 0, result = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      // A saved dinner can carry a recipe of up to ~14 KB of UTF-8 text on top of its menu and notes.
      need(size <= 24000, "This update is too large.", 413);
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}
function failure(e: unknown) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => `${i.path.join(".")}: ${i.message}`).slice(0, 3).join(" · ") }, 422);
  console.error("Chow request failed", e instanceof Error ? e.name : "unknown");
  return json({ error: "Chow couldn't save or load that. Please try again." }, 500);
}
