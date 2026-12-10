// Run only against the loopback built preview, like tests/integration.mjs. Calling in an owed night through the real
// route and storage: every call-in action is routed and checked, malformed, forged and unknown ones are refused, only
// the cook a night is owed to may ask and only on a dinner they cook, hosts and outsiders can't stand in, refused
// attempts save nothing, and nothing reaches public listings. A night can only be called in once its own dinner has
// happened, and the server clock can't be moved, so asking for real, accepting, the handover, the cover it keeps,
// racing answers and making the night up live in tests/call-in.test.mjs.
import assert from "node:assert/strict";
import { origin, call, appUrl } from "./local-http.mjs";
import { endPlus, givePlus } from "./plus-http.mjs";

const tag = crypto.randomUUID();
const ids = {}, cookies = {};
async function api(who, action, fields = {}) {
  const headers = { Connection: "close" };
  if (who) headers.Cookie = cookies[who];
  if (action) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const res = await fetch(appUrl("/api/chow"), { method: action ? "POST" : "GET", headers, ...(action ? { body: JSON.stringify({ action, ...fields }) } : {}) });
  const body = await res.text();
  assert.ok(res.headers.get("Content-Type")?.includes("json"), `${who}/${action || "GET"}: ${res.status} ${body}`);
  return { status: res.status, data: JSON.parse(body) };
}
async function ok(who, action, fields) {
  const result = await api(who, action, fields);
  assert.equal(result.status, 200, `${who}/${action || "GET"}: ${JSON.stringify(result.data)}`);
  return result.data;
}
async function refused(who, action, fields, status, pattern) {
  const result = await api(who, action, fields);
  assert.equal(result.status, status, `${who}/${action}: ${JSON.stringify(result.data)}`);
  if (pattern) assert.match(result.data.error, pattern);
}

