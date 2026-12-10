import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnvFile, projectRoot, workerBindings, WORKER_VARS } from "../scripts/worker-host.mjs";
import { linkKey, noPassword, secretHash, verifyPassword } from "../app/lib/auth-crypto.ts";

// How the server's settings reach the Worker (scripts/worker-host.mjs), and the keys made with one of them.

test("an env file is KEY=VALUE lines: comments, quotes and export are read as people write them", () => {
  assert.deepEqual(parseEnvFile(`# a comment\n\nAPP_ORIGIN=https://chow.eat\nexport KEY_SECRET="a b = c"\nNOTIFY_FROM='chow <chow@example.com>'\nEMPTY=\n  SPACED = x  \nnot a line\n=nothing\r\n`),
    { APP_ORIGIN: "https://chow.eat", KEY_SECRET: "a b = c", NOTIFY_FROM: "chow <chow@example.com>", EMPTY: "", SPACED: "x" });
});

test("only the settings chow knows reach the Worker; the environment wins over the file, and empty means unset", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chow-env-"));
  const file = path.join(dir, "chow.env");
  writeFileSync(file, "APP_ORIGIN=https://from-file.example\nKEY_SECRET=file-secret\nANTHROPIC_API_KEY=\nPATH=/not/passed\nAWS_SECRET_ACCESS_KEY=never\n");
  const got = workerBindings({ file, env: { APP_ORIGIN: "https://from-env.example", HOME: "/root", FIREBASE_PROJECT_ID: "p", RESEND_API_KEY: "" } });
  assert.deepEqual(got, { APP_ORIGIN: "https://from-env.example", KEY_SECRET: "file-secret", FIREBASE_PROJECT_ID: "p" });
  assert.ok(Object.keys(got).every((name) => WORKER_VARS.includes(name)));
  assert.deepEqual(workerBindings({ file: false, env: {} }), {}, "no file, when asked for none");
  assert.throws(() => workerBindings({ file: path.join(dir, "missing.env"), env: {} }), /is missing/);
});

test("notifications' three settings reach the Worker, from the file or the environment", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chow-env-"));
  const file = path.join(dir, "chow.env");
  writeFileSync(file, "VAPID_PUBLIC_KEY=BPublicKeyFromFile\nVAPID_PRIVATE_KEY=privateFromFile\nVAPID_SUBJECT=mailto:you@chow.example\n");
  assert.deepEqual(workerBindings({ file, env: { VAPID_SUBJECT: "https://chow.example" } }),
    { VAPID_PUBLIC_KEY: "BPublicKeyFromFile", VAPID_PRIVATE_KEY: "privateFromFile", VAPID_SUBJECT: "https://chow.example" });
  for (const name of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]) assert.ok(WORKER_VARS.includes(name), name);
});

test("the settings of chow+ and chow host reach the Worker, from the file or the environment, and nothing else of Stripe's does", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chow-env-"));
  const file = path.join(dir, "chow.env");
  writeFileSync(file, "STRIPE_SECRET_KEY=sk_live_fromFile\nSTRIPE_WEBHOOK_SECRET=whsec_fromFile\nSTRIPE_PLUS_PRICE_ID=price_plus_fromFile\nSTRIPE_PLUS_PLUS_PRICE_ID=price_plusplus_fromFile\nSTRIPE_PUBLISHABLE_KEY=pk_live_never\nSTRIPE_API_KEY=never\n");
  assert.deepEqual(workerBindings({ file, env: { STRIPE_PLUS_PLUS_PRICE_ID: "price_plusplus_fromEnv", STRIPE_URL: "http://127.0.0.1:5176", STRIPE_DEVICE_NAME: "never" } }),
    { STRIPE_SECRET_KEY: "sk_live_fromFile", STRIPE_WEBHOOK_SECRET: "whsec_fromFile", STRIPE_PLUS_PRICE_ID: "price_plus_fromFile", STRIPE_PLUS_PLUS_PRICE_ID: "price_plusplus_fromEnv", STRIPE_URL: "http://127.0.0.1:5176" });
  for (const name of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID", "STRIPE_URL"]) assert.ok(WORKER_VARS.includes(name), name);
  // The one price of the chow Plus there was before is no setting any more: left in a file, it goes nowhere.
  assert.ok(!WORKER_VARS.includes("STRIPE_PRICE_ID"));
  writeFileSync(file, "STRIPE_SECRET_KEY=sk_live_fromFile\nSTRIPE_WEBHOOK_SECRET=whsec_fromFile\nSTRIPE_PRICE_ID=price_fromFile\n");
  assert.deepEqual(workerBindings({ file, env: { STRIPE_PRICE_ID: "price_fromEnv" } }), { STRIPE_SECRET_KEY: "sk_live_fromFile", STRIPE_WEBHOOK_SECRET: "whsec_fromFile" });
});

