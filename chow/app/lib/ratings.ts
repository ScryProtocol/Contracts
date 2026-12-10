import { needsCook } from "./calculations.ts";
import type { GroupState, MealRating } from "./types";

/**
 * What households make of a dinner once it has happened: a score from 1 to 10 each, kept in the meal_ratings table (see
 * db/schema.ts) and never in the group document, so neither a group's `data` nor anything a screen is sent says who
 * gave what, or which households have. All that leaves here is a dinner's count, its average once RATINGS_SHOWN
 * households have scored it, and the asker's own score (see MealRating). Plain module (no Cloudflare imports) so the
 * rule and the statements run under node:test, and the screens ask the same rule the server does.
 */

export const RATING_MIN = 1;
export const RATING_MAX = 10;
/** How many households must have scored a dinner before anyone is shown its average: with one, the average would be that household's own score. */
export const RATINGS_SHOWN = 2;
/** Every score there is to give, lowest first. */
export const RATING_SCORES: readonly number[] = Array.from({ length: RATING_MAX - RATING_MIN + 1 }, (_, i) => RATING_MIN + i);
/** A dinner nobody has scored, as anyone is shown it. */
export const NO_RATING: MealRating = Object.freeze({ count: 0, average: null, mine: null });

export const isScore = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= RATING_MIN && value <= RATING_MAX;

/**
 * Why `userId`'s household can't score dinner `mealId` of `g` on `today` (where the group is), or "" when it can. A
 * dinner is scored by the households booked for it, at the table or to pick up: never by its cook, by a household that
 * skipped it or never answered, or by anyone outside the group; only once it has happened; and only while the group is
 * open. A dinner that has happened never changes again (see "meal.save" and "rsvp.set" in domain.ts), so neither does
 * who can score it.
 */
export function ratingProblem(g: GroupState, mealId: string, userId: string, today: string): string {
  if (g.closed) return "This group has closed.";
  if (!g.members.some(m => m.userId === userId)) return "Join this group first.";
  const d = g.dinners.find(x => x.id === mealId);
  if (!d) return "Dinner not found.";
  if (d.date >= today) return "You can rate a dinner once it has happened.";
  // Given up, and nobody took it over before its night: it never happened (see tidyDays in domain.ts).
  if (needsCook(d)) return "Nobody cooked this one, so there’s nothing to rate.";
  if (d.cookId === userId) return "You cooked this one, so its score is for the households who ate it to give.";
  const r = d.rsvps?.[userId];
  if (!r || r.mode === "skip" || !r.dinerIds.length) return "Only households booked for a dinner can rate it.";
  return "";
}
export const canRate = (g: GroupState, mealId: string, userId: string, today: string) => !ratingProblem(g, mealId, userId, today);

/**
 * What anyone is shown of `count` households' scores adding up to `total`, the asker's own being `mine`: the average
 * to one decimal place once RATINGS_SHOWN have scored, and no average at all before that.
 */
export function shownRating(count: number, total: number, mine: number | null): MealRating {
  return { count, average: count >= RATINGS_SHOWN ? Math.round((total * 10) / count) / 10 : null, mine };
}

type Tally = { n: number; total: number | null; mine: number | null };
/** One dinner's scores, counted, added up, and the asker's own (?1) picked out: never a row of anyone's. */
const TALLY = "COUNT(*) AS n, SUM(r.score) AS total, MAX(CASE WHEN r.account_id=?1 THEN r.score END) AS mine";

/**
 * Group `groupId` as its member `userId` finds it, by index (see group_people in db/schema.ts): the document to check
 * a score against. Null when they aren't in it. A closed group is still given, for the caller to say it has closed.
 */
export async function memberGroup(db: D1Database, groupId: string, userId: string): Promise<GroupState | null> {
  const row = await db.prepare("SELECT g.data FROM groups g JOIN group_people p ON p.group_id=g.id WHERE g.id=?1 AND p.account_id=?2 AND p.kind='member'")
    .bind(groupId, userId).first<{ data: string }>();
  return row ? JSON.parse(row.data) as GroupState : null;
}

/**
 * Saves `score` as what `userId`'s household made of dinner `mealId` in group `groupId`, over any score it gave that
 * dinner before, and returns what they are now shown of the dinner's scores. The caller has checked they can score it
 * (see ratingProblem) on the group as it read it, which holds: a dinner that has happened never changes. Whether they
 * are still a member, and the group still open, the write asks itself, so a removal or a close landing at the same
 * moment lets nothing through: null then, and nothing is written. No group's version moves, and nobody is told.
 */
