/**
 * The sign-in limits' counters (chow_auth_limits, see db/schema.ts): one row a bucket, `attempts` within a window
 * that ends at `until`. Plain module (no Cloudflare imports) so the statements run under node:test, like
 * saved-recipes.ts.
 *
 * Admission and counting are one step: `reserve` takes a unit from every bucket at once, in one statement, or from
 * none when any is full, so requests arriving together can't all read the same counts and all get through. The
 * caller keeps what it took and gives it back with `refund` when the attempt turns out not to count (it succeeded, or
 * failed for some reason that isn't a guess).
 */

export type Bucket = { key: string; max: number };
/** A unit taken from one bucket: its row and the window it was taken in. */
export type Held = { id: string; until: number };

/**
 * One unit from each of `buckets`, or null when any of them is already at its `max` in a window still running (and
 * then nothing is taken anywhere). A bucket whose window has ended starts again at 1, with a new window of `windowMs`.
 */
export async function reserve(db: D1Database, buckets: Bucket[], now: number, windowMs: number): Promise<Held[] | null> {
  if (!buckets.length) return [];
  const rows = buckets.map((_, i) => `(?${3 + i * 2},?${4 + i * 2})`).join(",");
  const { results } = await db.prepare(`
    WITH mine(id,cap) AS (VALUES ${rows})
    INSERT INTO chow_auth_limits (id,attempts,until)
    SELECT id,1,?2 FROM mine
    WHERE NOT EXISTS (SELECT 1 FROM chow_auth_limits l JOIN mine m ON m.id=l.id WHERE l.until>?1 AND l.attempts>=m.cap)
    ON CONFLICT(id) DO UPDATE SET attempts=CASE WHEN until<=?1 THEN 1 ELSE attempts+1 END,
      until=CASE WHEN until<=?1 THEN excluded.until ELSE until END
    RETURNING id, until`)
    .bind(now, now + windowMs, ...buckets.flatMap(b => [b.key, b.max])).all<Held>();
  return results.length === buckets.length ? results : null;
}

/** Gives back what `reserve` took. A unit taken in a window that has since ended is not given back to the new one. */
export async function refund(db: D1Database, held: Held[]): Promise<void> {
  if (!held.length) return;
  await db.prepare(`UPDATE chow_auth_limits SET attempts=attempts-1 WHERE attempts>0 AND (id,until) IN (VALUES ${held.map(() => "(?,?)").join(",")})`)
    .bind(...held.flatMap(h => [h.id, h.until])).run();
}
