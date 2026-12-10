// Run only against the loopback built preview, like tests/integration.mjs. Giving up a night that covers your own
// plates: refused plainly, kept in one change by owing or paying, only by the cook. Time passing is covered in
// tests/give-up-cover.test.mjs; the usual-week part here works from the server's London today.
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

for (const who of ["host", "cook", "couple"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-giveup-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", {
    name: who === "couple" ? "Mo & Eli" : who, color: "soda",
    diners: who === "couple" ? [{ name: "Mo", diet: "" }, { name: "Eli", diet: "" }] : [{ name: who, diet: "" }],
  });
}
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs).
await givePlus(cookies.host);
const { groupId } = await ok("host", "group.create", {
  name: "Give-up supper", description: "Local test only", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Host's kitchen", address: "Give-up secret address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
for (const who of ["cook", "couple"]) {
  await ok(who, "group.request", { groupId, message: "" });
  await ok("host", "request.approve", { groupId, userId: ids[who] });
}
const groupFor = async who => (await ok(who)).groups.find(g => g.id === groupId);
const dinersOf = (g, who) => g.members.find(m => m.userId === ids[who]).diners.map(d => d.id);
const on = (g, date) => g.dinners.find(d => d.date === date);
const mine = (g, who) => (g.owedTurns ?? []).filter(t => t.userId === ids[who]);
let g = await groupFor("host");
const venueId = g.venues[0].id;
const dinner = { groupId, venueId, menu: "Give-up test", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 };

// The reported deadlock: the cook's Wednesday booking rides on cooking Thursday.
const week = "2030-01-07", wed = "2030-01-09", thu = "2030-01-10", fri = "2030-01-11";
await ok("host", "meal.save", { ...dinner, date: wed });
await ok("cook", "meal.save", { ...dinner, date: thu });
g = await groupFor("cook");
const thuId = on(g, thu).id;
await ok("cook", "rsvp.set", { groupId, mealId: on(g, wed).id, mode: "pickup", dinerIds: dinersOf(g, "cook") });
await refused("cook", "meal.remove", { groupId, mealId: thuId }, 422, /existing booking/);
await refused("cook", "week.cover", { groupId, week, spots: 0, owed: 1 }, 422, /already cover/);

// Only the cook chooses, and nothing forged, malformed or stale gets through.
await refused("host", "meal.remove", { groupId, mealId: thuId, replace: { week, spots: 0, owed: 1 } }, 403, /Only the cook/);
await refused("host", "meal.remove", { groupId, mealId: thuId }, 422, /Only they can/);
for (const replace of [null, "owe", { week, spots: 0, owed: 1, userId: ids.host }, { week, spots: -1, owed: 1 }, { week, spots: 0, owed: 1.5 }]) {
  await refused("cook", "meal.remove", { groupId, mealId: thuId, replace }, 422);
}
await refused("cook", "meal.remove", { groupId, mealId: thuId, replace: { week: "2030-01-14", spots: 0, owed: 1 } }, 422, /week of the night/);
await refused("cook", "meal.remove", { groupId, mealId: thuId, replace: { week, spots: 1, owed: 1 } }, 422, /take a spot or owe a night/);
await refused("cook", "meal.remove", { groupId, mealId: thuId, replace: { week, spots: 2, owed: 0 } }, 409, /changed since you looked/);
g = await groupFor("cook");
assert.ok(on(g, thu), "Thursday is still there");
assert.deepEqual([mine(g, "cook"), g.paidSpots[week]?.[ids.cook] ?? 0], [[], 0], "Refused attempts leave no debt or payment behind");

// One atomic change, sent twice at once: exactly one gives Thursday up and owes one night; the booking stays. The cook
// is off Thursday at once, and it waits for a replacement cook.
const owe = { week, spots: 0, owed: 1 };
const twice = await Promise.all([1, 2].map(() => api("cook", "meal.remove", { groupId, mealId: thuId, replace: owe })));
assert.deepEqual(twice.map(r => r.status).sort(), [200, 409], JSON.stringify(twice.map(r => r.data)));
g = await groupFor("host");
assert.deepEqual([on(g, thu).id, on(g, thu).cookId, on(g, thu).replacing.from], [thuId, "", ids.cook], "Thursday waits for a replacement cook");
assert.deepEqual(on(g, wed).rsvps[ids.cook], { mode: "pickup", dinerIds: dinersOf(g, "cook") }, "Their booking is kept as it was");
assert.deepEqual(mine(g, "cook").map(t => [t.week, t.status, t.toUserId]), [[week, "pending", ids.host]], "One owed night, to the cook of their Wednesday");
assert.equal(g.paidSpots[week]?.[ids.cook] ?? 0, 0, "Nothing paid");
await refused("cook", "meal.remove", { groupId, mealId: thuId, replace: owe }, 409, /already given this up/);

// Paying instead: a couple keeps both plates with two paid spots. Someone taking the night over can't choose for them.
// Paid spots run on the owner's chow host (see above): the couple needs nothing for theirs, as owing a night never did.
await ok("couple", "meal.save", { ...dinner, date: fri });
g = await groupFor("couple");
const friId = on(g, fri).id;
await ok("couple", "rsvp.set", { groupId, mealId: on(g, wed).id, mode: "table", dinerIds: dinersOf(g, "couple") });
await ok("couple", "meal.swap", { groupId, mealId: friId, requested: true });
await refused("cook", "meal.take", { groupId, mealId: friId, replace: { week, spots: 2, owed: 0 } }, 403, /Only the cook/);
await refused("cook", "meal.take", { groupId, mealId: friId }, 422, /taken over yet/);
await refused("couple", "meal.remove", { groupId, mealId: friId, replace: { week, spots: 0, owed: 2 } }, 409, /changed since you looked/);
await ok("couple", "meal.remove", { groupId, mealId: friId, replace: { week, spots: 2, owed: 0 } });
g = await groupFor("couple");
assert.deepEqual([on(g, fri).cookId, on(g, fri).replacing.from], ["", ids.couple]);
assert.deepEqual(on(g, wed).rsvps[ids.couple], { mode: "table", dinerIds: dinersOf(g, "couple") });
assert.deepEqual([g.paidSpots[week][ids.couple], mine(g, "couple")], [2, []]);

// Skipping a week of a usual night: the same choice, on real coming dates. Next week is wholly ahead and in reach.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const plus = (date, n) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = date => plus(date, -((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7));
const next = plus(monday(today), 7), nextTue = plus(next, 1), nextThu = plus(next, 3);
await ok("cook", "venue.add", { groupId, name: "Cook's kitchen", address: "Private cook address", area: "Camden", lat: 51.542, lng: -0.143, makeDefault: true });
await ok("cook", "plan.save", { groupId, cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
await ok("host", "meal.save", { ...dinner, date: nextTue });
g = await groupFor("cook");
assert.equal(on(g, nextThu)?.cookId, ids.cook, "Their usual Thursday is claimed");
await ok("cook", "rsvp.set", { groupId, mealId: on(g, nextTue).id, mode: "pickup", dinerIds: dinersOf(g, "cook") });
await refused("cook", "plan.skipWeek", { groupId, week: next, skip: true }, 422, /existing booking/);
await refused("cook", "plan.skipWeek", { groupId, week: next, skip: true, replace: { week: plus(next, 7), spots: 0, owed: 1 } }, 422, /week of the night/);
await ok("cook", "plan.skipWeek", { groupId, week: next, skip: true, replace: { week: next, spots: 0, owed: 1 } });
for (const view of await Promise.all(["cook", "host", "cook"].map(groupFor))) {
  assert.ok(!on(view, nextThu), "Skipped, and not claimed again on reload");
  assert.deepEqual(on(view, nextTue).rsvps[ids.cook], { mode: "pickup", dinerIds: dinersOf(view, "cook") });
  assert.deepEqual(mine(view, "cook").filter(t => t.week === next).map(t => t.toUserId), [ids.host]);
}

// Anyone in the group can take a night given up over, explicitly: two at once, and exactly one becomes its cook.
g = await groupFor("host");
const taking = { ...dinner, id: thuId, date: thu, asked: on(g, thu).replacing.at };
const accepts = await Promise.all(["host", "couple"].map(who => api(who, "meal.accept", taking)));
assert.deepEqual(accepts.map(r => r.status).sort(), [200, 409], JSON.stringify(accepts.map(r => r.data)));
assert.match(accepts.find(r => r.status === 409).data.error, /isn’t waiting for a replacement cook/);
g = await groupFor("cook");
assert.equal(on(g, thu).cookId, ids[accepts[0].status === 200 ? "host" : "couple"]);
assert.equal(on(g, thu).replacing, undefined);

await ok("host", "group.update", { groupId, listed: false });
await endPlus();
console.log("Give-up cover passed: the reported deadlock, owing or paying in one change, couples, cook-only consent, forged, malformed, stale and repeated requests, takeovers, skipping a usual week, a replacement cook taking over once.");
