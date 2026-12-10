// The built Worker for the tests: on the test port (the one tests/local-http.mjs calls: CHOW_PORT, else 5174, decided in
// one place for both sides), and on a database of its own, made empty in a temporary directory and removed afterwards,
// so nothing a test does ever reaches a database anyone uses (CHOW_DATA keeps one somewhere on purpose). Its settings
// come from the environment alone, never from .dev.vars, and it refuses to start with a mail provider set: the tests
// make up addresses, and must never send to them. Nor with a live Stripe key: chow+ and chow host are on here with made-up
// settings that reach only a stand-in for Stripe on this machine (tests/local-http.mjs), unless a test-mode key is given.
//
//   npm run start:test                      # accounts are chow's own
//   FIREBASE_API_KEY=… FIREBASE_PROJECT_ID=… FIREBASE_AUTH_EMULATOR=http://127.0.0.1:9099 npm run start:test
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { port, origin, stripeTest } from "../tests/local-http.mjs";
import { vapidKeys } from "./vapid-keys.mjs";

if (process.env.RESEND_API_KEY) {
  console.error("RESEND_API_KEY is set. The test server never runs with a mail provider: unset it and start again.");
  process.exit(2);
}
if (process.env.STRIPE_SECRET_KEY && !/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY)) {
  console.error("STRIPE_SECRET_KEY is set and isn't a test-mode key. The test server never runs with a live one: unset it and start again.");
  process.exit(2);
}
const kept = process.env.CHOW_DATA;
const dataDir = kept || mkdtempSync(path.join(os.tmpdir(), "chow-test-"));
// Notifications on: a throwaway key pair each start (tests/push-integration.mjs plays the push service and the browser).
const vapid = process.env.VAPID_PUBLIC_KEY ? null : await vapidKeys();
const child = spawn(process.execPath, [fileURLToPath(new URL("./serve.mjs", import.meta.url)), "--port", port, "--data", dataDir, "--no-env-file", ...process.argv.slice(2)], {
  stdio: "inherit",
  // The sender's door needs a secret the tests know (tests/notify-integration.mjs); links want the app's address.
  env: {
    ...process.env, NOTIFY_SECRET: process.env.NOTIFY_SECRET || "ci-notify-secret", APP_ORIGIN: process.env.APP_ORIGIN || origin,
    ...(vapid ? { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: process.env.VAPID_SUBJECT || "mailto:tests@chow.example" } : {}),
    // chow+ and chow host on, against the stand-in: all five together, so a test-mode key of someone's own is never pointed at it.
    ...(process.env.STRIPE_SECRET_KEY ? {} : stripeTest),
  },
});
const tidy = () => { if (!kept) rmSync(dataDir, { recursive: true, force: true }); };
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => { tidy(); process.exit(code ?? (signal ? 0 : 1)); });
