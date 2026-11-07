import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, privateGroup, publicGroup } from "../app/lib/domain.ts";
import { getCookLocation } from "../app/lib/cook-location.ts";

// Choosing where a called-in night is cooked, as its debtor accepts it.

const sam = { name: "Sam", color: "yolk", diners: [{ id: "sam", name: "Sam", diet: "" }] };
const alex = { name: "Alex", color: "soda", diners: [{ id: "alex", name: "Alex", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const dee = { name: "Dee", color: "sakura", diners: [{ id: "dee", name: "Dee", diet: "" }] };
const base = () => createGroup("sam", sam, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: false, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Sam's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 },
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, profile) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "sam", sam, "request.approve", { userId: id }, profile);
}
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const place = name => ({ name, address: `${name}, private address`, area: "Camden", lat: 51.54, lng: -0.14 });
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const book = (g, who, p, date, mode) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds: p.diners.map(d => d.id) });
const accept = (g, who, p, fields) => run(g, who, p, "call.accept", fields);
const savedPlace = (g, who) => g.members.find(m => m.userId === who).cookVenueId;
/** Refused with `pattern` and status `code` ("zod": malformed input), leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => (code === "zod" ? e.name === "ZodError" : e.status === code && pattern.test(e.message)));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. Alex owes Sam a night for the week of 7 January, from Sam's Wednesday
// dinner that week. Once that's happened, Sam calls it in on Wednesday 16 January, a night Sam is cooking at Sam's,
// with Alex and Bo booked at the table and Cy for pickup.
const W1 = "2030-01-07", WED1 = "2030-01-09", MON2 = "2030-01-14", TUE2 = "2030-01-15", WED2 = "2030-01-16", THU2 = "2030-01-17";
function calledIn(t) {
  at(t, "2030-01-01");
  let g = add(add(add(base(), "alex", alex), "bo", bo), "cy", cy);
  // Alex's first location becomes their cook location; the hall is everyone's, and nobody's default.
  g = run(g, "alex", alex, "venue.add", place("Alex's flat"));
  g = run(g, "sam", sam, "venue.add", { ...place("Church hall"), makeDefault: false });
  g = cook(g, "sam", sam, WED1);
  g = run(g, "alex", alex, "week.cover", { week: W1, spots: 0, owed: 1 });
  g = book(g, "alex", alex, WED1, "table");
  g = cook(cook(cook(cook(g, "sam", sam, WED2), "alex", alex, MON2), "bo", bo, TUE2), "cy", cy, THU2);
  g = book(book(book(g, "alex", alex, WED2, "table"), "bo", bo, WED2, "table"), "cy", cy, WED2, "pickup");
  jump(t, "2030-01-10");
  const turn = g.owedTurns.find(x => x.userId === "alex");
  assert.equal(turn.toUserId, "sam");
  g = run(g, "sam", sam, "call.ask", { turnId: turn.id, mealId: on(g, WED2).id });
  const venue = name => g.venues.find(v => v.name === name);
  return { g, callId: g.callIns[0].id, home: venue("Sam's"), flat: venue("Alex's flat"), hall: venue("Church hall") };
}

test("Alex chooses where to cook Sam's night as they accept: that dinner moves, nobody's cook location does, and guests stay booked", t => {
  const { g, callId, home, flat, hall } = calledIn(t);
  assert.equal(savedPlace(g, "alex"), flat.id);
  assert.equal(on(g, WED2).venueId, home.id);
  // The hall (nobody's default), where it is now (Sam's), or Alex's own cook location: each is Alex's to choose.
  for (const chosen of [hall, home, flat]) {
    const after = accept(g, "alex", alex, { callId, venueId: chosen.id });
    const d = on(after, WED2);
    assert.deepEqual([d.cookId, d.venueId], ["alex", chosen.id], chosen.name);
    assert.equal(after.callIns.find(c => c.id === callId).status, "accepted");
    // For that dinner only: saved cook locations, the group's locations and every other dinner's place stay as they were.
    assert.equal(savedPlace(after, "alex"), flat.id);
    assert.equal(getCookLocation(after, "alex").id, flat.id);
    assert.equal(savedPlace(after, "sam"), home.id);
    assert.deepEqual(after.venues, g.venues);
    const others = s => s.dinners.filter(x => x.date !== WED2).map(x => [x.date, x.venueId]).sort();
    assert.deepEqual(others(after), others(g));
    // Everyone else booked keeps their booking exactly; Alex's own plate goes, as their household eats as the cook's.
    assert.deepEqual(d.rsvps, { bo: { mode: "table", dinerIds: ["bo"] }, cy: { mode: "pickup", dinerIds: ["cy"] } });
    assert.deepEqual(d.rsvps, { bo: on(g, WED2).rsvps.bo, cy: on(g, WED2).rsvps.cy });
  }
});

test("accepting needs a place in this group, chosen explicitly: Alex's saved cook location is never assumed", t => {
  const { g, callId, hall } = calledIn(t);
  refused(g, () => accept(g, "alex", alex, { callId }), /Choose where you.ll cook this dinner/);
  refused(g, () => accept(g, "alex", alex, { callId, venueId: "" }), /Choose where you.ll cook this dinner/);
  refused(g, () => accept(g, "alex", alex, { callId, venueId: 42 }), null, "zod");
  refused(g, () => accept(g, "alex", alex, { callId, venueId: "not-a-place" }), /isn.t one of this group.s cook locations/, 404);
  // A place removed since Alex looked can't be chosen any more, and the call-in still waits for an answer.
  const gone = run(g, "sam", sam, "venue.remove", { venueId: hall.id });
  refused(gone, () => accept(gone, "alex", alex, { callId, venueId: hall.id }), /isn.t one of this group.s cook locations/, 404);
  assert.equal(gone.callIns.find(c => c.id === callId).status, "pending");
  assert.equal(on(gone, WED2).cookId, "sam");
});

test("only Alex, who owes the night, can accept it: never Sam, who called it in and hosts the group, nor a guest", t => {
  const { g, callId, home, hall } = calledIn(t);
  refused(g, () => accept(g, "sam", sam, { callId, venueId: home.id }), /Only the person who owes this night/, 403);
  refused(g, () => accept(g, "bo", bo, { callId, venueId: hall.id }), /Only the person who owes this night/, 403);
  // Nor anyone adding a new place for it: no location is left behind.
  for (const [who, p] of [["sam", sam], ["bo", bo]]) refused(g, () => accept(g, who, p, { callId, venue: place("Elsewhere") }), /Only the person who owes this night/, 403);
  refused(g, () => accept(g, "stranger", dee, { callId, venue: place("Elsewhere") }), /accepted members/, 403);
});

/* ---------- a new location for this dinner, added as Alex accepts ---------- */

