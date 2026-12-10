import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// The part of D1 the server's plain modules use (prepare, bind, first, all, run, batch), over node:sqlite: both are
// SQLite, so the statements are the same ones the Worker runs. A batch is one transaction, as D1's is.

const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));

/** A database in memory with every migration in drizzle/ applied, in the journal's order, as scripts/worker-host.mjs applies them. */
export function migrated() {
  const sqlite = new DatabaseSync(":memory:");
  for (const { tag } of journal.entries) sqlite.exec(readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), "utf8"));
  return { sqlite, db: d1(sqlite) };
}

/** Rows as D1 gives them: plain objects (node:sqlite's have no prototype). */
const plain = (rows) => rows.map((r) => ({ ...r }));
/** What D1 says of one statement: the rows it gave (a SELECT, or RETURNING), and how many rows it changed itself (not its triggers). */
function execute(sqlite, sql, values) {
  const stmt = sqlite.prepare(sql);
  if (/^\s*SELECT\b/i.test(sql)) return { results: plain(stmt.all(...values)), meta: { changes: 0 } };
  if (/\bRETURNING\b/i.test(sql)) {
    const results = plain(stmt.all(...values));
    return { results, meta: { changes: results.length } };
  }
  return { results: [], meta: { changes: Number(stmt.run(...values).changes) } };
}

export function d1(sqlite) {
  const bound = (sql, values) => ({
    sql, values,
    async first() { const row = sqlite.prepare(sql).get(...values); return row ? { ...row } : null; },
    async all() { return execute(sqlite, sql, values); },
    async run() { return execute(sqlite, sql, values); },
  });
  return {
    prepare(sql) {
      return { ...bound(sql, []), bind: (...values) => bound(sql, values) };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => execute(sqlite, s.sql, s.values));
        sqlite.exec("COMMIT");
        return out;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
