// The server: the built Worker on loopback, for nginx to stand in front of (see README, "Running it").
//
//   node scripts/serve.mjs                      # 127.0.0.1:8787, the database under .wrangler/state, settings from .dev.vars
//   node scripts/serve.mjs --port 8792 --data /var/lib/chow --env-file /etc/chow/chow.env
//
// Flags, or the same in the environment: --port (CHOW_PORT), --host (CHOW_HOST), --data (CHOW_DATA), --env-file
// (CHOW_ENV_FILE; --no-env-file reads none, not even .dev.vars). --no-migrate leaves the schema alone, --no-cron
// leaves the notice sender to someone else.
//
// What it does that a bare Worker would have a platform do for it:
//   - applies the migrations the database hasn't had before the first request is served (scripts/worker-host.mjs);
//   - runs the Worker's cron trigger every five minutes, which sends the waiting notices (build/sites-worker.ts);
//   - asks its own /api/health over the real socket every half minute, and exits when the runtime has stopped
//     answering, so the service manager starts a fresh one (Restart=always in deploy/chow.service).
import path from "node:path";
import { migrate, projectRoot, startWorker, workerBindings } from "./worker-host.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };

const host = option("--host", process.env.CHOW_HOST || "127.0.0.1");
const port = Number(option("--port", process.env.CHOW_PORT || "8787"));
const dataDir = path.resolve(projectRoot, option("--data", process.env.CHOW_DATA || ".wrangler/state"));
const envFile = option("--env-file", process.env.CHOW_ENV_FILE || undefined);
const say = (event, more = {}) => console.log(JSON.stringify({ level: "info", where: "serve", event, ...more }));
const fail = (event, more = {}) => console.error(JSON.stringify({ level: "error", where: "serve", event, ...more }));

if (!Number.isInteger(port) || port < 1 || port > 65535) { fail("bad-port", { port: option("--port", process.env.CHOW_PORT) }); process.exit(2); }

const bindings = workerBindings({ file: flag("--no-env-file") ? false : envFile ? path.resolve(envFile) : undefined });
const { mf, build, url, db } = await startWorker({ host, port, dataDir, bindings });

let stopping = false;
const timers = [];
async function stop(code, why) {
  if (stopping) return;
  stopping = true;
  for (const t of timers) clearInterval(t);
  say("stopping", { why });
  // A runtime that has hung may never finish disposing: don't wait on it for long.
  await Promise.race([mf.dispose().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
  process.exit(code);
}
process.on("SIGTERM", () => void stop(0, "SIGTERM"));
process.on("SIGINT", () => void stop(0, "SIGINT"));

if (!flag("--no-migrate")) {
  try {
    const done = await migrate(db, { log: (line) => say("migration", { line }) });
    say("schema", { latest: done.latest, applied: done.applied.length });
  } catch (error) {
    fail("migration-failed", { error: String(error?.message ?? error) });
    await stop(1, "migration failed");
  }
}

// The names of the settings that are set, never their values.
say("listening", { url: url.href + build.basePath.slice(1), build: build.buildId, data: dataDir, settings: Object.keys(bindings).sort() });

// The Worker's cron trigger. Cloudflare would fire it; here a timer does, on the five-minute marks.
if (!flag("--no-cron") && build.crons.length) {
  const tick = async () => {
    if (stopping) return;
    try {
      const worker = await mf.getWorker();
      const result = await worker.scheduled({ cron: build.crons[0] });
      if (result?.outcome && result.outcome !== "ok") fail("cron", { outcome: result.outcome });
    } catch (error) {
      fail("cron", { error: String(error?.message ?? error) });
    }
  };
  const FIVE_MINUTES = 5 * 60 * 1000;
  setTimeout(() => { void tick(); timers.push(setInterval(() => void tick(), FIVE_MINUTES)); }, FIVE_MINUTES - (Date.now() % FIVE_MINUTES));
}

// The watchdog. workerd can stop answering while this process lives on, which no service manager can see from
// outside; three checks in a row with no answer at all, and this process ends so a fresh one is started. An answer of
// any status counts as alive: a 503 from /api/health is the database's trouble, and a restart would not mend it.
const healthUrl = new URL(`${build.basePath}/api/health`, url).href;
let silent = 0;
timers.push(setInterval(async () => {
  if (stopping) return;
  try {
    const res = await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) });
    await res.arrayBuffer();
    if (!res.ok) fail("unhealthy", { status: res.status });
    silent = 0;
  } catch (error) {
    silent += 1;
    fail("no-answer", { times: silent, error: String(error?.message ?? error) });
    if (silent >= 3) await stop(1, "the runtime stopped answering");
  }
}, 30_000));
