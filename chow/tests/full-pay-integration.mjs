// Disposable accounts against the local Worker only. Old saved agreements are covered in full-pay.test.mjs.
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

for (const who of ["host", "cook", "legacy", "couple"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-fullpay-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", {
    name: who === "couple" ? "Mo & Eli" : who, color: "soda",
    diners: who === "couple" ? [{ name: "Mo", diet: "" }, { name: "Eli", diet: "" }] : [{ name: who, diet: "" }],
  });
}
// £25 a week and four dinner nights, Tuesday to Friday: a weekly paid spot's share of one night is £6.25.
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs).
await givePlus(cookies.host);
const { groupId } = await ok("host", "group.create", {
  name: "Full-pay supper", description: "Local test only", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Host's kitchen", address: "Full-pay secret address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
for (const who of ["cook", "legacy", "couple"]) {
  await ok(who, "group.request", { groupId, message: "" });
  await ok("host", "request.approve", { groupId, userId: ids[who] });
}
const groupFor = async who => (await ok(who)).groups.find(g => g.id === groupId);
const dinersOf = (g, who) => g.members.find(m => m.userId === ids[who]).diners.map(d => d.id);
const on = (g, date) => g.dinners.find(d => d.date === date);
let g = await groupFor("host");
const venueId = g.venues[0].id;
const dinner = { groupId, venueId, menu: "Full-pay test", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };

// The reported case: the cook's Wednesday booking at the host's rides on cooking Thursday. Legacy's rides on cooking Friday.
const week = "2030-01-07", wed = "2030-01-09", thu = "2030-01-10", fri = "2030-01-11";
await ok("host", "meal.save", { ...dinner, date: wed });
await ok("cook", "meal.save", { ...dinner, date: thu });
await ok("legacy", "meal.save", { ...dinner, date: fri });
g = await groupFor("cook");
const wedId = on(g, wed).id, thuId = on(g, thu).id;
await ok("cook", "rsvp.set", { groupId, mealId: wedId, mode: "pickup", dinerIds: dinersOf(g, "cook") });
await ok("legacy", "rsvp.set", { groupId, mealId: wedId, mode: "pickup", dinerIds: dinersOf(g, "legacy") });

// Older clients cannot start a new whole-week payment to one cook. Refusals keep every booking and cooking turn.
const weekPay = { toUserId: ids.host, basis: "household", diners: 1, cents: 2500 };
const before = JSON.stringify(await groupFor("cook"));
for (const [action, fields] of [
  ["meal.remove", { groupId, mealId: thuId, replace: { week, weekPay } }],
  ["week.cover", { groupId, week, spots: 0, owed: 0, weekPay }],
  ["rsvp.set", { groupId, mealId: wedId, mode: "pickup", dinerIds: dinersOf(g, "cook"), weekPay }],
]) await refused("cook", action, fields, 409, /one of your own cooking nights/);
assert.equal(JSON.stringify(await groupFor("cook")), before);
// Ordinary shared spots still work and split the weekly price; they never create a whole-week payment to one cook.
// The couple needs nothing for a paid spot: the group's owner has chow host (see above).
await ok("couple", "week.cover", { groupId, week, spots: 1, owed: 0 });
await ok("couple", "rsvp.set", { groupId, mealId: wedId, mode: "pickup", dinerIds: [dinersOf(g, "couple")[0]] });
g = await groupFor("host");
assert.deepEqual(g.weekPays ?? [], []);
await ok("couple", "payment.sent", { groupId, week, toUserId: ids.host, cents: 625, value: true });
await ok("host", "payment.received", { groupId, week, fromUserId: ids.couple, cents: 625, value: true });
const publicState = JSON.stringify(await ok(null));
for (const secret of ["weekPays", "dinnerPays", wedId, "Full-pay secret address"]) assert.ok(!publicState.includes(secret), secret);
await endPlus();
console.log("Legacy weekly-payment HTTP checks passed: no new agreements, refused changes preserve bookings, ordinary shared spots and confirmations work, private dinner data stays private.");
