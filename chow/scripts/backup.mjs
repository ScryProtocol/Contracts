// A copy of the database, safe to take while the server runs: SQLite writes a consistent snapshot of its own
// (VACUUM INTO), which is then opened and checked (integrity, and that every account and group in it reads) before it
// counts. Old copies beyond --keep are removed, oldest first. Run nightly by deploy/chow-backup.timer.
//
//   node scripts/backup.mjs --data /var/lib/chow --to /var/backups/chow --keep 14
//   node scripts/backup.mjs --check /var/backups/chow/chow-2026-11-27T03-17-00Z.sqlite    # only look at a copy
//
// These copies sit on the same machine as the database. Copy them somewhere else as well (see README, "Backups").
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };

/** Opens a copy read-only and says what's in it, or throws when it isn't a sound database of chow's. */
export function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = db.prepare("PRAGMA integrity_check").all().map((r) => Object.values(r)[0]);
    if (integrity.length !== 1 || integrity[0] !== "ok") throw new Error(`integrity_check: ${integrity.slice(0, 3).join("; ")}`);
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const needed of ["chow_accounts", "groups", "profiles"]) if (!tables.includes(needed)) throw new Error(`no ${needed} table`);
    // Every group's document parses: a copy that can't be read back is not a backup.
    for (const row of db.prepare("SELECT id, data FROM groups").iterate()) JSON.parse(row.data);
    const migration = tables.includes("schema_migrations") ? db.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").get()?.tag ?? null : null;
    return { accounts: count("chow_accounts"), groups: count("groups"), households: count("profiles"), messages: tables.includes("messages") ? count("messages") : 0, migration };
  } finally { db.close(); }
}

/** The one database file under a data directory (`<data>/v3/d1/miniflare-D1DatabaseObject/<id>.sqlite`). */
export function databaseFile(dataDir) {
  const dir = path.join(dataDir, "v3", "d1", "miniflare-D1DatabaseObject");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite") : [];
  if (files.length !== 1) throw new Error(`Expected one database in ${dir}, found ${files.length}.`);
  return path.join(dir, files[0]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const say = (event, more = {}) => console.log(JSON.stringify({ level: "info", where: "backup", event, ...more }));
  try {
    const only = option("--check");
    if (only) { say("checked", { file: only, ...inspect(only) }); process.exit(0); }
    const dataDir = path.resolve(option("--data", process.env.CHOW_DATA || ".wrangler/state"));
    const to = path.resolve(option("--to", process.env.CHOW_BACKUPS || "backups"));
    const keep = Math.max(1, Number(option("--keep", "14")) || 14);
    mkdirSync(to, { recursive: true, mode: 0o700 });
    const source = databaseFile(dataDir);
    const file = path.join(to, `chow-${new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-")}.sqlite`);
    const db = new DatabaseSync(source, { readOnly: true });
    try { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } finally { db.close(); }
    // Password hashes and private addresses are in it: the owner's alone to read.
    chmodSync(file, 0o600);
    const found = inspect(file);
    say("saved", { file, bytes: statSync(file).size, ...found });
    const copies = readdirSync(to).filter((f) => /^chow-.*\.sqlite$/.test(f)).sort();
    for (const old of copies.slice(0, Math.max(0, copies.length - keep))) { rmSync(path.join(to, old)); say("removed", { file: old }); }
  } catch (error) {
    console.error(JSON.stringify({ level: "error", where: "backup", error: String(error?.message ?? error) }));
    process.exit(1);
  }
}
