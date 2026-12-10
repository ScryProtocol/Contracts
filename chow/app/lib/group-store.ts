import { changeGroup, currentGroup, listingOf, publicGroup, rollDue, SIZE_CAP } from "./domain.ts";
import { notices, type Notice } from "./notices.ts";
import { withoutTier } from "./plus.ts";
import { plusHolders } from "./plus-spots.ts";
import { reportFailure } from "./report.ts";
import type { GroupListing, GroupState } from "./types";

/**
 * Groups as the database keeps them (see db/schema.ts): how the routes find them, and the statements that save them.
 * Every save writes a group's listing (see listingOf) in the same statement as its document, so the Find screen never
 * shows one out of step with the group. Plain module (no Cloudflare imports) so the statements run under node:test.
 */

export type GroupRow = { id: string; data: string; version: number };
/** A group as read, with the version its next save is compared against. */
export type Stored = { group: GroupState; version: number };
/** A listing as the listing column keeps it: with when the group began, to put listings in order. */
type Kept = GroupListing & { createdAt: number };

/** How many open groups an account may own. Closed ones are history and don't count. */
export const OWNED_GROUPS = 20;
export const byteLength = (text: string) => new TextEncoder().encode(text).byteLength;
const stored = (r: GroupRow): Stored => ({ group: JSON.parse(r.data) as GroupState, version: r.version });

/**
 * Statements saving `items`, one row per recipient. `gated`: in the same batch as a group's compare-and-swap write, the
 * rows land only if that write did: each insert asks `changes()=1`, true after the write of one row and after each
 * insert of one row, false from the first thing that changed nothing on.
 */
export function noticeInserts(db: D1Database, items: Notice[], gated = false): D1PreparedStatement[] {
  const sql = gated
    ? "INSERT INTO notices (id,account_id,kind,group_id,payload,created) SELECT ?,?,?,?,?,? WHERE changes()=1"
    : "INSERT INTO notices (id,account_id,kind,group_id,payload,created) VALUES (?,?,?,?,?,?)";
  return items.flatMap(n => n.to.map(to => db.prepare(sql).bind(crypto.randomUUID(), to, n.kind, n.groupId, JSON.stringify(n.payload), n.at)));
}

/**
 * The statement saving `next` (as `data`, its JSON) over the copy read at `version`, with its listing, and only while
 * `guard`'s household is still at its version when one is given. It returns the group's id when it lands: the triggers
 * that keep group_people in step write rows of their own, so a count of rows changed would not be 1.
 */
export function updateGroup(db: D1Database, next: GroupState, version: number, data = JSON.stringify(next), guard?: { id: string; version: number }): D1PreparedStatement {
  const sql = `UPDATE groups SET data=?1, listing=?2, version=version+1 WHERE id=?3 AND version=?4${guard ? " AND EXISTS(SELECT 1 FROM profiles WHERE id=?5 AND version=?6)" : ""} RETURNING id`;
  return db.prepare(sql).bind(data, listingOf(next), next.id, version, ...(guard ? [guard.id, guard.version] : []));
}

/**
 * Saves new group `g`, while its owner's household is still at `profileVersion` and they own fewer than OWNED_GROUPS
 * open groups. False when either isn't so, and nothing is written.
 */
export async function insertGroup(db: D1Database, g: GroupState, profileVersion: number): Promise<boolean> {
  const written = await db.prepare(`INSERT INTO groups (id,data,listing,version) SELECT ?1,?2,?3,1
    WHERE EXISTS(SELECT 1 FROM profiles WHERE id=?4 AND version=?5) AND (SELECT COUNT(*) FROM groups WHERE owner_id=?4 AND closed_at IS NULL) < ?6 RETURNING id`)
    .bind(g.id, JSON.stringify(g), listingOf(g), g.ownerId, profileVersion, OWNED_GROUPS).first<{ id: string }>();
  return !!written;
}

