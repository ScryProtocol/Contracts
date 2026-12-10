// Run only against the loopback built preview. The hosted dispatch owns these identity headers.
import assert from "node:assert/strict";
import { origin, call, appUrl } from "./local-http.mjs";
import { endPlus, givePlus } from "./plus-http.mjs";
const tag = crypto.randomUUID();
const ids = {}, cookies = {};
async function api(who, action, fields = {}) {
  // Isolate connections while exercising the local proxy concurrently.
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
  assert.equal(result.status, 200, JSON.stringify(result));
  return result.data;
}
const anonymous = await api(null);
assert.equal(anonymous.status, 200);
assert.equal(anonymous.data.user, null);
assert.deepEqual(anonymous.data.groups, []);
// Guests can search public areas without a Chow or ChatGPT session.
// Invalid queries exercise the actual route without calling the geocoder.
const invalidArea = await call("/api/areas?q=x");
assert.equal(invalidArea.status, 422);
assert.match(invalidArea.data.error, /neighbourhood/);
assert.equal((await api(null, "chat.send", { text: "no" })).status, 401);
for (const who of ["owner", "couple", "a", "b"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  ids[who] = (await ok(who)).user.id;
  await ok(who, "profile.save", {
  name: who, color: "yolk", diners: who === "couple" ? [{ name: "Mo", diet: "No nuts" }, { name: "Eli", diet: "Vegetarian" }] : [{ name: who, diet: "Private food note" }],
  });
}
// Running paid spots needs the group owner's chow host, which the test server offers (tests/plus-http.mjs): without it a
// group with a price on its spots is refused with 402 and nothing is made; with it, it is made as ever.
const priced = {
  name: "Integration supper", description: "Test group", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 4, weeklyPrice: 2500, currency: "GBP", nights: [0,1,2,3,4],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
};
const noPlus = await api("owner", "group.create", priced);
assert.deepEqual([noPlus.status, noPlus.data], [402, { error: "Paid spots need chow host." }]);
assert.deepEqual((await ok("owner")).groups, [], "A refused group leaves nothing behind");
await givePlus(cookies.owner);
assert.equal((await ok("owner")).plus.tier, "plusplus");
const created = await ok("owner", "group.create", priced);
const groupId = created.groupId;
for (const who of ["couple", "a", "b"]) await ok(who, "group.request", { groupId, message: "Hello" });
await ok("owner", "group.update", { groupId, listed: false });
const relationship = async who => (await ok(who)).listings.find(g => g.id === groupId)?.relationship;
assert.equal(await relationship("couple"), "pending");
assert.ok(!(await ok("couple")).groups.some(g => g.id === groupId), "A request must not grant private group access");
await ok("a", "request.withdraw", { groupId });
assert.equal(await relationship("a"), "withdrawn");
const inviteCode = (await ok("owner")).groups.find(g => g.id === groupId).inviteCode;
await ok("a", "group.request", { groupId, inviteCode, message: "Requesting again" });
await ok("owner", "request.decline", { groupId, userId: ids.a });
assert.equal(await relationship("a"), "declined");
assert.ok(!(await ok("a")).groups.some(g => g.id === groupId), "A declined request must not grant membership");
await ok("a", "group.request", { groupId, inviteCode, message: "A fresh request" });
assert.equal(await relationship("a"), "pending");
await ok("owner", "group.update", { groupId, listed: true });
await ok("owner", "request.approve", { groupId, userId: ids.couple });
assert.equal(await relationship("couple"), "member");
const approvals = await Promise.all(["a", "b"].map(who => api("owner", "request.approve", { groupId, userId: ids[who] })));
assert.equal(approvals.filter(r => r.status === 200).length, 1, "Concurrent approvals must not exceed capacity");
const winner = approvals[0].status === 200 ? "a" : "b";
let state = await ok("owner");
let group = state.groups.find(g => g.id === groupId);
assert.equal(group.members.reduce((n, m) => n + m.diners.length, 0), 4);
// Household characters: older profiles show Simmer, unknown IDs are refused, and a save without the field keeps the choice.
const ownerProfile = (await ok("owner")).profile;
assert.equal(ownerProfile.mascot, undefined, "Profiles saved without a character store none");
assert.equal(group.members.find(m => m.userId === ids.owner).mascot, "simmer", "Existing households show Simmer");
for (const mascot of ["dragon", "", "Simmer", null, 3]) {
  const refused = await api("owner", "profile.save", { ...ownerProfile, mascot });
  assert.equal(refused.status, 422, `mascot ${JSON.stringify(mascot)}: ${JSON.stringify(refused.data)}`);
  assert.match(refused.data.error, /^mascot: /);
}
assert.equal((await ok("owner")).profile.mascot, undefined, "A refused character changes nothing");
await ok("owner", "profile.save", { ...ownerProfile, mascot: "radi" });
await ok("owner", "profile.save", { name: ownerProfile.name, color: ownerProfile.color, diners: ownerProfile.diners }); // an older client
const ownerAfter = (await ok("owner")).profile;
assert.equal(ownerAfter.mascot, "radi", "A save without the field keeps the saved character");
assert.deepEqual([ownerAfter.name, ownerAfter.color, ownerAfter.diners], [ownerProfile.name, ownerProfile.color, ownerProfile.diners]);
const ownerSeen = (await ok("couple")).groups.find(g => g.id === groupId).members.find(m => m.userId === ids.owner);
assert.deepEqual([ownerSeen.mascot, ownerSeen.name, ownerSeen.color, ownerSeen.diners.map(d => d.id), ownerSeen.role],
  ["radi", ownerProfile.name, ownerProfile.color, ownerProfile.diners.map(d => d.id), "owner"], "Other members see the character");
await ok("owner", "profile.save", { ...ownerAfter, mascot: "pip-and-poppy" });
assert.equal((await ok("owner")).profile.mascot, "pip-and-poppy", "A new choice replaces the saved one");
assert.equal((await api("couple", "profile.save", { name: "couple", color: "soda", diners: [{ name: "Mo", diet: "" }] })).status, 409);
const publicState = await ok(null);
const listing = publicState.listings.find(g => g.id === groupId);
assert.equal(listing.locations[0].lat, 51.54);
assert.ok(!JSON.stringify(publicState).includes("Secret exact address"));
assert.ok(!JSON.stringify(publicState).includes("Private food note"));
const coupleState = await ok("couple");
const coupleGroup = coupleState.groups.find(g => g.id === groupId);
assert.equal(coupleGroup.venues[0].address, "Secret exact address");
assert.deepEqual(coupleGroup.requests, []);
assert.equal((await api(winner, "group.update", { groupId, maxDiners: 50 })).status, 403);
await ok("owner", "meal.save", { groupId, date: "2030-01-07", menu: "Dinner", ingredients: "", allergens: "Soy", note: "", venueId: group.venues[0].id, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 3 });
// The households taking paid spots need no subscription of their own: it is the owner's chow host that runs them.
assert.equal((await ok("couple")).plus.active, false, "chow host is the owner's own");
assert.equal((await ok("couple")).groups.find(g => g.id === groupId).paidSpotsOff, undefined, "Paid spots are on while the owner has chow host");
await ok("couple", "week.spots", { groupId, week: "2030-01-07", count: 2 });
await ok(winner, "week.spots", { groupId, week: "2030-01-07", count: 1 });
state = await ok("owner"); group = state.groups.find(g => g.id === groupId);
const mealId = group.dinners[0].id;
const requests = await Promise.all(["couple", winner].map(who => api(who, "rsvp.set", {
  groupId, mealId, mode: "table", dinerIds: group.members.find(m => m.userId === ids[who]).diners.map(d => d.id),
})));
assert.equal(requests.filter(r => r.status === 200).length, 1, "Concurrent household bookings must not overbook");
state = await ok("owner"); group = state.groups.find(g => g.id === groupId);
assert.ok(1 + Object.values(group.dinners[0].rsvps).reduce((n, r) => n + r.dinerIds.length, 0) <= 3);
if (group.dinners[0].rsvps[ids.couple]) assert.equal(group.dinners[0].rsvps[ids.couple].dinerIds.length, 2);
// Cook preferences persist per member; posting without a venue uses that preference.
await ok("couple", "venue.add", {
  groupId, name: "Couple's kitchen", address: "Private couple address", area: "Camden",
  lat: 51.542, lng: -0.143, makeDefault: true,
});
let cookGroup = (await ok("couple")).groups.find(g => g.id === groupId);
const cookVenueId = cookGroup.venues.find(v => v.by === ids.couple).id;
assert.equal(cookGroup.members.find(m => m.userId === ids.couple).cookVenueId, cookVenueId);
assert.equal((await api("couple", "venue.default", { groupId, venueId: cookVenueId, userId: ids.owner })).status, 403);
await ok("couple", "venue.default", { groupId, venueId: cookGroup.venues[0].id });
assert.equal((await ok("couple")).groups.find(g => g.id === groupId).members.find(m => m.userId === ids.couple).cookVenueId, cookGroup.venues[0].id);
await ok("couple", "venue.default", { groupId, venueId: cookVenueId });
const cookFields = { groupId, date: "2030-01-14", menu: "Automatic location", ingredients: "", allergens: "", note: "",
  time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 };
await ok("couple", "meal.save", cookFields);
cookGroup = (await ok("couple")).groups.find(g => g.id === groupId);
const cookMeal = cookGroup.dinners.find(d => d.date === cookFields.date);
assert.equal(cookMeal.venueId, cookVenueId);
await ok("owner", "meal.save", { ...cookFields, id: cookMeal.id, menu: "Host edit keeps cook location" });
assert.equal((await ok("owner")).groups.find(g => g.id === groupId).dinners.find(d => d.id === cookMeal.id).venueId, cookVenueId);
assert.ok(!JSON.stringify(await ok(null)).includes("Private couple address"));
// Owed nights: saved unnamed, named after the first dinner booked that week, and only that cook may ask for
// it back or mark it made up. The server clock can't be moved, so the after-dinner steps live in tests/domain.test.mjs.
const owedWeek = "2030-02-04";
const loser = winner === "a" ? "b" : "a";
const coupleDiners = group.members.find(m => m.userId === ids.couple).diners.map(d => d.id);
const ownerDiners = group.members.find(m => m.userId === ids.owner).diners.map(d => d.id);
const dinnerFields = { groupId, menu: "Owed-night dinner", ingredients: "", allergens: "", note: "", time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 };
const groupFor = async who => (await ok(who)).groups.find(g => g.id === groupId);
await ok("owner", "meal.save", { ...dinnerFields, date: "2030-02-05", venueId: group.venues[0].id });
await ok("couple", "week.cover", { groupId, week: owedWeek, spots: 0, owed: 1 });
let owedGroup = await groupFor("couple");
let owedTurn = owedGroup.owedTurns.find(t => t.userId === ids.couple && t.week === owedWeek);
assert.equal(owedTurn.toUserId, null, "A new owed night names nobody until a dinner is booked");
const owedMeal = owedGroup.dinners.find(d => d.date === "2030-02-05");
assert.equal((await api(winner, "rsvp.set", { groupId, mealId: owedMeal.id, mode: "pickup", dinerIds: coupleDiners })).status, 422, "Only your own diners can be booked");
await ok("couple", "rsvp.set", { groupId, mealId: owedMeal.id, mode: "pickup", dinerIds: coupleDiners });
owedTurn = (await groupFor("owner")).owedTurns.find(t => t.id === owedTurn.id);
assert.deepEqual([owedTurn.toUserId, owedTurn.fromMealId], [ids.owner, owedMeal.id], "The first booked dinner's cook is saved");
for (const who of [winner, "couple", loser]) {
  assert.equal((await api(who, "turn.confirm", { groupId, turnId: owedTurn.id })).status, 403, `${who} can't mark someone else's owed night made up`);
}
const early = await api("owner", "turn.confirm", { groupId, turnId: owedTurn.id });
assert.equal(early.status, 422);
assert.match(early.data.error, /happened/);
assert.equal((await api("owner", "turn.settle", { groupId, turnId: owedTurn.id, mealId: owedMeal.id })).status, 403, "Only the one who owes marks their own dinner");
await ok("couple", "meal.save", { ...dinnerFields, date: "2030-02-12", menu: "Return dinner" });
const returnMeal = (await groupFor("owner")).dinners.find(d => d.date === "2030-02-12");
// An owed night never makes a dinner free: an older screen asking for a free return dinner is refused, owed or not.
const owedFree = await api("owner", "rsvp.set", { groupId, mealId: returnMeal.id, mode: "pickup", dinerIds: ownerDiners, owedBack: true });
assert.equal(owedFree.status, 409, "No free return dinner for the cook a night is owed to");
assert.match(owedFree.data.error, /no longer makes a dinner free/);
const notOwed = await api(winner, "rsvp.set", { groupId, mealId: returnMeal.id, mode: "pickup", dinerIds: [group.members.find(m => m.userId === ids[winner]).diners[0].id], owedBack: true });
assert.equal(notOwed.status, 409);
assert.match(notOwed.data.error, /no longer makes a dinner free/);
assert.equal((await api(loser, "rsvp.set", { groupId, mealId: returnMeal.id, mode: "pickup", dinerIds: [], owedBack: true })).status, 403);
assert.ok(!Object.keys((await groupFor("owner")).dinners.find(d => d.id === returnMeal.id).rsvps).length, "Refused bookings leave nothing behind");
await ok("couple", "rsvp.set", { groupId, mealId: owedMeal.id, mode: "skip", dinerIds: [] });
owedTurn = (await groupFor("couple")).owedTurns.find(t => t.id === owedTurn.id);
assert.deepEqual([owedTurn.toUserId, "fromMealId" in owedTurn], [null, false], "Until that dinner happens, the name follows bookings");
await ok("couple", "week.cover", { groupId, week: owedWeek, spots: 0, owed: 0 });
assert.ok(!(await groupFor("couple")).owedTurns.some(t => t.id === owedTurn.id));
// Pick a day, owe a night: any member can volunteer to cook it with the usual form, and is then owed the night.
const askWeek = "2030-03-04", askDay = "2030-03-06";
const winnerDiners = group.members.find(m => m.userId === ids[winner]).diners.map(d => d.id);
const askFields = { ...dinnerFields, date: askDay, venueId: group.venues[0].id };
assert.equal((await api(loser, "day.request", { groupId, date: askDay, mode: "pickup", dinerIds: ["x"] })).status, 403, "Only accepted members can ask");
assert.equal((await api("couple", "day.request", { groupId, date: askDay, mode: "skip", dinerIds: coupleDiners })).status, 422, "A request is a real plate");
assert.equal((await api("couple", "day.request", { groupId, date: askDay, mode: "table", dinerIds: ownerDiners })).status, 422, "Only your own diners");
await ok("couple", "day.request", { groupId, date: askDay, mode: "table", dinerIds: coupleDiners });
let askGroup = await groupFor("owner");
assert.deepEqual(askGroup.dinnerRequests.map(r => [r.userId, r.date, r.mode, r.dinerIds]), [[ids.couple, askDay, "table", coupleDiners]], "Members see who's waiting");
assert.deepEqual(askGroup.owedTurns.filter(t => t.week === askWeek).map(t => [t.userId, t.date, t.toUserId]), [[ids.couple, askDay, null]]);
assert.ok(!(await ok(loser)).groups.some(g => g.id === groupId), "Non-members can't see requests");
assert.ok(!JSON.stringify(await ok(null)).includes("dinnerRequests"), "Requests never reach public listings");
// At the same moment, another member asks for that day while the owner volunteers: both land, whichever goes first.
const [asked, claimed] = await Promise.all([
  api(winner, "day.request", { groupId, date: askDay, mode: "pickup", dinerIds: winnerDiners }),
  api("owner", "meal.save", askFields),
]);
assert.deepEqual([asked.status, claimed.status], [200, 200], JSON.stringify([asked.data, claimed.data]));
askGroup = await groupFor("couple");
let askMeal = askGroup.dinners.find(d => d.date === askDay);
assert.deepEqual(askMeal.rsvps, { [ids.couple]: { mode: "table", dinerIds: coupleDiners }, [ids[winner]]: { mode: "pickup", dinerIds: winnerDiners } }, "Booked exactly as asked");
assert.deepEqual(askGroup.dinnerRequests, []);
const owedFor = state => state.owedTurns.filter(t => t.week === askWeek && t.status === "pending").map(t => [t.userId, t.toUserId]).sort();
assert.deepEqual(owedFor(askGroup), [[ids.couple, ids.owner], [ids[winner], ids.owner]].sort(), "Each owes the cook of the day they picked");
// The owner gives the night up: it waits for a replacement cook, with the same plates and nights, owed to whoever takes it.
await ok("owner", "meal.remove", { groupId, mealId: askMeal.id });
askGroup = await groupFor(winner);
askMeal = askGroup.dinners.find(d => d.date === askDay);
assert.deepEqual([askMeal.cookId, askMeal.replacing.from, askGroup.dinnerRequests], ["", ids.owner, []]);
assert.deepEqual(askMeal.rsvps, { [ids.couple]: { mode: "table", dinerIds: coupleDiners }, [ids[winner]]: { mode: "pickup", dinerIds: winnerDiners } }, "Every booking stays");
assert.deepEqual(owedFor(askGroup), [[ids.couple, null], [ids[winner], null]].sort());
// Mo and Eli skip it; nothing else that week uses their night, so it goes too. Nobody new books while nobody cooks.
await ok("couple", "rsvp.set", { groupId, mealId: askMeal.id, mode: "skip", dinerIds: [] });
assert.equal((await api("couple", "rsvp.set", { groupId, mealId: askMeal.id, mode: "table", dinerIds: coupleDiners })).status, 422);
assert.deepEqual(owedFor(await groupFor("couple")), [[ids[winner], null]]);
// Two volunteers at once: one takes it over, the other is told it's taken, and the waiting plate stays booked once.
const claims = await Promise.all(["owner", "couple"].map(who => api(who, "meal.accept", { ...askFields, id: askMeal.id, asked: askMeal.replacing.at })));
assert.deepEqual(claims.map(r => r.status).sort(), [200, 409], JSON.stringify(claims.map(r => r.data)));
assert.match(claims.find(r => r.status === 409).data.error, /isn’t waiting for a replacement cook/);
askGroup = await groupFor(winner);
askMeal = askGroup.dinners.find(d => d.date === askDay);
assert.deepEqual([askMeal.rsvps[ids[winner]], Object.values(askMeal.rsvps).filter(r => r.mode !== "skip").length], [{ mode: "pickup", dinerIds: winnerDiners }, 1]);
assert.deepEqual(owedFor(askGroup), [[ids[winner], askMeal.cookId]]);
// Keep regression data out of the discovery view; these are local test records only.
await ok("owner", "group.update", { groupId, listed: false });
const blockedOrigin = await fetch(appUrl("/api/chow"), { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://other.example", Cookie: cookies.owner }, body: JSON.stringify({ action: "group.leave", groupId }) });
assert.equal(blockedOrigin.status, 403);
await endPlus();
console.log("Integration passed: auth, address privacy, host authorization, household characters, cook-location defaults and host edits, paid spots running on the owner's chow host, concurrent approval and atomic booking, owed-night naming and authorization, day requests with concurrent asks and claims, CSRF.");
