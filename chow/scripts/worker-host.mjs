// The built Worker, hosted without the development server: workerd under Miniflare's library, with nothing of
// `wrangler dev` around it. No database explorer, no /cdn-cgi/handler/* triggers, no inspector, no file watcher and no
// dev registry: those are off unless asked for, and nothing here asks. scripts/serve.mjs runs it as the server,
// scripts/migrate.mjs and the tests borrow it for the database.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = fileURLToPath(new URL("../", import.meta.url));

/**
 * The settings a deployment may give the Worker, by name: each reaches it as a binding (`env.NAME`) when it is set in
 * the process environment or the env file, and nothing else from the environment does. cloudflare-env.d.ts says what
 * each one is for.
 */
export const WORKER_VARS = [
  "APP_ORIGIN", "KEY_SECRET",
  "FIREBASE_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_AUTH_DOMAIN", "FIREBASE_APP_ID", "FIREBASE_AUTH_EMULATOR",
  "ANTHROPIC_API_KEY", "RESEND_API_KEY", "NOTIFY_FROM", "RESEND_URL", "NOTIFY_SECRET",
  "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT",
  "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID", "STRIPE_URL",
  "NOMINATIM_CONTACT", "TRUST_PLATFORM_HEADERS",
];

/** `KEY=VALUE` lines, as .dev.vars and a systemd EnvironmentFile write them: `#` comments, optional quotes, no expansion. */
export function parseEnvFile(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/**
 * The Worker's settings: the env file's (`file`, else `.dev.vars` beside package.json when there is one; `false` for
 * no file at all), then the process environment's on top, for the names in WORKER_VARS only. Empty values count as unset.
 */
export function workerBindings({ file, env = process.env, root = projectRoot } = {}) {
  const chosen = file === false ? null : file ?? (existsSync(path.join(root, ".dev.vars")) ? path.join(root, ".dev.vars") : null);
  if (file && !existsSync(file)) throw new Error(`${file} is missing: the env file the Worker's settings come from.`);
  const fromFile = chosen ? parseEnvFile(readFileSync(chosen, "utf8")) : {};
  const out = {};
  for (const name of WORKER_VARS) {
    const value = env[name] ?? fromFile[name];
    if (value !== undefined && value !== "") out[name] = value;
  }
  return out;
}

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else found.push(full);
  }
  return found;
}

/**
 * The URL prefix the build was made for ("" or "/chow"), read off where it put its hashed files: `_next/` sits under
 * that prefix in the client directory. So the server never has to be told again what the build already decided.
 */
function builtBasePath(assetsDir) {
  const find = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === "_next") return dir;
      const deeper = depth < 3 ? find(path.join(dir, entry.name), depth + 1) : null;
      if (deeper) return deeper;
    }
    return null;
  };
  const parent = assetsDir && existsSync(assetsDir) ? find(assetsDir, 0) : null;
  const relative = parent ? path.relative(assetsDir, parent).split(path.sep).filter(Boolean).join("/") : "";
  return relative ? `/${relative}` : "";
}

/** What `npm run build` wrote: the Worker's modules and the config the Vite plugin made for it. */
export function readBuild(root = projectRoot) {
  const serverDir = path.join(root, "dist/server");
  const configPath = path.join(serverDir, "wrangler.json");
  if (!existsSync(configPath)) throw new Error("dist/server/wrangler.json is missing. Run npm run build first: it writes the Worker and its config.");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const main = path.join(serverDir, config.main);
  // The build asks for every .js and .mjs beside the entry as a module (`rules` in the config, `no_bundle`): the same
  // set here, the entry first.
  const files = walk(serverDir).filter((f) => /\.m?js$/.test(f) && f !== main);
  const modules = [main, ...files.sort()].map((file) => ({ type: "ESModule", path: file }));
  const d1 = (config.d1_databases ?? [])[0];
  if (!d1) throw new Error("The built Worker has no D1 binding: check d1 in .openai/hosting.json.");
  const buildId = existsSync(path.join(serverDir, "BUILD_ID")) ? readFileSync(path.join(serverDir, "BUILD_ID"), "utf8").trim() : null;
  const assetsDir = config.assets?.directory ? path.resolve(serverDir, config.assets.directory) : null;
  return {
    serverDir, modules, buildId, assetsDir,
    basePath: builtBasePath(assetsDir),
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags ?? [],
    d1: { binding: d1.binding, id: d1.database_id },
    crons: config.triggers?.crons ?? [],
  };
}