/**
 * Saves household `data` for account `id` over the copy at `version`. A household `resized` (a diner more or fewer)
 * only while it's a member of no open group, as each counted it as it was when it let them in; closed groups are
 * history and hold nobody. Asked in the same statement, so a size change can't race an approval. False when not saved.
 */
export async function updateProfile(db: D1Database, id: string, data: string, version: number, resized: boolean): Promise<boolean> {
  const r = await db.prepare(`UPDATE profiles SET data=?1, version=version+1 WHERE id=?2 AND version=?3 AND (?4 OR NOT EXISTS (
    SELECT 1 FROM group_people p JOIN groups g ON g.id=p.group_id WHERE p.account_id=?2 AND p.kind='member' AND g.closed_at IS NULL
  ))`).bind(data, id, version, resized ? 0 : 1).run();
  return r.meta.changes === 1;
}

/**
 * What the bootstrap shows of groups to `userId` (null when signed out), `invite` being the code a link carries:
 * `groups`, each open group they're in or have asked to join and the one the invite names, read whole, oldest first;
 * `listings`, what Find lists, oldest first: those of them that are listed or theirs (see publicGroup), and every other
 * listed open group as its listing column keeps it, so nobody else's history is read. A group listed before that column
 * existed is read whole until its listing is saved, which the first read that finds it does (see saveListings).
 * `owners` says whose each listing's group is, by the listing's id: for the route to work out what waits on its owner
 * (see app/lib/plus-spots.ts), and never part of what anyone is shown. It is read beside the listing from the
 * `groups_listing` index alone, which keeps it as the expression spelled here (0016_listing_owner): asked for as the
 * `owner_id` column, SQLite would open each listed group's row for it.
 */
export async function findGroups(db: D1Database, userId: string | null, invite: string | null): Promise<{ groups: Stored[]; listings: GroupListing[]; owners: Map<string, string> }> {
  const [listed, due, related] = await db.batch([
    db.prepare("SELECT listing, json_extract(data, '$.ownerId') AS owner_id FROM groups WHERE listing IS NOT NULL"),
    db.prepare("SELECT id, data, version FROM groups WHERE listed=1 AND listing IS NULL"),
    db.prepare(`SELECT g.id, g.data, g.version FROM groups g JOIN group_people p ON p.group_id=g.id WHERE p.account_id=?1
      UNION SELECT g.id, g.data, g.version FROM groups g WHERE g.invite_code=?2`).bind(userId ?? "", invite ?? ""),
  ]);
  // A closed group is history: out of every list, and no invite opens it.
  const groups = (related.results as GroupRow[]).map(stored).filter(s => !s.group.closed).sort((a, b) => a.group.createdAt - b.group.createdAt);
  const near = new Set(groups.map(s => s.group.id));
  const old = (due.results as GroupRow[]).map(stored);
  await saveListings(db, old);
  const theirs = (g: GroupState) => !!userId && (g.members.some(m => m.userId === userId) || g.requests.some(r => r.userId === userId && r.status !== "accepted"));
  const owners = new Map<string, string>();
  const whole = (g: GroupState, listing: Kept): Kept => { owners.set(g.id, g.ownerId); return listing; };
  const kept: Kept[] = [
    ...groups.map(s => s.group).filter(g => g.listed || theirs(g)).map(g => whole(g, { ...publicGroup(g, userId ?? undefined), createdAt: g.createdAt })),
    ...[...(listed.results as { listing: string; owner_id: string | null }[]).map(r => ({ text: r.listing, owner: r.owner_id })), ...old.map(s => ({ text: listingOf(s.group), owner: s.group.ownerId }))]
      .flatMap(({ text, owner }) => {
        const listing = text ? JSON.parse(text) as Kept : null;
        if (!listing || near.has(listing.id)) return [];
        if (owner) owners.set(listing.id, owner);
        return [listing];
      }),
  ];
  return { groups, listings: kept.sort((a, b) => a.createdAt - b.createdAt).map(shown), owners };
}
/** A kept listing as Find shows it: when its group began only put it in order. */
function shown(kept: Kept): GroupListing {
  const listing: Partial<Kept> = { ...kept };
  delete listing.createdAt;
  return listing as GroupListing;
}
/**
 * Saves the listing of each of `old`, read whole because it was listed before the listing column was there, unless it
 * has changed since (its own save wrote one then). Nothing else about it changes, and no version moves. A failure is
 * only logged: the next read tries again, and the group is listed meanwhile all the same.
 */
