// Applies the migrations in drizzle/ that the database hasn't had yet, in drizzle/meta/_journal.json order, and
// records each in `schema_migrations (tag, applied_at)`, so a database can say where its schema stands (GET /api/health
// reports the latest tag) and production and local can be compared. Needs the built Worker config for the binding.
//   npm run db:migrate                       # the local database under .wrangler/state, the one npm start uses
//   npm run db:migrate -- --remote           # the D1 database the built Worker is bound to on Cloudflare
//   npm run db:migrate -- --baseline         # a database migrated by hand before this script: record every migration as applied, run none
//   npm run db:migrate -- --dry-run          # list what would run
// Also --config <wrangler.json>, --persist-to <dir> and --binding <name> when they differ from the defaults.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const remote = flag("--remote"), baseline = flag("--baseline"), dryRun = flag("--dry-run");
const config = option("--config", "dist/server/wrangler.json");
const persistTo = option("--persist-to", ".wrangler/state");
const binding = option("--binding", "DB");
if (!existsSync(path.join(projectRoot, config))) {
  throw new Error(`${config} is missing. Run npm run build first: it writes the Worker config the database binding comes from.`);
}

/** Runs one statement, or a .sql file, through wrangler against the chosen database, and returns the parsed results. */
function execute({ command, file }) {
  const target = remote ? ["--remote"] : ["--local", "--persist-to", persistTo];
  const out = execFileSync(process.execPath, [
    path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", binding, "--config", config, ...target, "--json", "--yes",
    ...(file ? ["--file", file] : ["--command", command]),
  ], { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const start = out.search(/[[{]/);
  if (start < 0) throw new Error(`wrangler gave no JSON back:\n${out}`);
  const parsed = JSON.parse(out.slice(start));
  for (const r of Array.isArray(parsed) ? parsed : [parsed]) if (r && r.success === false) throw new Error(`Statement failed: ${JSON.stringify(r)}`);
  return parsed;
}

const journal = JSON.parse(readFileSync(path.join(projectRoot, "drizzle/meta/_journal.json"), "utf8"));
const tags = journal.entries.map((e) => e.tag);
execute({ command: "CREATE TABLE IF NOT EXISTS schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)" });
const applied = new Set(execute({ command: "SELECT tag FROM schema_migrations" }).flatMap((r) => r.results ?? []).map((r) => r.tag));
const pending = tags.filter((t) => !applied.has(t));
const where = remote ? "the remote database" : `the local database in ${persistTo}`;
if (!pending.length) {
  console.log(`Up to date: ${where} has all ${tags.length} migrations (latest ${tags.at(-1)}).`);
  process.exit(0);
}
for (const tag of pending) {
  const file = path.join("drizzle", `${tag}.sql`);
  if (dryRun) { console.log(`would apply ${tag}`); continue; }
  if (!baseline) {
    if (!existsSync(path.join(projectRoot, file))) throw new Error(`${file} is missing but the journal lists it.`);
    execute({ file });
  }
  execute({ command: `INSERT INTO schema_migrations (tag, applied_at) VALUES ('${tag.replace(/'/g, "''")}', ${Date.now()})` });
  console.log(`${baseline ? "recorded" : "applied"} ${tag}`);
}
if (!dryRun) console.log(`${where} is now at ${tags.at(-1)}.`);
