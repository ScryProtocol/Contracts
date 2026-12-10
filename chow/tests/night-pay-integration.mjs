// Disposable accounts and loopback storage only. Run against the built local Worker.
import assert from "node:assert/strict";
import { call } from "./local-http.mjs";
import { endPlus, givePlus } from "./plus-http.mjs";
import { cookCredit, coverage, ledger } from "../app/lib/domain.ts";

const tag = crypto.randomUUID(), cookies = {}, ids = {};
async function api(who, action, fields = {}) {
  return call("/api/chow", action ? { action, ...fields } : null, cookies[who]);
}
async function ok(who, action, fields) {
  const r = await api(who, action, fields);
  assert.equal(r.status, 200, `${who}/${action ?? "GET"}: ${JSON.stringify(r.data)}`);
  return r.data;
}
async function no(who, action, fields, status) {
  const r = await api(who, action, fields);
  assert.equal(r.status, status, `${who}/${action}: ${JSON.stringify(r.data)}`);
}
for (const who of ["sam", "alex", "bo", "outsider"]) {
  const r = await call("/api/auth", { action: "signup", email: `night-pay-${who}-${tag}@example.test`, password: "Disposable local night QA " + tag });
  assert.equal(r.status, 200);
  cookies[who] = r.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", { name: who, color: "soda", diners: [{ name: who, diet: "" }] });
}
// A group with a price on its spots runs on its owner's chow host on the test server (tests/plus-http.mjs).
await givePlus(cookies.sam);
const { groupId } = await ok("sam", "group.create", {
  name: "Local paid cover API", description: "Disposable QA", area: "Camden", color: "yolk",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Test kitchen", address: "Synthetic local-only address", area: "Camden", lat: 51.54, lng: -0.14 },
});
for (const who of ["alex", "bo"]) {
  await ok(who, "group.request", { groupId, joiningRole: "cook", message: "Local QA" });
  await ok("sam", "request.approve", { groupId, userId: ids[who] });
  await ok(who, "venue.add", { groupId, name: `${who} kitchen`, address: `Synthetic ${who} location`, area: "Camden", lat: 51.55, lng: -0.15, makeDefault: true });
}
const group = async who => (await ok(who)).groups.find(g => g.id === groupId);
let g = await group("sam");
const week = "2030-01-07", mon = week, tue = "2030-01-08", wed = "2030-01-09";
const dinner = { groupId, venueId: g.venues[0].id, menu: "Test dinner", ingredients: "Beans", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 8 };
await ok("sam", "meal.save", { ...dinner, date: mon });
await ok("bo", "meal.save", { ...dinner, date: wed });
g = await group("sam");
const mealId = g.dinners.find(d => d.date === mon).id;
const boDiners = g.members.find(m => m.userId === ids.bo).diners.map(d => d.id);
const alexDiners = g.members.find(m => m.userId === ids.alex).diners.map(d => d.id);
// A member who chose Cook may join before choosing a cooking night. Joining creates no payment or owed night.
assert.equal(cookCredit(g, ids.alex, week), 0);
await ok("alex", "rsvp.set", { groupId, mealId, mode: "table", dinerIds: alexDiners });
g = await group("alex");
assert.equal(g.dinners.find(d => d.id === mealId).rsvps[ids.alex].mode, "table");
assert.equal(ledger(g, week).length, 0);
assert.deepEqual(g.owedTurns ?? [], []);
await ok("alex", "rsvp.set", { groupId, mealId, mode: "skip", dinerIds: [] });
await ok("bo", "rsvp.set", { groupId, mealId, mode: "table", dinerIds: boDiners });
await no("sam", "night.ask", { groupId, mealId, toUserId: ids.alex, cents: 2400 }, 409);
await ok("sam", "night.ask", { groupId, mealId, toUserId: ids.alex, cents: 2500 });
g = await group("sam");
let offer = g.nightPays.find(p => p.mealId === mealId);
assert.equal((await group("alex")).nightPays.length, 1);
assert.equal((await group("bo")).nightPays.length, 0);
assert.equal(cookCredit(g, ids.sam, week), 1);
assert.equal(ledger(g, week).length, 0);
await no("bo", "night.accept", { groupId, payId: offer.id, venueId: g.venues[0].id }, 403);
await no("outsider", "night.accept", { groupId, payId: offer.id, venueId: g.venues[0].id }, 403);
await ok("alex", "night.decline", { groupId, payId: offer.id });
await ok("sam", "night.ask", { groupId, mealId, toUserId: null, cents: 2500 });
g = await group("sam");
offer = g.nightPays.find(p => p.mealId === mealId);
const races = await Promise.all(["alex", "bo"].map(who => api(who, "night.accept", { groupId, payId: offer.id, venueId: g.venues.find(v => v.by === ids[who]).id })));
assert.deepEqual(races.map(r => r.status).sort(), [200, 409], "Exactly one replacement wins the real D1 update race");
const winner = races[0].status === 200 ? "alex" : "bo";
g = await group("sam");
const d = g.dinners.find(d => d.id === mealId);
assert.equal(d.cookId, ids[winner]);
assert.equal(d.venueId, g.venues.find(v => v.by === ids[winner]).id);
if (winner !== "bo") assert.deepEqual(d.rsvps[ids.bo], { mode: "table", dinerIds: boDiners });
assert.equal(cookCredit(g, ids.sam, week), 1);
assert.equal(cookCredit(g, ids[winner], week), winner === "bo" ? 1 : 0);
assert.equal(coverage(g, ids.sam, week), 1);
assert.deepEqual(ledger(g, week).filter(l => l.kind === "night").map(l => [l.from,l.to,l.cents,l.night]), [[ids.sam,ids[winner],2500,mealId]]);
await ok("sam", "payment.sent", { groupId, week, toUserId: ids[winner], cents: 2500, night: mealId, value: true });
await ok(winner, "payment.received", { groupId, week, fromUserId: ids.sam, cents: 2500, night: mealId, value: true });
g = await group("sam");
assert.deepEqual(ledger(g, week).filter(l => l.kind === "night").map(l => [l.sent,l.received]), [[true,true]]);
// A second pending offer can be cancelled without touching that recorded transfer.
await ok("sam", "meal.save", { ...dinner, date: tue });
g = await group("sam");
const tueId = g.dinners.find(d => d.date === tue).id;
await ok("sam", "night.ask", { groupId, mealId: tueId, toUserId: null, cents: 2500 });
g = await group("sam");
await ok("sam", "night.cancel", { groupId, payId: g.nightPays.find(p => p.mealId === tueId).id });
await no("sam", "week.cover", { groupId, week, spots: 0, owed: 0, weekPay: { toUserId: ids[winner], basis: "household", diners: 1, cents: 2500 } }, 409);
g = await group("sam");
assert.deepEqual(ledger(g, week).filter(l => l.kind === "night").map(l => [l.sent,l.received]), [[true,true]]);
await ok("sam", "group.update", { groupId, weeklyPrice: 3000, nights: [0, 1, 2] });
g = await group("sam");
assert.deepEqual(ledger(g, week).filter(l => l.kind === "night").map(l => [l.cents,l.sent,l.received]), [[2500,true,true]], "Later group-price changes keep the agreed cover payment and confirmations");
// Owing for a handover is an explicit promise to the replacement, made only when they accept, with no extra payment.
await ok("bo", "rsvp.set", { groupId, mealId: tueId, mode: "pickup", dinerIds: boDiners });
await no("sam", "night.ask", { groupId, mealId: tueId, toUserId: ids.alex, owe: true, cents: 2500 }, 422);
await ok("sam", "night.ask", { groupId, mealId: tueId, toUserId: ids.alex, owe: true });
g = await group("sam");
assert.deepEqual(g.owedTurns ?? [], [], "An unanswered offer creates no debt");
const owedOffer = g.nightPays.find(p => p.mealId === tueId);
await ok("alex", "night.accept", { groupId, payId: owedOffer.id, venueId: g.venues.find(v => v.by === ids.alex).id });
g = await group("sam");
assert.deepEqual(g.owedTurns.map(t => [t.userId,t.toUserId,t.night,t.status]), [[ids.sam,ids.alex,tueId,"pending"]]);
assert.equal(g.dinners.find(d => d.id === tueId).rsvps[ids.bo].mode, "pickup");
assert.deepEqual(ledger(g, week).filter(l => l.kind === "night").map(l => [l.cents,l.sent,l.received]), [[2500,true,true]], "An owed handover adds no charge and keeps the earlier confirmed payment");
const anon = await call("/api/chow");
const listing = anon.data.listings.find(l => l.id === groupId);
assert.ok(listing);
assert.ok(!JSON.stringify(listing).includes(mealId));
assert.ok(!JSON.stringify(listing).includes("nightPays"));
await endPlus();
console.log("Cook-role and handover HTTP/D1 checks passed: join without cover, no automatic debt/charge, targeted privacy, decline, open race, payer-only credit, retained booking/location, confirmed frozen payment, cancel, explicit owed handover, legacy rejection and public privacy.");
