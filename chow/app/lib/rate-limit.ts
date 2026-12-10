import { env } from "cloudflare:workers";

/**
 * Takes one turn of `key`'s allowance, or says there is none left: a generic cell rate on the `rate_limits` table,
 * where `until` holds when the allowance is next full. Each turn costs `spacing` ms of a rolling `window`, so
 * `window / spacing` turns come at once and then one every `spacing`. One statement, so two requests at once can't
 * both take the last turn.
 */
export async function takeTurn(key: string, now: number, spacing: number, window: number): Promise<boolean> {
  const result = await (env.DB as D1Database).prepare(`INSERT INTO rate_limits (key,until) VALUES (?1,?2)
    ON CONFLICT(key) DO UPDATE SET until=MAX(rate_limits.until,?3)+?4 WHERE MAX(rate_limits.until,?3)+?4<=?3+?5`)
    .bind(key, now + spacing, now, spacing, window).run();
  return result.meta.changes === 1;
}
