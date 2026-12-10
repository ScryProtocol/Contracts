/**
 * Where a migration's tag (drizzle/meta/_journal.json) falls in order, read as a number and never as text: "0009_listing"
 * is 9 and "0010_ratings" is 10, so the tenth migration and every one after it still reads as later. NaN for anything else.
 */
const place = (tag: string) => Number(/^(\d+)_/.exec(tag)?.[1] ?? NaN);

/**
 * Whether a database whose latest migration is `recorded` (scripts/worker-host.mjs keeps them) can serve a build whose
 * journal ends at `expected`: that same migration, or a later one. Migrations only ever add (tables, columns,
 * indexes, triggers), so a build rolled back behind its database still finds everything it was made for; /api/health
 * checks the tables, triggers and indexes it needs by name besides. A database behind the build, or with nothing
 * recorded, can't.
 */
export function schemaServes(recorded: string | null, expected: string | null): boolean {
  if (recorded === expected || expected === null) return true;
  if (recorded === null) return false;
  const have = place(recorded), want = place(expected);
  return Number.isFinite(have) && Number.isFinite(want) && have >= want;
}