test("the example settings file names all four of Stripe's settings, with a price each for chow+ and chow host and no secret in it", async () => {
  const { readFileSync } = await import("node:fs");
  const { plusMode, plusSettings } = await import("../app/lib/plus.ts");
  const example = parseEnvFile(readFileSync(path.join(projectRoot, "deploy/chow.env.example"), "utf8"));
  for (const name of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PLUS_PRICE_ID", "STRIPE_PLUS_PLUS_PRICE_ID"]) assert.ok(name in example, name);
  assert.ok(!("STRIPE_PRICE_ID" in example), "the one price there was is gone from it");
  assert.ok(Object.keys(example).filter((name) => name.startsWith("STRIPE_")).every((name) => WORKER_VARS.includes(name)), "and every one of Stripe's it names reaches the Worker");
  // The key and the webhook's signing secret are the deployment's own to fill in: the file in Git holds neither.
  assert.deepEqual([example.STRIPE_SECRET_KEY, example.STRIPE_WEBHOOK_SECRET], ["", ""]);
  assert.ok(!/\b(sk|rk)_(live|test)_|whsec_/.test(readFileSync(path.join(projectRoot, "deploy/chow.env.example"), "utf8")), "nor anything shaped like one, anywhere in it");
  // A price's id is no secret: the two are there, each a price of its own.
  assert.match(example.STRIPE_PLUS_PRICE_ID, /^price_\w+$/);
  assert.match(example.STRIPE_PLUS_PLUS_PRICE_ID, /^price_\w+$/);
  assert.notEqual(example.STRIPE_PLUS_PRICE_ID, example.STRIPE_PLUS_PLUS_PRICE_ID);
  // Copied as it is, nobody is offered either yet (the two secrets are missing); with them filled in, both are.
  assert.equal(plusMode(example), "incomplete");
  const filled = { ...example, STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_abc" };
  assert.deepEqual([plusMode(filled), plusSettings(filled).prices], ["test", { plus: example.STRIPE_PLUS_PRICE_ID, plusplus: example.STRIPE_PLUS_PLUS_PRICE_ID }]);
});

test("the test server's chow+ and chow host reach only the stand-in for Stripe on this machine, and it never starts with a live key", async () => {
  const { stripePort, stripeTest } = await import("./local-http.mjs");
  const { plusMode, plusSettings } = await import("../app/lib/plus.ts");
  assert.equal(plusMode(stripeTest), "test");
  assert.equal(plusSettings(stripeTest).stripe.base, `http://127.0.0.1:${stripePort}`, "the made-up key is a test-mode one, so the stand-in's address is believed");
  // A made-up price each, which the stand-in knows as its own two.
  const { stripeStandIn } = await import("./stripe-stub.mjs");
  assert.deepEqual(plusSettings(stripeTest).prices, { plus: stripeTest.STRIPE_PLUS_PRICE_ID, plusplus: stripeTest.STRIPE_PLUS_PLUS_PRICE_ID });
  assert.deepEqual(stripeStandIn().prices, plusSettings(stripeTest).prices);
  assert.notEqual(stripeTest.STRIPE_PLUS_PRICE_ID, stripeTest.STRIPE_PLUS_PLUS_PRICE_ID);
  assert.ok(Object.keys(stripeTest).every((name) => WORKER_VARS.includes(name)), "and every one of them reaches the Worker");
  // Refused before anything is started (with a test-mode key it would go on to serve, which needs the build).
  for (const key of ["sk_live_abc", "rk_live_abc", "not-a-stripe-key"]) {
    const run = spawnSync(process.execPath, ["scripts/start-test.mjs"], { cwd: projectRoot, env: { ...process.env, RESEND_API_KEY: "", STRIPE_SECRET_KEY: key }, encoding: "utf8", timeout: 30_000 });
    assert.equal(run.status, 2, key);
    assert.match(run.stderr, /STRIPE_SECRET_KEY is set and isn't a test-mode key/);
    assert.ok(!run.stderr.includes(key), "and the key is not repeated");
  }
});

test("npm run push:keys makes a pair the Worker accepts: an uncompressed P-256 point and its 32-byte scalar", async () => {
  const { vapidKeys } = await import("../scripts/vapid-keys.mjs");
  const { vapidSettings } = await import("../app/lib/web-push.ts");
  const one = await vapidKeys(), two = await vapidKeys();
  assert.match(one.publicKey, /^B[\w-]{86}$/);
  assert.match(one.privateKey, /^[\w-]{43}$/);
  assert.notEqual(one.privateKey, two.privateKey);
  assert.deepEqual(vapidSettings(one.publicKey, one.privateKey, "mailto:you@chow.example"), { ...one, subject: "mailto:you@chow.example" });
});

test("a link's key needs the deployment's secret: the accounts table alone no longer makes one", () => {
  const value = "email:abc:scrypt$16384$8$5$salt$hash";
  const keyed = linkKey("a long random secret", "calendar", value);
  assert.match(keyed, /^[a-f0-9]{64}$/);
  assert.notEqual(keyed, secretHash("calendar", value), "not what the table alone gives");
  assert.notEqual(keyed, linkKey("another secret", "calendar", value));
  assert.notEqual(keyed, linkKey("a long random secret", "notify", value), "one purpose's key opens no other");
  assert.equal(keyed, linkKey("a long random secret", "calendar", value));
  assert.equal(linkKey(undefined, "calendar", value), secretHash("calendar", value), "with no secret set, the plain hash, as before");
});

test("the stored hash of an account Firebase signs in matches no password, and no two are alike", async () => {
  const a = noPassword(), b = noPassword();
  assert.notEqual(a, b);
  assert.match(a, /^firebase\$[a-f0-9]{64}$/);
  for (const guess of ["", a, a.split("$")[1], "firebase"]) assert.equal(await verifyPassword(guess, a), false);
});
