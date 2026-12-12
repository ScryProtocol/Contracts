// Run only against the loopback built preview, like tests/integration.mjs. Usual weeks act on real dates from
// tomorrow, so this suite works from the server's London today; time passing is covered in tests/usual-week.test.mjs.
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

// Dates as the server sees them: usual weeks reach from tomorrow to the end of the third week after this one.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const plus = (date, n) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = date => (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
const monday = date => plus(date, -weekday(date));
const reach = plus(monday(today), 27);
const datesOf = night => Array.from({ length: 4 }, (_, i) => plus(monday(today), 7 * i + night)).filter(d => d > today && d <= reach);
const slot = (night, extra = {}) => ({ night, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 3, ...extra });

for (const who of ["cook", "couple", "sam", "kim"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-usual-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200, JSON.stringify(signup.data));
  cookies[who] = signup.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", {
    name: who === "couple" ? "Mo & Eli" : who, color: "matcha",
    diners: who === "couple" ? [{ name: "Mo", diet: "Private usual-week note" }, { name: "Eli", diet: "" }] : [{ name: who, diet: "" }],
  });
}
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs); the households
// covering weeks with paid spots below need nothing.
await givePlus(cookies.cook);
const { groupId } = await ok("cook", "group.create", {
  name: "Usual week supper", description: "Local test only", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Jo's kitchen", address: "Usual week secret address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
for (const who of ["couple", "sam", "kim"]) {
  await ok(who, "group.request", { groupId, message: "" });
  await ok("cook", "request.approve", { groupId, userId: ids[who] });
}
const groupFor = async who => (await ok(who)).groups.find(g => g.id === groupId);
const cooking = (g, who) => g.dinners.filter(d => d.cookId === ids[who]).map(d => d.date).sort();
const dinersOf = (g, who) => g.members.find(m => m.userId === ids[who]).diners.map(d => d.id);
const on = (g, date) => g.dinners.find(d => d.date === date);
let g = await groupFor("cook");
assert.deepEqual(g.dinners, [], "Nobody has a usual week yet, so nothing is planned for anyone");

// Two households racing for the same usual night: exactly one gets it, and each coming week has one cook.
for (const who of ["sam", "kim"]) {
  await ok(who, "venue.add", { groupId, name: `${who}'s kitchen`, address: `Private ${who} address`, area: "Camden", lat: 51.542, lng: -0.143, makeDefault: true });
}
const raceNight = weekday(plus(today, 3));
const race = await Promise.all(["sam", "kim"].map(who => api(who, "plan.save", { groupId, cook: slot(raceNight), join: null })));
assert.equal(race.filter(r => r.status === 200).length, 1, `One usual night per household: ${JSON.stringify(race.map(r => r.data))}`);
assert.match(race.find(r => r.status !== 200).data.error, /usual night|Someone else just updated/);
const winner = race[0].status === 200 ? "sam" : "kim";
g = await groupFor("cook");
assert.deepEqual(g.dinners.filter(d => weekday(d.date) === raceNight).map(d => [d.date, d.cookId]).sort(), datesOf(raceNight).map(d => [d, ids[winner]]));
await ok(winner, "plan.save", { groupId, cook: null, join: null });
assert.deepEqual(cooking(await groupFor("cook"), winner), [], "Stopping takes off nights nobody relies on");

// The cook's usual night: claimed every coming week at their cook location, no menu invented, the same on every reload.
const night = weekday(plus(today, 2));
const expected = datesOf(night);
await ok("cook", "plan.save", { groupId, cook: slot(night), join: null });
const loads = await Promise.all(["cook", "couple", "sam", "kim", "cook"].map(groupFor));
for (const view of loads) assert.deepEqual(cooking(view, "cook"), expected, "Concurrent reloads agree");
const planned = loads[0].dinners.filter(d => d.cookId === ids.cook);
assert.ok(planned.every(d => d.menu === "" && d.planned && d.venueId === loads[0].venues[0].id), "Claimed at the cook location, with the menu left to the cook");
assert.equal(new Set(loads.flatMap(v => v.dinners.map(d => d.id))).size, planned.length, "No night is ever duplicated");

// Joining automatically uses only cover a household already has.
const [first, second, third] = expected;
await ok("couple", "plan.save", { groupId, cook: null, join: { dinerIds: dinersOf(g, "couple"), mode: "table" } });
g = await groupFor("couple");
assert.ok(g.dinners.every(d => !d.rsvps[ids.couple]), "Not covered: booked nowhere");
assert.ok(!(g.owedTurns ?? []).some(t => t.userId === ids.couple), "No debt is created");
assert.ok(!Object.values(g.paidSpots).some(w => w[ids.couple]), "No payment is created");
await ok("couple", "week.cover", { groupId, week: monday(first), spots: 2, owed: 0 });
g = await groupFor("couple");
assert.deepEqual(on(g, first).rsvps[ids.couple], { mode: "table", dinerIds: dinersOf(g, "couple"), auto: true }, "Covered: booked as saved");

// The table is full (3 seats). Freeing seats, joining automatically and booking by hand all at once never overbook it.
for (const who of ["sam", "kim"]) await ok(who, "week.cover", { groupId, week: monday(first), spots: 1, owed: 0 });
const firstId = on(g, first).id;
const rush = await Promise.all([
  api("couple", "rsvp.set", { groupId, mealId: firstId, mode: "pickup", dinerIds: dinersOf(g, "couple") }),
  api("sam", "plan.save", { groupId, cook: null, join: { dinerIds: dinersOf(g, "sam"), mode: "table" } }),
  api("kim", "rsvp.set", { groupId, mealId: firstId, mode: "table", dinerIds: dinersOf(g, "kim") }),
]);
assert.deepEqual(rush.slice(0, 2).map(r => r.status), [200, 200], JSON.stringify(rush.map(r => r.data)));
assert.ok([200, 422].includes(rush[2].status), JSON.stringify(rush[2].data));
g = await groupFor("cook");
const seated = d => 1 + Object.values(d.rsvps).filter(r => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
assert.ok(seated(on(g, first)) <= on(g, first).seats, "Seats are never exceeded");
assert.deepEqual(on(g, first).rsvps[ids.couple], { mode: "pickup", dinerIds: dinersOf(g, "couple") }, "Their own change sticks and is no longer automatic");
// However the three land, two seats come free and Kim takes at most one, so Sam is booked, exactly as Sam chose.
assert.deepEqual(on(g, first).rsvps[ids.sam], { mode: "table", dinerIds: dinersOf(g, "sam"), auto: true });

// An explicit skip survives reloads and stays theirs.
await ok("couple", "rsvp.set", { groupId, mealId: firstId, mode: "skip", dinerIds: [] });
for (const who of ["sam", "couple"]) assert.deepEqual(on(await groupFor(who), first).rsvps[ids.couple], { mode: "skip", dinerIds: [] });

// Skipping a cooking week with someone booked: only after a fresh look, and then the cook is off it at once while the
// booking waits for a replacement cook. Reloads never put the cook back; only taking it over again, explicitly, does.
await ok("kim", "week.cover", { groupId, week: monday(second), spots: 1, owed: 0 });
await ok("kim", "rsvp.set", { groupId, mealId: on(await groupFor("kim"), second).id, mode: "pickup", dinerIds: dinersOf(g, "kim") });
const stale = await api("cook", "plan.skipWeek", { groupId, week: monday(second), skip: true });
assert.equal(stale.status, 422);
assert.match(stale.data.error, /Look again/);
await ok("cook", "plan.skipWeek", { groupId, week: monday(second), skip: true, release: true });
for (const who of ["kim", "cook"]) {
  const d = on(await groupFor(who), second);
  assert.deepEqual([d.cookId, d.replacing.from, d.rsvps[ids.kim]], ["", ids.cook, { mode: "pickup", dinerIds: dinersOf(g, "kim") }], "Kim keeps the plate, waiting for a replacement cook, across reloads");
}
await ok("cook", "plan.skipWeek", { groupId, week: monday(second), skip: false });
const waiting = on(await groupFor("kim"), second);
assert.deepEqual([waiting.id, waiting.cookId], [planned.find(d => d.date === second).id, ""], "Unskipping alone doesn't make them its cook again");
await ok("cook", "meal.accept", { groupId, id: waiting.id, asked: waiting.replacing.at, date: second, menu: "Back after all", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, ...slot(night) });
const retaken = on(await groupFor("kim"), second);
assert.deepEqual([retaken.id, retaken.cookId, retaken.rsvps[ids.kim]], [waiting.id, ids.cook, { mode: "pickup", dinerIds: dinersOf(g, "kim") }], "Taking it back keeps the same night and Kim's plate");

// A usual night and a claim by hand racing for one date: one dinner, one cook, and the other is told.
const contested = datesOf(raceNight)[0];
const [claim, saved] = await Promise.all([
  api("kim", "meal.save", { groupId, date: contested, menu: "Kim's curry", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }),
  api("sam", "plan.save", { groupId, cook: slot(raceNight), join: { dinerIds: dinersOf(g, "sam"), mode: "table" } }),
]);
assert.equal(saved.status, 200, JSON.stringify(saved.data));
g = await groupFor("sam");
assert.equal(g.dinners.filter(d => d.date === contested).length, 1, "Never two dinners on one night");
assert.equal(claim.status === 200, on(g, contested).cookId === ids.kim, "Whoever got there first cooks it");
if (claim.status !== 200) assert.match(claim.data.error, /already claimed/);

// A night whose claim would change a transfer someone marked isn't claimed; un-marking it lets the next load claim it.
const samDates = datesOf(raceNight);
const week = monday(samDates[1]);
await ok("sam", "plan.skipWeek", { groupId, week, skip: true });
g = await groupFor("sam");
const extra = Array.from({ length: 7 }, (_, i) => plus(week, i)).find(d => d > today && weekday(d) !== night && weekday(d) !== raceNight && !on(g, d));
await ok("sam", "meal.save", { groupId, date: extra, menu: "Sam's soup", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
await ok("couple", "week.cover", { groupId, week, spots: 2, owed: 0 });
// Penny-exact split: 2 * 2500 across 7 nights leaves 1429 cents for 2 dinners; the leftover penny goes to the week's first cook.
const firstInWeek = (await groupFor("sam")).dinners.filter(d => monday(d.date) === week).sort((a, b) => a.date.localeCompare(b.date))[0];
const share = Math.floor(2500 * 2 / 7) + (firstInWeek?.cookId === ids.sam ? 1 : 0);
await ok("couple", "payment.sent", { groupId, week, toUserId: ids.sam, cents: share, value: true });
await ok("sam", "plan.skipWeek", { groupId, week, skip: false });
assert.ok(!on(await groupFor("sam"), samDates[1]), "Claiming it would change the marked transfer");
await ok("couple", "payment.sent", { groupId, week, toUserId: ids.sam, cents: share, value: false });
const reloads = await Promise.all(["sam", "couple", "cook"].map(groupFor));
for (const view of reloads) assert.deepEqual(view.dinners.filter(d => d.date === samDates[1]).map(d => d.cookId), [ids.sam], "Claimed once by the next loads, however many");
assert.equal(new Set(reloads.map(v => on(v, samDates[1]).id)).size, 1);

// Stopping the usual night keeps every coming night somebody booked or that has a menu; the rest go.
const before = (await groupFor("cook")).dinners.filter(d => d.cookId === ids.cook && d.planned && d.date > today);
await ok("cook", "plan.save", { groupId, cook: null, join: null });
const after = await groupFor("cook");
for (const d of before) {
  const relied = !!d.menu || Object.entries(d.rsvps).some(([who, r]) => who !== ids.cook && r.mode !== "skip");
  const now = on(after, d.date);
  assert.equal(!!now && now.cookId === ids.cook, relied, `${d.date}: kept only if relied on`);
  if (now && now.cookId === ids.cook) assert.equal(now.planned, undefined);
}
assert.ok(before.some(d => d.date === third), "the test had a night to stop");

// Nothing of anyone's usual week reaches the public listing.
const publicState = JSON.stringify(await ok(null));
for (const secret of ['"plan"', "skipWeeks", "Private usual-week note", "Usual week secret address", planned[0].id]) assert.ok(!publicState.includes(secret), secret);
await ok("cook", "group.update", { groupId, listed: false });
await endPlus();
console.log("Usual weeks passed: repeating claims, concurrent reloads and saves, one cook per night, automatic joining on existing cover only, seats under contention, own answers and skips kept, skipped weeks, recorded transfers, stopping, privacy.");