async function saveListings(db: D1Database, old: Stored[]) {
  const saves = old.flatMap(s => {
    const listing = listingOf(s.group);
    return listing ? [db.prepare("UPDATE groups SET listing=?1 WHERE id=?2 AND version=?3 AND listing IS NULL").bind(listing, s.group.id, s.version)] : [];
  });
  if (saves.length) await db.batch(saves).catch(e => reportFailure("group-store", e, { saving: "listings" }));
}

/**
 * Each of `groups` as it stands today, saved so where it's due (see rollDue): usual weeks and ongoing spots rolled
 * forward, as the next change would save them (see currentGroup), with what that means to people told, as for any
 * change. So a dinner shown is kept for good, whoever is around to save, and the days to roll again stay few: once a
 * day a group at most. A save that loses to another change (which rolls forward as well), or that would take a group
 * past SIZE_CAP, is left: it's only ever logged when it fails, and the group is shown as it stands all the same.
 *
 * `plus`: paid spots need their group owner's chow host here (see ./plus-spots.ts), so the day's roll also pauses every
 * ongoing spot that was started under it in a group whose owner no longer has it (see pauseLapsed), in the same save.
 * Who has it is read off the owners' rows in one go, with nothing asked of Stripe (see withoutTier). A pause is shown
 * only once its save has landed: until then the group is shown rolled forward, as ever, and the next day's roll tries
 * again.
 */
export async function keepUp(db: D1Database, groups: Stored[], at = Date.now(), plus = false): Promise<GroupState[]> {
  const rolled = groups.map(s => (rollDue(s.group) ? currentGroup(s.group) : null));
  const owners = plus ? [...new Set(rolled.flatMap(g => (g && plusHolders(g).length ? [g.ownerId] : [])))] : [];
  const lapsed = owners.length
    ? await withoutTier(db, owners, "plusplus").catch(e => { reportFailure("group-store", e, { reading: "plus" }); return new Set<string>(); })
    : new Set<string>();
  const out: GroupState[] = [];
  for (const [i, s] of groups.entries()) {
    const next = rolled[i];
    if (!next) { out.push(s.group); continue; }
    const swept = lapsed.has(next.ownerId) ? pauseLapsed(next) : next;
    const data = JSON.stringify(swept);
    const saved = byteLength(data) <= SIZE_CAP && await db.batch([updateGroup(db, swept, s.version, data), ...noticeInserts(db, notices(s.group, swept, "", at), true)])
      .then(([wrote]) => wrote.results.length > 0, e => { reportFailure("group-store", e, { saving: "roll", groupId: s.group.id }); return false; });
    out.push(saved ? swept : next);
  }
  return out;
}
/**
 * `g`, rolled forward to today, whose owner's chow host has ended, with every ongoing spot that was started under it
 * paused: one at a time, as that household pausing it themselves, so every guard their own pause has applies. A week
 * that has started, a transfer already marked and a plate they booked by hand keep their spots, and their automatic
 * plates go with the rest (see pauseSpot in ./domain.ts). Money already owed is untouched. A pause the rules refuse is
 * logged and that spot left as it is, so the day's roll still saves.
 */
function pauseLapsed(g: GroupState): GroupState {
  let next = g;
  for (const id of plusHolders(g)) {
    const member = next.members.find(m => m.userId === id);
    if (!member) continue;
    try {
      next = changeGroup(next, id, member, "member.spot", { spot: null });
    } catch (e) {
      reportFailure("group-store", e, { saving: "lapse", groupId: g.id });
    }
  }
  return next;
}
