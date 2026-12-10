import assert from "node:assert/strict";
import { call } from "./local-http.mjs";
const tag = crypto.randomUUID();
const email = `auth-${tag}@example.test`, password = tag.slice(0, 8);
const auth = (action, fields = {}, cookie = "", extra = {}) => call("/api/auth", { action, ...fields }, cookie, extra);
const signup = await auth("signup", { email: email.toUpperCase(), password });
assert.equal(signup.status, 200);
assert.ok(signup.data.recoveryCode);
assert.match(signup.headers.get("Set-Cookie"), /HttpOnly/);
assert.equal(signup.headers.get("Cache-Control"), "private, no-store");
let state = await call("/api/chow", null, signup.cookie);
assert.ok(state.data.user?.id.startsWith("email:"));
const userId = state.data.user.id;
assert.equal((await auth("signup", { email, password })).status, 409);
assert.equal((await auth("login", { email, password: "not the same password" })).status, 401);
assert.equal((await auth("login", { email: `missing-${tag}@example.test`, password })).status, 401);
const second = await auth("login", { email, password });
assert.equal(second.status, 200);
assert.notEqual(second.cookie, signup.cookie, "A login must issue a fresh session");
assert.equal((await call("/api/chow", null, second.cookie)).data.user.id, userId);

assert.equal((await auth("logout", {}, signup.cookie)).status, 200);
assert.equal((await call("/api/chow", null, signup.cookie)).data.user, null);
assert.equal((await call("/api/chow", { action: "profile.save" }, signup.cookie)).status, 401);
assert.equal((await call("/api/chow", null, second.cookie.replace(/.$/, "x"))).data.user, null);
const shortPassword = await auth("signup", { email: `short-${tag}@example.test`, password: "1234567" });
assert.equal(shortPassword.status, 422, JSON.stringify(shortPassword.data));

await call("/api/chow", { action: "profile.save", name: "Preserved household", color: "yolk", diners: [{ name: "Diner", diet: "" }] }, second.cookie);
const newPassword = crypto.randomUUID().slice(0, 8);
const recoveries = await Promise.all([1, 2].map(() => auth("recover", { email, password: newPassword, recoveryCode: signup.data.recoveryCode })));
assert.equal(recoveries.filter(x => x.status === 200).length, 1, "A recovery code can be consumed only once");
const recovered = recoveries.find(x => x.status === 200);
assert.ok(recovered.data.recoveryCode);
assert.notEqual(recovered.data.recoveryCode, signup.data.recoveryCode);
assert.equal((await call("/api/chow", null, second.cookie)).data.user, null, "Recovery revokes old sessions");
assert.equal((await call("/api/chow", null, recovered.cookie)).data.profile.name, "Preserved household");
assert.equal((await auth("login", { email, password })).status, 401);
assert.equal((await auth("login", { email, password: newPassword })).status, 200);
assert.equal((await auth("recover", { email, password, recoveryCode: signup.data.recoveryCode })).status, 401);

// A legacy identity alone no longer authorizes Chow API calls, and self-hosted the Worker drops the platform's identity
// headers at its door: only an edge that sets them itself may be trusted (TRUST_PLATFORM_HEADERS=1), never the visitor,
// so no account can be created over a legacy id by naming it (see app/lib/platform-headers.ts).
const legacyHeaders = { "oai-authenticated-user-id": `legacy-${tag}`, "oai-authenticated-user-email": `legacy-${tag}@example.test` };
assert.equal((await call("/api/chow", null, "", legacyHeaders)).data.user, null);
assert.equal((await call("/api/auth?legacy=1", null, "", legacyHeaders)).data.legacyName, null, "Visitor-written identity headers are dropped");
assert.equal((await auth("signup", { email: `no-proof-${tag}@example.test`, password, linkLegacy: true })).status, 401);
assert.equal((await auth("signup", { email: `moved-${tag}@example.test`, password, linkLegacy: true }, "", legacyHeaders)).status, 401, "Spoofed headers prove nothing");

