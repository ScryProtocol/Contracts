// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import { call, origin, appUrl } from "./local-http.mjs";

const tag = crypto.randomUUID();
const cookies = {};
async function chow(who, action, fields = {}) {
  const headers = { Connection: "close", Cookie: cookies[who] };
  if (action) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const res = await fetch(appUrl("/api/chow"), { method: action ? "POST" : "GET", headers, ...(action ? { body: JSON.stringify({ action, ...fields }) } : {}) });
  return { status: res.status, data: await res.json() };
}
async function ok(who, action, fields) {
  const r = await chow(who, action, fields);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const password = "A local QA password " + tag;
for (const who of ["ann", "ben"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-${tag}@example.test`, password });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  await ok(who, "profile.save", { name: who, color: "yolk", diners: [{ name: who, diet: "Private note" }] });
}
const { groupId } = await ok("ann", "group.create", {
  name: "Account supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: false, accepting: true, maxDiners: 4, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
const inviteCode = (await ok("ann")).groups[0].inviteCode;
await ok("ben", "group.request", { groupId, inviteCode, message: "Hi" });
const benId = (await ok("ben")).user.id;
await ok("ann", "request.approve", { groupId, userId: benId });
// A second group Ben has only asked to join, and is still waiting on.
const { groupId: otherId } = await ok("ann", "group.create", {
  name: "Other supper", description: "", area: "Camden", color: "soda", eligibility: "mixed", contributionRule: "household",
  listed: false, accepting: true, maxDiners: 4, weeklyPrice: 0, currency: "GBP", nights: [3],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
const otherInvite = (await ok("ann")).groups.find(g => g.id === otherId).inviteCode;
await ok("ben", "group.request", { groupId: otherId, inviteCode: otherInvite, message: "Me too" });

// Export: only signed in, and only your own.
assert.equal((await call("/api/auth?export=1")).status, 401);
const exported = await call("/api/auth?export=1", undefined, cookies.ben);
assert.equal(exported.status, 200, JSON.stringify(exported.data));
assert.match(exported.headers.get("Content-Disposition"), /attachment; filename="chow-/);
assert.equal(exported.data.account.email, `ben-${tag}@example.test`);
assert.equal(exported.data.profile.name, "ben");
assert.equal(exported.data.groups.length, 1);
assert.equal(exported.data.groups[0].inviteCode, "", "a member's export never carries the invite code");
assert.deepEqual(exported.data.requests.map(r => [r.group, r.status, r.message]), [["Account supper", "accepted", "Hi"], ["Other supper", "pending", "Me too"]], "and carries every request they made, as it stands");
assert.deepEqual(exported.data.recipes, []);

// Deleting needs the right password, and the request from this site.
const del = (who, body, extra = {}) => fetch(appUrl("/api/auth"), { method: "DELETE", headers: { Connection: "close", "CF-Connecting-IP": "198.18.0.1", Cookie: cookies[who], "Content-Type": "application/json", Origin: origin, ...extra }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, data: await r.json(), cookie: r.headers.getSetCookie().join(";") }));
assert.equal((await del("ben", { password }, { Origin: "https://elsewhere.example" })).status, 403);
assert.equal((await del("ben", { password: "wrong " + tag })).status, 401);
assert.equal((await del("ben", {})).status, 422);
// A member leaves their groups on the way out; the owner of a group can't go until it's handed over or closed.
const gone = await del("ben", { password });
assert.equal(gone.status, 200, JSON.stringify(gone.data));
assert.match(gone.cookie, /Max-Age=0/);
assert.equal((await chow("ben")).data.user, null, "the session is gone");
const login = await call("/api/auth", { action: "login", email: `ben-${tag}@example.test`, password });
assert.equal(login.status, 401, "the account is gone");
const annNow = await ok("ann");
assert.ok(!annNow.groups.find(g => g.id === groupId).members.some(m => m.userId === benId), "Ben left the group on the way out");
assert.deepEqual(annNow.groups.find(g => g.id === otherId).requests.map(r => r.status), ["withdrawn"], "and his waiting request went with him");
await ok("ann", "group.close", { groupId: otherId });
const owner = await del("ann", { password });
assert.equal(owner.status, 409);
assert.match(owner.data.error, /You own Account supper/);
await ok("ann", "group.close", { groupId });
assert.equal((await ok("ann")).groups.length, 0, "closed groups leave the list");
assert.equal((await chow("ann", "chat.send", { groupId, text: "hello?" })).status, 410, "and takes no change");
assert.equal((await del("ann", { password })).status, 200);
console.log("Account integration passed: export of your own data, deletion with the password from this site only, leaving groups and withdrawing requests on the way out, owners held until they hand over or close, closed groups out of lists and read-only.");
