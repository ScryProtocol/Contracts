// Runs every HTTP integration test in tests/ against the built Worker on the test port (npm run start:test), one after
// another: they share one database, and some lean on rate limits that running them at once would trip. Waits up to a
// minute for GET /api/health to answer first, so it can start right after the server.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";
import { origin, appUrl } from "../tests/local-http.mjs";

const deadline = Date.now() + 60_000;
for (;;) {
  const ok = await fetch(appUrl("/api/health")).then((r) => r.ok, () => false);
  if (ok) break;
  if (Date.now() > deadline) { console.error(`No healthy server at ${origin}. Start one with npm run start:test.`); process.exit(1); }
  await new Promise((r) => setTimeout(r, 1000));
}
const files = readdirSync(path.join(projectRoot, "tests")).filter((f) => f === "integration.mjs" || f.endsWith("-integration.mjs")).sort();
for (const file of files) {
  console.log(`\n▶ ${file}`);
  const run = spawnSync(process.execPath, [path.join("tests", file)], { cwd: projectRoot, stdio: "inherit" });
  if (run.status !== 0) { console.error(`✖ ${file} failed.`); process.exit(run.status ?? 1); }
}
console.log(`\n✔ ${files.length} integration tests passed against ${origin}.`);
