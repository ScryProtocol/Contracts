// The tests for sign-in by Firebase (app/lib/firebase-auth.ts), against a stand-in for Firebase on this machine
// (tests/firebase/stub.mjs): never the real one. On a database of its own, in a temporary directory:
//   1. the built Worker with accounts of chow's own, as before Firebase: tests/firebase/before.mjs makes a few;
//   2. the same database under a Worker set up for Firebase: tests/firebase/sign-in.mjs signs up, is held back
//      from nothing for an email nobody confirmed, moves the accounts from before across, changes and deletes;
//   3. the sign-in sheet itself in a real browser, with Firebase's own SDK talking to the stand-in (tests/e2e/firebase.spec.ts).
// Needs the build (npm run build). CHOW_FB_PORT picks the port (5175); --no-browser skips step 3.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { projectRoot } from "./worker-host.mjs";
import { startFirebaseStub } from "../tests/firebase/stub.mjs";
import { BASE_PATH } from "../app/lib/base-path.ts";

const port = process.env.CHOW_FB_PORT || "5175";
const origin = `http://127.0.0.1:${port}`;
const dataDir = mkdtempSync(path.join(os.tmpdir(), "chow-firebase-"));
const seedFile = path.join(dataDir, "accounts-from-before.json");
const stub = await startFirebaseStub();
const testEnv = { ...process.env, CHOW_PORT: port, CHOW_FB_SEED: seedFile, CHOW_FB_STUB: stub.origin, CHOW_NOTIFY_SECRET: "fb-notify-secret" };

let server = null;
async function serve(firebase) {
  const env = {
    ...process.env, APP_ORIGIN: origin, NOTIFY_SECRET: "fb-notify-secret", KEY_SECRET: "a test secret for link keys",
    // Email "leaves" too, as far as the stand-in: a made-up key, posted to this machine and nowhere else.
    RESEND_API_KEY: "test-resend-key", NOTIFY_FROM: "chow <chow@example.test>", RESEND_URL: `${stub.origin}/__resend/emails`,
    ...(firebase ? { FIREBASE_API_KEY: "test-api-key", FIREBASE_PROJECT_ID: stub.projectId, FIREBASE_AUTH_EMULATOR: stub.origin } : {}),
  };
  for (const name of ["ANTHROPIC_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID", "STRIPE_URL", ...(firebase ? [] : ["FIREBASE_API_KEY", "FIREBASE_PROJECT_ID", "FIREBASE_AUTH_EMULATOR"])]) delete env[name];
  server = spawn(process.execPath, [path.join(projectRoot, "scripts/serve.mjs"), "--port", port, "--data", dataDir, "--no-env-file", "--no-cron"], { cwd: projectRoot, env, stdio: ["ignore", "inherit", "inherit"] });
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error("The server stopped as it started.");
    if (await fetch(`${origin}${BASE_PATH}/api/health`).then((r) => r.ok, () => false)) return;
    if (Date.now() > deadline) throw new Error(`No healthy server at ${origin} after a minute.`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const gone = new Promise((r) => server.once("exit", r));
  server.kill("SIGTERM");
  await gone;
}
// Never spawnSync: the stand-in for Firebase lives in this process, and has to answer while the tests run.
async function run(label, command, args) {
  console.log(`\n▶ ${label}`);
  const child = spawn(command, args, { cwd: projectRoot, env: testEnv, stdio: "inherit" });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  if (code !== 0) throw new Error(`${label} failed.`);
}

let failed = false;
try {
  await serve(false);
  await run("accounts from before Firebase", process.execPath, ["tests/firebase/before.mjs"]);
  await stop();
  await serve(true);
  await run("sign-in by Firebase, over HTTP", process.execPath, ["tests/firebase/sign-in.mjs"]);
  if (!process.argv.includes("--no-browser")) {
    await run("sign-in by Firebase, in a browser", process.execPath, [path.join(projectRoot, "node_modules/@playwright/test/cli.js"), "test", "--config", "playwright.firebase.config.ts"]);
  }
  console.log("\n✔ Firebase sign-in tests passed.");
} catch (error) {
  failed = true;
  console.error(`\n✖ ${error.message}`);
} finally {
  await stop();
  await stub.close();
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