// Forgot: the same answer whether or not the address has an account; the link itself arrives by email (see notify).
assert.equal((await auth("forgot", { email: `nobody-${tag}@example.test` })).status, 200);
assert.equal((await auth("forgot", { email })).status, 200);
assert.equal((await auth("reset", { token: "not.a.token", password: "a brand new password" })).status, 401);
// A second account for changing things with the password, so the first one's own sign-in limit isn't spent here.
const mail = `mail-${tag}@example.test`, mailPw = "a mail password " + tag;
const made = await auth("signup", { email: mail, password: mailPw });
assert.equal(made.status, 200);
const mailId = (await call("/api/chow", null, made.cookie)).data.user.id;
assert.equal((await auth("reset", { token: `${encodeURIComponent(mailId)}.${Date.now() + 60000}.${"0".repeat(64)}`, password: "a brand new password" })).status, 401, "a forged key opens nothing");
// Signed in, the password changes with the password: other devices out, this one in afresh.
const other = await auth("login", { email: mail, password: mailPw });
assert.equal((await auth("password", { current: "wrong " + tag, password: "a third password" }, made.cookie)).status, 401);
assert.equal((await auth("password", { current: mailPw, password: "short" }, made.cookie)).status, 422);
assert.equal((await auth("password", { current: mailPw, password: "a third password" })).status, 401, "signed in only");
const changed = await auth("password", { current: mailPw, password: "a third password" }, made.cookie);
assert.equal(changed.status, 200, JSON.stringify(changed.data));
assert.ok(changed.cookie && changed.cookie !== made.cookie, "a fresh session for this device");
assert.equal((await call("/api/chow", null, other.cookie)).data.user, null, "the other device is signed out");
assert.equal((await call("/api/chow", null, changed.cookie)).data.user.id, mailId);
assert.equal((await auth("login", { email: mail, password: mailPw })).status, 401);
// And the email, with the password: never one already in use, and the old address is told.
assert.equal((await auth("email", { password: "wrong " + tag, email: `fresh-${tag}@example.test` }, changed.cookie)).status, 401);
assert.equal((await auth("email", { password: "a third password", email }, changed.cookie)).status, 409, "in use by the first account");
assert.equal((await auth("email", { password: "a third password", email: mail }, changed.cookie)).status, 400, "already yours");
const moved = await auth("email", { password: "a third password", email: `fresh-${tag}@example.test` }, changed.cookie);
assert.equal(moved.status, 200, JSON.stringify(moved.data));
assert.equal(moved.data.email, `fresh-${tag}@example.test`);
assert.equal((await auth("login", { email: mail, password: "a third password" })).status, 401, "the old address no longer signs in");
assert.equal((await auth("login", { email: `fresh-${tag}@example.test`, password: "a third password" })).status, 200);

// Exercise the same email's throttle without weakening the password hasher.
const throttled = `limit-${tag}@example.test`;
for (let i = 0; i < 20; i++) {
  assert.equal((await auth("recover", { email: throttled, password, recoveryCode: "wrong" })).status, 401);
}
const limited = await auth("recover", { email: throttled, password, recoveryCode: "wrong" });
assert.equal(limited.status, 429); assert.equal(limited.headers.get("Retry-After"), "900");
// Sent all at once, wrong guesses are let in only up to the limit and the rest refused before anything is checked
// (they once all read the same count, and every one was checked).
const rushed = `rush-${tag}@example.test`;
const rush = await Promise.all(Array.from({ length: 60 }, () => auth("recover", { email: rushed, password, recoveryCode: "wrong" })));
assert.deepEqual([rush.filter(r => r.status === 401).length, rush.filter(r => r.status === 429).length], [20, 40], "exactly the email's twenty are checked");
// That address and that email used up their own allowance, and nobody else's.
assert.equal((await auth("login", { email: `elsewhere-${tag}@example.test`, password: "wrong" }, "", { "CF-Connecting-IP": "203.0.113.9" })).status, 401);
// Keep the foreign-Origin request last: Wrangler's local proxy reconnects after it.
const denied = await auth("login", { email, password }, "", { Origin: "https://other.example" });
assert.equal(denied.status, 403);
console.log("Auth integration passed: signup without verification, login, fresh sessions, logout, recovery replay/race protection, revocation, a reset link asked for and refused when forged, password and email changed with the password, spoofed identity headers dropped, CSRF and rate limiting.");