export async function rateMeal(db: D1Database, groupId: string, mealId: string, userId: string, score: number, at = Date.now()): Promise<MealRating | null> {
  if (!isScore(score)) throw new RangeError("rateMeal: a score is a whole number from 1 to 10");
  const [wrote, read] = await db.batch<Tally>([
    db.prepare(`INSERT INTO meal_ratings (group_id,meal_id,account_id,score,at) SELECT ?1,?2,?3,?4,?5
      WHERE EXISTS (SELECT 1 FROM group_people p JOIN groups g ON g.id=p.group_id
        WHERE p.group_id=?1 AND p.account_id=?3 AND p.kind='member' AND g.closed_at IS NULL)
      ON CONFLICT(group_id,meal_id,account_id) DO UPDATE SET score=excluded.score, at=excluded.at`)
      .bind(groupId, mealId, userId, score, at),
    db.prepare(`SELECT ${TALLY} FROM meal_ratings r WHERE r.group_id=?2 AND r.meal_id=?3`).bind(userId, groupId, mealId),
  ]);
  if (wrote!.meta.changes !== 1) return null;
  const t = read!.results[0]!;
  return shownRating(t.n, t.total ?? 0, t.mine);
}

/**
 * What `userId` is shown of the scores in each of `groupIds`, by group and then by dinner, for the dinners anyone has
 * scored: for the bootstrap (see app/api/chow), which asks about the groups it is about to show them. Only ever for
 * groups they are a member of, which the statement asks itself: a group that isn't theirs gives nothing, whoever asks.
 * Read in bounded batches, like profiles.
 */
export async function groupRatings(db: D1Database, groupIds: string[], userId: string): Promise<Map<string, Record<string, MealRating>>> {
  const out = new Map<string, Record<string, MealRating>>();
  for (let i = 0; i < groupIds.length; i += 40) {
    const ids = groupIds.slice(i, i + 40);
    const { results } = await db.prepare(`SELECT r.group_id, r.meal_id, ${TALLY} FROM meal_ratings r
      JOIN group_people p ON p.group_id=r.group_id AND p.account_id=?1 AND p.kind='member'
      WHERE r.group_id IN (${ids.map((_, n) => `?${n + 2}`).join(",")}) GROUP BY r.group_id, r.meal_id`)
      .bind(userId, ...ids).all<Tally & { group_id: string; meal_id: string }>();
    for (const r of results) {
      const dinners = out.get(r.group_id) ?? {};
      dinners[r.meal_id] = shownRating(r.n, r.total ?? 0, r.mine);
      out.set(r.group_id, dinners);
    }
  }
  return out;
}

/** One score as its own household gets it back: the group and dinner it was for, by name, date and menu where they're still known. */
export type OwnRating = { groupId: string; group: string; mealId: string; date: string; menu: string; score: number; at: number };
/**
 * Every score `userId`'s household has given, oldest first: theirs alone, for their own copy of what chow holds about
 * them (see GET /api/auth?export=1), groups they have since left included.
 */
export async function ownRatings(db: D1Database, userId: string): Promise<OwnRating[]> {
  const dinner = (field: string) => `(SELECT json_extract(d.value, '$.${field}') FROM json_each(g.data, '$.dinners') d WHERE json_extract(d.value, '$.id')=r.meal_id LIMIT 1)`;
  const { results } = await db.prepare(`SELECT r.group_id, r.meal_id, r.score, r.at, json_extract(g.data, '$.name') AS group_name, ${dinner("date")} AS date, ${dinner("menu")} AS menu
    FROM meal_ratings r LEFT JOIN groups g ON g.id=r.group_id WHERE r.account_id=?1 ORDER BY r.at, r.group_id, r.meal_id`)
    .bind(userId).all<{ group_id: string; meal_id: string; score: number; at: number; group_name: string | null; date: string | null; menu: string | null }>();
  return results.map(r => ({ groupId: r.group_id, group: r.group_name ?? "", mealId: r.meal_id, date: r.date ?? "", menu: r.menu ?? "", score: r.score, at: r.at }));
}

/**
 * The statement that forgets every score `userId`'s household gave, for the batch that deletes their account (see
 * DELETE /api/auth): no score outlives the account that gave it, and each dinner's count and average follow.
 */
export function forgetRatings(db: D1Database, userId: string): D1PreparedStatement {
  return db.prepare("DELETE FROM meal_ratings WHERE account_id=?").bind(userId);
}
