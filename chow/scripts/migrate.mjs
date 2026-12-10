// Applies the migrations in drizzle/ that the database hasn't had yet, in drizzle/meta/_journal.json order, and
// records each in `schema_migrations (tag, applied_at)`, so a database can say where its schema stands (GET /api/health
// reports the latest tag) and production and local can be compared. Needs the built Worker (npm run build).
//
// The server does this itself as it starts (scripts/serve.mjs), so this is for looking, and for a database nobody is
// serving. Stop the server before running it on that server's database: two runtimes must not hold one file.
//
//   npm run db:migrate                       # the local database under .wrangler/state, the one npm start uses
//   npm run db:migrate -- --data /var/lib/chow   # another one (also CHOW_DATA)
//   npm run db:migrate -- --dry-run          # list what would run
//   npm run db:migrate -- --baseline         # a database migrated by hand before this script: record every migration as applied, run none
//   npm run db:migrate -- --remote           # the D1 database the built Worker is bound to on Cloudflare (through wrangler)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { migrate, projectRoot, startWorker } from "./worker-host.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const baseline = flag("--baseline"), dryRun = flag("--dry-run");

if (flag("--remote")) {
  // Cloudflare's own D1: wrangler is the way in.
  const config = option("--config", "dist/server/wrangler.json"), binding = option("--binding", "DB");
  if (!existsSync(path.join(projectRoot, config))) throw new Error(`${config} is missing. Run npm run build first: it writes the Worker config the database binding comes from.`);
  const execute = ({ command, file }) => {
    const out = execFileSync(process.execPath, [
      path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", binding, "--config", config, "--remote", "--json", "--yes",
      ...(file ? ["--file", file] : ["--command", command]),
    ], { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    const start = out.search(/[[{]/);
    if (start < 0) throw new Error(`wrangler gave no JSON back:\n${out}`);
    const parsed = JSON.parse(out.slice(start));
    for (const r of Array.isArray(parsed) ? parsed : [parsed]) if (r && r.success === false) throw new Error(`Statement failed: ${JSON.stringify(r)}`);
    return parsed;
  };
  const tags = JSON.parse(readFileSync(path.join(projectRoot, "drizzle/meta/_journal.json"), "utf8")).entries.map((e) => e.tag);
  execute({ command: "CREATE TABLE IF NOT EXISTS schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)" });
  const applied = new Set(execute({ command: "SELECT tag FROM schema_migrations" }).flatMap((r) => r.results ?? []).map((r) => r.tag));
  const pending = tags.filter((t) => !applied.has(t));
  if (!pending.length) { console.log(`Up to date: the remote database has all ${tags.length} migrations (latest ${tags.at(-1)}).`); process.exit(0); }
  for (const tag of pending) {
    if (dryRun) { console.log(`would apply ${tag}`); continue; }
    if (!baseline) execute({ file: path.join("drizzle", `${tag}.sql`) });
    execute({ command: `INSERT INTO schema_migrations (tag, applied_at) VALUES ('${tag.replace(/'/g, "''")}', ${Date.now()})` });
    console.log(`${baseline ? "recorded" : "applied"} ${tag}`);
  }
  if (!dryRun) console.log(`the remote database is now at ${tags.at(-1)}.`);
  process.exit(0);
}

const dataDir = path.resolve(projectRoot, option("--data", option("--persist-to", process.env.CHOW_DATA || ".wrangler/state")));
const { mf, db } = await startWorker({ dataDir, port: 0, quiet: true });
try {
  const done = await migrate(db, { baseline, dryRun });
  const where = `the database in ${dataDir}`;
  if (dryRun) console.log(done.pending.length ? `${done.pending.length} to apply to ${where}.` : `Up to date: ${where} has every migration (latest ${done.latest}).`);
  else console.log(done.applied.length ? `${where} is now at ${done.latest}.` : `Up to date: ${where} has every migration (latest ${done.latest}).`);
} finally {
  await mf.dispose();
}