const studio = { name: "Alex's studio", address: "7 Studio Mews, private", area: "Kentish Town", lat: 51.55012, lng: -0.14087 };

test("Alex can add a new location for this dinner as they accept: added and used in the same change, guests stay booked, nobody's default moves", t => {
  const { g, callId, home, flat } = calledIn(t);
  const after = accept(g, "alex", alex, { callId, venue: studio });
  const added = after.venues.filter(v => !g.venues.some(x => x.id === v.id));
  assert.equal(added.length, 1, "exactly one new location");
  const [v] = added;
  assert.deepEqual({ ...v, id: undefined }, { ...studio, id: undefined, by: "alex" });
  const d = on(after, WED2);
  assert.deepEqual([d.cookId, d.venueId, after.callIns.find(c => c.id === callId).status], ["alex", v.id, "accepted"]);
  // Everyone else booked keeps their booking exactly; Alex's own plate goes, as their household eats as the cook's.
  assert.deepEqual(d.rsvps, { bo: on(g, WED2).rsvps.bo, cy: on(g, WED2).rsvps.cy });
  // For that dinner only: Alex's and Sam's saved cook locations, the other locations and every other dinner's place stay as they were.
  assert.deepEqual([savedPlace(after, "alex"), getCookLocation(after, "alex").id, savedPlace(after, "sam")], [flat.id, flat.id, home.id]);
  assert.deepEqual(after.venues.filter(x => x.id !== v.id), g.venues);
  const others = s => s.dinners.filter(x => x.date !== WED2).map(x => [x.date, x.venueId]).sort();
  assert.deepEqual(others(after), others(g));
  // Like any location, it's kept while a coming dinner uses it, and it's there to choose for other dinners afterwards.
  refused(after, () => run(after, "alex", alex, "venue.remove", { venueId: v.id }), /upcoming dinner uses this location/);
  const edited = run(after, "alex", alex, "meal.save", { id: d.id, date: WED2, menu: "Alex's dal", ingredients: "", allergens: "", note: "", venueId: v.id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
  assert.deepEqual([on(edited, WED2).venueId, on(edited, WED2).menu, savedPlace(edited, "alex")], [v.id, "Alex's dal", flat.id]);
});

test("a one-night location never becomes the cook location of a household that had none, or replaces the one it falls back on", t => {
  const { g, callId, flat } = calledIn(t);
  // Alex removes their flat, so they have no cook location at all.
  const none = run(g, "alex", alex, "venue.remove", { venueId: flat.id });
  assert.equal(getCookLocation(none, "alex"), undefined);
  const after = accept(none, "alex", alex, { callId, venue: studio });
  assert.deepEqual([getCookLocation(after, "alex"), on(after, WED2).venueId], [undefined, after.venues.find(v => v.name === studio.name).id]);
  // Saved before cook locations were chosen: the first of their own places is theirs, and stays so.
  const older = JSON.parse(JSON.stringify(g));
  delete older.members.find(m => m.userId === "alex").cookVenueId;
  assert.equal(getCookLocation(older, "alex").id, flat.id);
  const kept = accept(older, "alex", alex, { callId, venue: studio });
  assert.deepEqual([getCookLocation(kept, "alex").id, "cookVenueId" in kept.members.find(m => m.userId === "alex")], [flat.id, false]);
});

test("a new location is checked like any location, explicitly chosen, and an acceptance refused for any reason leaves no location behind", t => {
  const { g, callId, hall } = calledIn(t);
  // Invalid: missing or blank fields, out of range, too long, or anything more than a location.
  for (const venue of [{ ...studio, address: "" }, { ...studio, area: " " }, { ...studio, name: "" }, { ...studio, lat: 91 }, { ...studio, lng: -181 },
    { ...studio, lat: "51.5" }, { ...studio, name: "x".repeat(71) }, { ...studio, makeDefault: true }, { ...studio, id: "mine", by: "sam" }, "Alex's studio"]) {
    refused(g, () => accept(g, "alex", alex, { callId, venue }), null, "zod");
  }
  const { address, ...noAddress } = studio;
  assert.ok(address);
  refused(g, () => accept(g, "alex", alex, { callId, venue: noAddress }), null, "zod");
  // One place, chosen explicitly: never both, never neither.
  refused(g, () => accept(g, "alex", alex, { callId, venueId: hall.id, venue: studio }), /not both/);
  refused(g, () => accept(g, "alex", alex, { callId }), /Choose where you.ll cook this dinner/);
  // Stale: Sam cancelled meanwhile, so there's nothing to accept and no location is added.
  const cancelled = run(g, "sam", sam, "call.cancel", { callId });
  refused(cancelled, () => accept(cancelled, "alex", alex, { callId, venue: studio }), /isn.t there any more/, 404);
  // Already answered: declined or accepted, a second answer adds nothing.
  const declined = run(g, "alex", alex, "call.decline", { callId });
  refused(declined, () => accept(declined, "alex", alex, { callId, venue: studio }), /already declined/, 409);
  const accepted = accept(g, "alex", alex, { callId, venueId: hall.id });
  refused(accepted, () => accept(accepted, "alex", alex, { callId, venue: studio }), /already accepted/, 409);
  // Refused by the handover itself, here a payment already marked that it would change: still pending, and nothing added.
  let paying = add(g, "dee", dee);
  paying = run(paying, "dee", dee, "week.cover", { week: MON2, spots: 1, owed: 0 });
  paying = book(paying, "dee", dee, WED2, "pickup");
  paying = run(paying, "dee", dee, "payment.sent", { week: MON2, toUserId: "sam", cents: 500, value: true });
  refused(paying, () => accept(paying, "alex", alex, { callId, venue: studio }), /already marked sent or paid/);
  assert.deepEqual([paying.venues.length, paying.callIns.find(c => c.id === callId).status, on(paying, WED2).cookId], [g.venues.length, "pending", "sam"]);
  // A group that already has the most locations it can keep: choose one of them instead.
  const full = JSON.parse(JSON.stringify(g));
  while (full.venues.length < 30) full.venues.push({ ...place(`Spare ${full.venues.length}`), id: `spare-${full.venues.length}`, by: "sam" });
  refused(full, () => accept(full, "alex", alex, { callId, venue: studio }), /up to 30 locations/);
  assert.equal(on(accept(full, "alex", alex, { callId, venueId: hall.id }), WED2).venueId, hall.id);
});

test("the new location survives storage as saved, members see its address, and public listings only ever show its rough area", t => {
  const { g, callId } = calledIn(t);
  const stored = JSON.parse(JSON.stringify(accept(g, "alex", alex, { callId, venue: studio })));
  const v = stored.venues.find(x => x.name === studio.name);
  assert.equal(on(stored, WED2).venueId, v.id);
  for (const who of ["bo", "cy", "sam"]) assert.equal(privateGroup(stored, who).venues.find(x => x.id === v.id)?.address, studio.address, `${who} sees where to go`);
  const listing = publicGroup(stored);
  const text = JSON.stringify(listing);
  for (const secret of [studio.address, studio.name, v.id, String(studio.lat), String(studio.lng)]) assert.ok(!text.includes(secret), secret);
  assert.ok(listing.locations.some(l => l.lat === 51.56 && l.lng === -0.14 && l.area === "Kentish Town"), "a soft patch around the area");
  assert.throws(() => privateGroup(stored, "stranger"), /Join/);
});
