import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { withBase } from "../../lib/base-path";
import { calendarKey, getChowUser } from "../../lib/chow-auth";
import { changeGroup, createGroup, ChowError, keepMascot, need, privateGroup, profileSchema, publicGroup, uid } from "../../lib/domain";
import { mascotId } from "../../lib/mascots";
import type { GroupState, Profile, Bootstrap } from "../../lib/types";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { z } from "zod";

type Row = { id: string; data: string; version: number };
const db = () => env.DB as D1Database;
// Private to the signed-in person, and stored only to be asked about again: an idle poll answers 304 (see conditional).
const headers = { "Cache-Control": "private, no-cache", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
async function profileRow(id: string) { return db().prepare("SELECT * FROM profiles WHERE id = ?").bind(id).first<Row>(); }
/**
 * Every group `userId` may see, each once, found by index rather than by reading the whole table (see db/schema.ts):
 * the listed ones, their own and the ones they've asked to join (group_people), and the one an invite names.
 */
async function visibleGroups(userId: string | null, invite: string | null): Promise<GroupState[]> {
  const rows = (await db().prepare(`
    SELECT g.id, g.data, g.version FROM groups g WHERE g.listed=1
    UNION SELECT g.id, g.data, g.version FROM groups g JOIN group_people p ON p.group_id=g.id WHERE p.account_id=?
    UNION SELECT g.id, g.data, g.version FROM groups g WHERE g.invite_code=?
  `).bind(userId ?? "", invite ?? "").all<Row>()).results;
  // A closed group is history: out of every list, and no invite opens it.
  return rows.map(r => JSON.parse(r.data) as GroupState).filter(g => !g.closed).sort((a, b) => a.createdAt - b.createdAt);
}
function hydrate(g: GroupState, profiles: Map<string, Profile>) {
  g.members = g.members.map(m => {
    const p = profiles.get(m.userId);
    // Membership identities and headcounts remain invariant for existing bookings.
    return p ? { ...m, name: p.name, color: p.color, mascot: mascotId(p.mascot), payNote: p.payNote, diners: m.diners.map(d => p.diners.find(x => x.id === d.id) || d) } : m;
  });
  return g;
}
const fitsRow = (serialized: string) => new TextEncoder().encode(serialized).byteLength < 750000;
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
 * Everything the app shows, in one answer. A read writes nothing: own groups are served as they stand today (usual
 * weeks and ongoing spots rolled forward in the view, see privateGroup), and the next change saves that for real.
 */
export async function GET(request: Request) {
  try {
    const user = await getChowUser(request);
    const invite = new URL(request.url).searchParams.get("invite");
    const [profile, groups] = await Promise.all([user ? profileRow(user.userId) : null, visibleGroups(user?.userId ?? null, invite)]);
    const mine = (g: GroupState) => !!user && g.members.some(m => m.userId === user.userId);
    const own = groups.filter(mine);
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
    const invited = invite && groups.find(g => g.inviteCode === invite);
    // Their own calendar feed, once they have a household: the link is theirs alone (see app/api/calendar).
    const key = user && profile ? await calendarKey(user.userId) : null;
    const body: Bootstrap = {
      user: user ? { id: user.userId, name: user.fullName || "Your household" } : null,
      profile: profile ? JSON.parse(profile.data) : null,
      listings: groups.filter(g => g.listed || !!user && (g.members.some(m => m.userId === user.userId) || g.requests.some(r => r.userId === user.userId && r.status !== "accepted"))).map(g => publicGroup(g, user?.userId)),
      groups: own.map(g => privateGroup(hydrate(g, profiles), user!.userId)),
      inviteGroup: invited ? publicGroup(invited, user?.userId) : null,
      ...(user && key ? { calendar: `${withBase("/api/calendar")}?u=${encodeURIComponent(user.userId)}&k=${key}` } : {}),
    };
    return conditional(request, body);
  } catch (e) { return failure(e, { method: "GET" }); }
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
        // Atomic exclusion with group acceptance: size edits cannot race an approval.
        const r = await db().prepare(`UPDATE profiles SET data=?,version=version+1 WHERE id=? AND version=? AND (? OR NOT EXISTS (
          SELECT 1 FROM group_people WHERE account_id=? AND kind='member'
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
      // Whether a group was written is read back as its id: the triggers that keep group_people in step write rows of
      // their own, so a count of rows changed would not be 1.
      const written = await db().prepare(`INSERT INTO groups (id,data,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM profiles WHERE id=? AND version=?) AND (SELECT COUNT(*) FROM groups WHERE owner_id=?) < 20 RETURNING id`)
        .bind(g.id, JSON.stringify(g), actor, profileRecord.version, actor).first<{ id: string }>();
      need(written, "Refresh your profile and retry. Each account can own up to 20 groups.", 409);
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
      const written = await db().prepare(`UPDATE groups SET data=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND version=?) RETURNING id`)
        .bind(serialized, groupId, row.version, guardId, guard.version).first<{ id: string }>();
      if (written) return json({ ok: true, groupId });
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