for (const who of ["sam", "alex", "bo", "stranger"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-callin-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", { name: who, color: "soda", diners: [{ name: who, diet: "" }] });
}
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs).
await givePlus(cookies.sam);
const { groupId } = await ok("sam", "group.create", {
  name: "Call-in supper", description: "Local test only", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Sam's kitchen", address: "Call-in secret address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
for (const who of ["alex", "bo"]) {
  await ok(who, "group.request", { groupId, message: "" });
  await ok("sam", "request.approve", { groupId, userId: ids[who] });
}
const groupFor = async who => (await ok(who)).groups.find(g => g.id === groupId);
const dinersOf = (g, who) => g.members.find(m => m.userId === ids[who]).diners.map(d => d.id);
const on = (g, date) => g.dinners.find(d => d.date === date);
let g = await groupFor("sam");
const dinner = { groupId, venueId: g.venues[0].id, menu: "Call-in test", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };

// Alex owes Sam a night for the week of 7 January, having booked Sam's Tuesday. The week after, Sam cooks Thursday with
// Bo booked at the table, and Bo cooks Wednesday. Bo is a host.
const week = "2030-01-07", tue = "2030-01-08", wed = "2030-01-16", thu = "2030-01-17";
await ok("alex", "venue.add", { groupId, name: "Alex's kitchen", address: "Alex's private call-in address", area: "Camden", lat: 51.542, lng: -0.143, makeDefault: true });
await ok("sam", "meal.save", { ...dinner, date: tue });
await ok("alex", "week.cover", { groupId, week, spots: 0, owed: 1 });
g = await groupFor("alex");
await ok("alex", "rsvp.set", { groupId, mealId: on(g, tue).id, mode: "pickup", dinerIds: dinersOf(g, "alex") });
await ok("sam", "meal.save", { ...dinner, date: thu });
await ok("bo", "meal.save", { ...dinner, date: wed });
g = await groupFor("bo");
await ok("bo", "rsvp.set", { groupId, mealId: on(g, thu).id, mode: "table", dinerIds: dinersOf(g, "bo") });
await ok("sam", "member.role", { groupId, userId: ids.bo, role: "host" });
g = await groupFor("sam");
const turn = g.owedTurns.find(t => t.userId === ids.alex);
assert.deepEqual([turn.toUserId, turn.status], [ids.sam, "pending"], "The night is owed to Sam, named when Alex booked Sam's Tuesday");
const thuId = on(g, thu).id, wedId = on(g, wed).id;
const before = JSON.stringify([on(g, thu), g.owedTurns]);

// Every call-in action reaches the server's rules: malformed, forged and unknown requests are refused.
await refused("sam", "call.ask", { groupId }, 422);
await refused("sam", "call.ask", { groupId, turnId: turn.id, mealId: 7 }, 422);
await refused("sam", "call.ask", { groupId, turnId: "forged", mealId: thuId }, 404, /wasn’t found/);
await refused("sam", "call.ask", { groupId, turnId: turn.id, mealId: "forged" }, 404, /not found/);
for (const action of ["call.accept", "call.decline", "call.cancel"]) {
  await refused("alex", action, { groupId }, 422);
  await refused("alex", action, { groupId, callId: 7 }, 422);
  await refused("alex", action, { groupId, callId: "forged" }, 404, /isn’t there any more/);
  await refused("stranger", action, { groupId, callId: "forged" }, 403, /accepted members/);
}
await refused("stranger", "call.ask", { groupId, turnId: turn.id, mealId: thuId }, 403, /accepted members/);

// Only the cook the night is owed to asks, and only on a dinner they cook: never the debtor, never a host for them.
await refused("alex", "call.ask", { groupId, turnId: turn.id, mealId: thuId }, 403, /Only the cook this night is owed to/);
await refused("bo", "call.ask", { groupId, turnId: turn.id, mealId: wedId }, 403, /Only the cook this night is owed to/);
await refused("sam", "call.ask", { groupId, turnId: turn.id, mealId: wedId }, 403, /your own cooking nights/);

// Not Sam's to call in until Tuesday has happened: refused with that reason, sent twice at once.
const twice = await Promise.all([1, 2].map(() => api("sam", "call.ask", { groupId, turnId: turn.id, mealId: thuId })));
assert.deepEqual(twice.map(r => r.status), [422, 422], JSON.stringify(twice.map(r => r.data)));
for (const r of twice) assert.match(r.data.error, /once their dinner with you that week has happened/);

// Nothing refused was saved: Sam still cooks Thursday with Bo booked, Alex's night is as it was, no call-in list appears.
for (const who of ["sam", "alex", "bo"]) {
  const view = await groupFor(who);
  assert.equal("callIns" in view, false, `${who} sees no call-in`);
  assert.equal(JSON.stringify([on(view, thu), view.owedTurns]), before, `${who} sees Thursday and the owed night unchanged`);
}
// Marking it made up waits for its dinner, and an older screen's free return dinner is refused outright.
const early = await api("sam", "turn.confirm", { groupId, turnId: turn.id });
assert.equal(early.status, 422);
assert.match(early.data.error, /happened/);
const notFree = await api("sam", "rsvp.set", { groupId, mealId: wedId, mode: "pickup", dinerIds: dinersOf(g, "sam"), owedBack: true });
assert.equal(notFree.status, 409);
assert.match(notFree.data.error, /no longer makes a dinner free/);
// Accepting with a new location, for a request that isn't there or by someone who isn't a member, adds no location.
const somewhere = { name: "Somewhere", address: "1 Road", area: "Camden", lat: 51.5, lng: -0.1 };
for (const venue of [somewhere, { ...somewhere, address: "" }]) await refused("alex", "call.accept", { groupId, callId: "forged", venue }, 404, /isn’t there any more/);
await refused("stranger", "call.accept", { groupId, callId: "forged", venue: somewhere }, 403, /accepted members/);
assert.equal((await groupFor("sam")).venues.length, 2, "Sam's kitchen and Alex's: nothing added");

// None of it reaches the public listing.
const publicState = JSON.stringify(await ok(null));
for (const secret of ["callIns", "owedTurns", thuId, "Alex's private call-in address", "Call-in secret address"]) assert.ok(!publicState.includes(secret), secret);
await ok("sam", "group.update", { groupId, listed: false });
await endPlus();
console.log("Call-in passed over HTTP: routing, malformed, forged and unknown requests, creditor-only asking on their own dinners, no host or outsider standing in, not before the night is Sam's, concurrent refusals saving nothing, no free return dinners, no stray locations, privacy.");