/**
 * Starts the built Worker. `dataDir` is where the database lives, laid out as `wrangler dev --persist-to` lays it out
 * (v3/d1/…), so a database made by either opens under the other. `port: 0` takes a free one. Resolves once it answers.
 */
export async function startWorker({ root = projectRoot, host = "127.0.0.1", port = 0, dataDir, bindings = {}, quiet = false } = {}) {
  if (!dataDir) throw new Error("startWorker needs dataDir: the directory the database is kept in.");
  const build = readBuild(root);
  const { Miniflare, Log, LogLevel } = await import("miniflare");
  const mf = new Miniflare({
    name: "chow",
    host, port,
    modules: build.modules,
    modulesRoot: build.serverDir,
    compatibilityDate: build.compatibilityDate,
    compatibilityFlags: build.compatibilityFlags,
    bindings,
    d1Databases: { [build.d1.binding]: build.d1.id },
    d1Persist: path.join(path.resolve(dataDir), "v3", "d1"),
    // Static files, as the build laid them out: the hashed bundles and whatever was in public/. The Worker sees the
    // same directory as `ASSETS`, which is where vinext looks for a public file under a base path.
    ...(build.assetsDir ? { assets: { directory: build.assetsDir, binding: "ASSETS", routerConfig: { has_user_worker: true }, assetConfig: {} } } : {}),
    // The request's `cf` object is a fixed placeholder: no lookup over the network as it starts.
    cf: false,
    log: new Log(quiet ? LogLevel.ERROR : LogLevel.WARN),
    // The Worker's own output (every failure is one JSON line, see app/lib/report.ts) goes out as it is.
    handleRuntimeStdio(stdout, stderr) {
      stdout.on("data", (chunk) => process.stdout.write(chunk));
      stderr.on("data", (chunk) => process.stderr.write(chunk));
    },
  });
  const url = await mf.ready;
  return { mf, build, url, db: await mf.getD1Database(build.d1.binding) };
}

/**
 * Applies the migrations in drizzle/ the database hasn't had, in drizzle/meta/_journal.json order, each in one
 * transaction with its row in `schema_migrations (tag, applied_at)`: a migration lands whole and recorded, or not at
 * all. `baseline` records without running, for a database migrated by hand before the table existed.
 */
export async function migrate(db, { root = projectRoot, baseline = false, dryRun = false, log = console.log } = {}) {
  const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8"));
  const tags = journal.entries.map((e) => e.tag);
  await db.prepare("CREATE TABLE IF NOT EXISTS schema_migrations (tag TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();
  const applied = new Set((await db.prepare("SELECT tag FROM schema_migrations").all()).results.map((r) => r.tag));
  const pending = tags.filter((t) => !applied.has(t));
  for (const tag of pending) {
    if (dryRun) { log(`would apply ${tag}`); continue; }
    const record = db.prepare("INSERT INTO schema_migrations (tag, applied_at) VALUES (?, ?)").bind(tag, Date.now());
    if (baseline) { await record.run(); log(`recorded ${tag}`); continue; }
    const file = path.join(root, "drizzle", `${tag}.sql`);
    if (!existsSync(file)) throw new Error(`drizzle/${tag}.sql is missing but the journal lists it.`);
    const statements = readFileSync(file, "utf8").split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
    await db.batch([...statements.map((s) => db.prepare(s)), record]);
    log(`applied ${tag}`);
  }
  return { latest: tags.at(-1) ?? null, applied: dryRun ? [] : pending, pending: dryRun ? pending : [] };
}
