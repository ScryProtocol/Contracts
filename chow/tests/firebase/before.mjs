// Step 1 of scripts/firebase-tests.mjs: accounts made the old way, with passwords chow keeps, on a Worker with no
// Firebase set up. Step 2 (tests/firebase/sign-in.mjs) restarts it with Firebase and reads who they were from
// CHOW_FB_SEED, to see each of them still get in and keep what was theirs.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { call } from "../local-http.mjs";

const tag = crypto.randomUUID();
const accounts = {};
// old: signs in with its password; clash: Firebase already has its email, under another password; lost: forgot its
// password; code: resets with its recovery code; browser: signs in through the sheet itself, and taken: has someone try
// to sign up with its email there (tests/e2e/firebase.spec.ts).
for (const who of ["old", "clash", "lost", "code", "browser", "taken"]) {
  const email = `${who}-${tag}@example.test`, password = `A password from before ${who} ${tag}`;
  const made = await call("/api/auth", { action: "signup", email, password });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const saved = await call("/api/chow", { action: "profile.save", name: `${who} household`, color: "yolk", diners: [{ name: who, diet: "" }] }, made.cookie);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const state = await call("/api/chow", null, made.cookie);
  assert.equal(state.data.user.signIn, "password");
  assert.equal("confirm" in state.data.user, false, "nothing waits for an email to be confirmed");
  assert.deepEqual(state.data.auth, {}, "no Firebase here");
  accounts[who] = { email, password, id: state.data.user.id, recoveryCode: made.data.recoveryCode, cookie: made.cookie };
}
// Without Firebase set up, its door is shut.
assert.equal((await call("/api/auth", { action: "firebase", idToken: "x".repeat(40) })).status, 400);
writeFileSync(process.env.CHOW_FB_SEED, JSON.stringify({ tag, accounts }));
console.log("Before Firebase: six accounts with passwords of chow's own, each with a household.");
