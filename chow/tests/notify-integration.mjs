// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import { call, origin, appUrl } from "./local-http.mjs";

// Notices: saved with the change that causes them, sent by the sender as each account asked (logged here, with no
// email provider set), chat held back to arrive as one, nudges once a day, and email settings on the account.
// The sender's door needs the secret the Worker was started with (CHOW_NOTIFY_SECRET when it isn't start:test's own).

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
// The secret npm run start:test gives the Worker unless told another (scripts/start-test.mjs).
const secret = process.env.CHOW_NOTIFY_SECRET || "ci-notify-secret";
const send = async (bearer = secret) => {
  const res = await fetch(appUrl("/api/notices"), { method: "POST", headers: { Connection: "close", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) } });
  return { status: res.status, data: await res.json() };
};

for (const who of ["ann", "ben"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  await ok(who, "profile.save", { name: who, color: "yolk", diners: [{ name: who, diet: "" }] });
}
const { groupId } = await ok("ann", "group.create", {
  name: "Notice supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: false, accepting: true, maxDiners: 4, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
const inviteCode = (await ok("ann")).groups[0].inviteCode;
await ok("ben", "group.request", { groupId, inviteCode, message: "Hi", joiningRole: "cook" });
const benId = (await ok("ben")).user.id;

// The sender's door: a secret, or nothing.
const noSecret = await send("");
assert.ok(noSecret.status === 401 || noSecret.status === 503, `without a bearer: ${noSecret.status}`);
assert.equal((await send("wrong-" + tag)).status, noSecret.status === 503 ? 503 : 401);
const configured = noSecret.status !== 503 && !!secret;
if (!configured) console.log("notify: the Worker has no NOTIFY_SECRET (or CHOW_NOTIFY_SECRET isn't set here), so the sender itself isn't exercised.");

// Ann's request notice, Ben's approval notice: each logged by the sender once, as it stands.
let r = configured ? await send() : null;
if (r) { assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.provider, "log"); assert.ok(r.data.logged >= 1, `the request to join was sent: ${JSON.stringify(r.data)}`); }
await ok("ann", "request.approve", { groupId, userId: benId });
if (configured) {
  r = await send();
  assert.ok(r.data.logged >= 1, `the approval was sent: ${JSON.stringify(r.data)}`);
  r = await send();
  assert.equal(r.data.logged + r.data.sent, 0, "nothing is sent twice");
}

// Chat waits to arrive as one; a nudge goes once a day; email can be turned down to requests and bookings, or off.
await ok("ann", "chat.send", { groupId, text: "Soup on Monday?" });
if (configured) { r = await send(); assert.ok(r.data.waiting >= 1, `chat waits its turn: ${JSON.stringify(r.data)}`); }
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
await ok("ann", "meal.save", { groupId, date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: (await ok("ann")).groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
const mealId = (await ok("ann")).groups[0].dinners[0].id;
assert.equal((await chow("ben", "meal.remind", { groupId, mealId })).status, 403, "only the cook nudges");
const nudged = await ok("ann", "meal.remind", { groupId, mealId });
assert.equal(nudged.nudged, 1);
assert.equal((await chow("ann", "meal.remind", { groupId, mealId })).status, 429, "once a day");
assert.equal((await ok("ben")).user.notify, "all");
assert.equal((await call("/api/auth", { action: "notify", notify: "weekly" }, cookies.ben)).status, 422);
assert.equal((await call("/api/auth", { action: "notify", notify: "none" }, cookies.ben)).status, 200);
assert.equal((await ok("ben")).user.notify, "none");
if (configured) { r = await send(); assert.ok(r.data.skipped >= 1, `Ben asked for no email, so the nudge is skipped: ${JSON.stringify(r.data)}`); }
assert.equal((await call("/api/auth", { action: "notify", notify: "some" }, cookies.ben)).status, 200);
assert.equal((await ok("ben")).user.notify, "some");
assert.equal((await call("/api/auth", { action: "notify", notify: "all" })).status, 401, "signed in only");

// The link under every email: wrong key, nothing happens.
const bad = await fetch(appUrl(`/api/notices?prefs=1&u=${encodeURIComponent(benId)}&k=deadbeef`), { headers: { Connection: "close" } });
assert.equal(bad.status, 404);
assert.equal((await ok("ben")).user.notify, "some", "unchanged");
console.log(`Notify integration passed: the sender's door, ${configured ? "requests and approvals sent once, chat held back, a nudge skipped for an account that asked for none" : "sender not exercised here"}, nudges by the cook once a day, email settings on the account, and a wrong manage link doing nothing.`);
