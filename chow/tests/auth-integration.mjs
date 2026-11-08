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

// Exercise the same email's throttle without weakening the password hasher.
const throttled = `limit-${tag}@example.test`;
for (let i = 0; i < 20; i++) {
  assert.equal((await auth("recover", { email: throttled, password, recoveryCode: "wrong" })).status, 401);
}
const limited = await auth("recover", { email: throttled, password, recoveryCode: "wrong" });
assert.equal(limited.status, 429); assert.equal(limited.headers.get("Retry-After"), "900");
// Keep the foreign-Origin request last: Wrangler's local proxy reconnects after it.
const denied = await auth("login", { email, password }, "", { Origin: "https://other.example" });
assert.equal(denied.status, 403);
console.log("Auth integration passed: signup without verification, login, fresh sessions, logout, recovery replay/race protection, revocation, spoofed identity headers dropped, CSRF and rate limiting.");
