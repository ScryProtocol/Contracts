import test from "node:test";
import assert from "node:assert/strict";
import { autoPlate, changeGroup, coverage, createGroup, currentGroup, ledger, privateGroup, publicGroup, rollForward, spotWeek, weekPays } from "../app/lib/domain.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups, withDemoGroups } from "../app/lib/demo-groups.ts";

// Joining roles: a household asks to join as a cook or with an ongoing paid spot, on the terms shown, and a host approves
// it as asked. A paid spot is the group's usual shared paid spot, put in every coming week nothing else covers, until
// its household pauses it or leaves.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const lee = { name: "Lee", color: "matcha", diners: [{ id: "lee", name: "Lee", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const terms = (p, cents = 2500) => ({ diners: p.diners.length, cents, currency: "GBP" });
const ask = (g, id, p, role, extra = {}) => run(g, id, p, "group.request", { inviteCode: g.inviteCode, ...(role ? { joiningRole: role } : {}), ...(role === "paid" ? { spot: terms(p) } : {}), ...extra });
const approve = (g, id, p, extra = {}) => run(g, "owner", one, "request.approve", { userId: id, ...extra }, p);
const join = (g, id, p, role) => approve(ask(g, id, p, role), id, p);
const member = (g, id) => g.members.find(m => m.userId === id);
const spotsOf = (g, id) => Object.keys(g.paidSpots).filter(w => (g.paidSpots[w][id] || 0) > 0).sort();
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const on = (g, date) => g.dinners.find(d => d.date === date);
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));

// The clock starts on Tuesday 1 January 2030. This week began on 31 December; the next complete week is 7 January.
const THIS = "2029-12-31", W1 = "2030-01-07", W2 = "2030-01-14", W3 = "2030-01-21", W4 = "2030-01-28";

test("hosts choose who can join as what; older groups take both, and free groups always need cooks", () => {
  const legacy = base();
  assert.equal("joiningRoles" in legacy, false, "nothing saved for groups that never chose");
  assert.deepEqual(publicGroup(legacy).joiningRoles, ["cook", "paid"]);
  let g = join(legacy, "bo", bo, "cook");
  assert.throws(() => run(g, "bo", bo, "group.update", { joiningRoles: ["cook"] }), /Only hosts/);
  g = run(g, "owner", one, "group.update", { joiningRoles: ["paid", "cook", "paid"].slice(1) });
  assert.deepEqual(g.joiningRoles, ["cook", "paid"]);
  assert.throws(() => run(g, "owner", one, "group.update", { joiningRoles: [] }), /cooks, paid spots or both/);
  assert.throws(() => run(g, "owner", one, "group.update", { joiningRoles: ["cook", "cook"] }), /once/);
  assert.throws(() => run(base({ weeklyPrice: 0 }), "owner", one, "group.update", { joiningRoles: ["paid"] }), /needs cooks/);
  assert.throws(() => base({ weeklyPrice: 0, joiningRoles: ["paid"] }), /needs cooks/);
  // Changing who's let in never moves anyone already in, nor a request already waiting.
  g = ask(g, "lee", lee, "paid");
  g = run(g, "owner", one, "group.update", { joiningRoles: ["paid"] });
  assert.equal(member(g, "bo").joiningRole, "cook");
  assert.deepEqual(g.requests.filter(r => r.status === "pending").map(r => [r.userId, r.joiningRole]), [["lee", "paid"]]);
  assert.deepEqual(publicGroup(g).joiningRoles, ["paid"]);
});

test("asking to join: one of the roles taken now, a paid spot only on the exact terms shown, and older screens only where both are taken", t => {
  at(t, "2030-01-01");
  const g = base();
  assert.throws(() => ask(g, "bo", bo, "chef"), /Cook or Paid spot/);
  assert.throws(() => ask(g, "bo", bo, "paid", { spot: undefined }), /price before asking/);
  assert.throws(() => ask(g, "bo", bo, "paid", { spot: terms(bo, 2000) }), /changed since you looked/);
  assert.throws(() => ask(g, "bo", bo, "paid", { spot: { diners: 2, cents: 2500, currency: "GBP" } }), /changed since you looked/);
  assert.throws(() => ask(g, "bo", bo, "paid", { spot: { ...terms(bo), currency: "EUR" } }), /changed since you looked/);
  assert.throws(() => ask(g, "bo", bo, "cook", { spot: terms(bo) }), /Only a paid spot/);
  const asked = ask(g, "bo", bo, "paid");
  assert.deepEqual(asked.requests[0].spot, { diners: 1, cents: 2500, currency: "GBP" });
  // Your own request's role and terms show to you, and nobody else.
  assert.deepEqual([publicGroup(asked, "bo").requestRole, publicGroup(asked, "bo").requestSpot], ["paid", terms(bo)]);
  assert.equal("requestSpot" in publicGroup(asked), false);
  // Older screens choose nothing: fine where both roles are taken, never a way round a group taking one.
  assert.equal(ask(g, "lee", lee, undefined).requests[0].joiningRole, undefined);
  const cooksOnly = run(g, "owner", one, "group.update", { joiningRoles: ["cook"] });
  assert.throws(() => ask(cooksOnly, "lee", lee, undefined), /cooks only right now. Reload/);
  assert.throws(() => ask(cooksOnly, "lee", lee, "paid"), /cooks only right now/);
  assert.equal(ask(cooksOnly, "lee", lee, "cook").requests[0].joiningRole, "cook");
});

test("approval holds to the request as asked: the role policy now, the price and household asked for, and the request the host saw", t => {
  at(t, "2030-01-01");
  let g = ask(base(), "couple", two, "paid");
  // The price moved before anyone committed to anything: nobody is let in on terms they didn't see.
  const repriced = run(g, "owner", one, "group.update", { weeklyPrice: 3000 });
  assert.throws(() => approve(repriced, "couple", two), /price or for a household that has changed/);
  assert.equal(repriced.members.length, 1);
  // Nor for a household that changed since they asked.
  assert.throws(() => approve(g, "couple", { ...two, diners: two.diners.slice(0, 1) }), /price or for a household that has changed/);
  // A group no longer taking paid spots keeps the request waiting, and approving it is refused.
  const cooksOnly = run(g, "owner", one, "group.update", { joiningRoles: ["cook"] });
  assert.throws(() => approve(cooksOnly, "couple", two), /asked to join with a paid spot, and this group takes cooks only now/);
  // Asked again as a cook after the host looked: the host's approval of the paid request is refused, not applied.
  const seen = { at: g.requests[0].at, joiningRole: "paid" };
  t.mock.timers.tick(1000);
  const again = ask(run(g, "couple", two, "request.withdraw"), "couple", two, "cook");
  assert.throws(() => approve(again, "couple", two, { seen }), /changed their request since you looked/);
  g = approve(g, "couple", two, { seen });
  assert.deepEqual([member(g, "couple").joiningRole, member(g, "couple").role], ["paid", "member"]);
  const { from, diners, cents, currency, paused } = member(g, "couple").spot;
  assert.deepEqual([from, diners, cents, currency, paused], [W1, 2, 2500, "GBP", undefined], "from the next complete week, as asked");
  // Older requests without a role join without one, only while both are taken, and never get a spot.
  const legacy = ask(base(), "lee", lee, undefined);
  assert.throws(() => approve(run(legacy, "owner", one, "group.update", { joiningRoles: ["paid"] }), "lee", lee), /asked before choosing/);
  const plain = approve(legacy, "lee", lee);
  assert.deepEqual([member(plain, "lee").joiningRole, member(plain, "lee").spot], [undefined, undefined]);
  assert.equal(rollForward(plain), null, "nothing to roll forward for them");
});

test("an ongoing spot puts the group's usual shared spots in each coming week from the next one, rolls forward and survives reloads", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, "paid");
  assert.deepEqual(spotsOf(g, "bo"), [W1, W2, W3], "never this week, already agreed as it is");
  assert.deepEqual(member(g, "bo").spot.weeks, [W1, W2, W3]);
  assert.equal(rollForward(g), null, "rolling forward again adds nothing");
  assert.deepEqual(currentGroup(g), g, "what everyone sees is what's saved");
  // The same shared amounts as a spot taken by hand, by a household that joined before roles: per person for the week,
  // split night by night among the cooks.
  g = cook(cook(g, "owner", one, "2030-01-07"), "owner", one, "2030-01-09");
  let hand = join(base(), "bo", bo, undefined);
  hand = run(hand, "bo", bo, "week.spots", { week: W1, count: 1 });
  hand = cook(cook(hand, "owner", one, "2030-01-07"), "owner", one, "2030-01-09");
  const lines = gr => ledger(gr, W1).map(l => [l.key, l.from, l.to, l.cents, l.sent, l.received]);
  assert.deepEqual(lines(g), lines(hand));
  assert.deepEqual(lines(g), [[`${W1}|bo|owner`, "bo", "owner", 1000, false, false]]);
  assert.deepEqual(g.payments, [], "nothing is ever marked sent or paid for anyone");
  // A reload is the same group; a new week coming into reach gets its spot, once.
  const reloaded = JSON.parse(JSON.stringify(g));
  assert.equal(rollForward(reloaded), null);
  jump(t, "2030-01-08");
  const next = rollForward(reloaded);
  assert.deepEqual(spotsOf(next, "bo"), [W1, W2, W3, W4]);
  assert.deepEqual(member(next, "bo").spot.weeks, [W1, W2, W3, W4]);
  assert.equal(rollForward(next), null);
  assert.deepEqual(run(reloaded, "owner", one, "chat.send", { text: "hi" }).paidSpots, next.paidSpots, "any change rolls forward to the same spots");
  jump(t, "2030-01-15");
  assert.deepEqual(member(rollForward(next), "bo").spot.weeks, [W2, W3, W4, "2030-02-04"], "past weeks drop off its list, never pile up");
});

test("cooking always comes first: usual nights are claimed before spots, a night cooked replaces the spot, and giving it up brings it back", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, "paid");
  // Bo cooks a night in a spot week: cooking covers them, so the spot gives way rather than covering them twice.
  g = cook(g, "bo", bo, "2030-01-16");
  assert.deepEqual([g.paidSpots[W2].bo, spotWeek(g, "bo", W2, "2030-01-01"), coverage(g, "bo", W2)], [0, "cooking", 1]);
  assert.deepEqual(ledger(g, W2), [], "nothing owed for that week");
  assert.equal(rollForward(g), null);
  g = run(g, "bo", bo, "meal.remove", { mealId: on(g, "2030-01-16").id });
  assert.deepEqual([g.paidSpots[W2].bo, spotWeek(g, "bo", W2, "2030-01-01")], [1, "spot"], "with nothing else covering that week, the spot is back");
  // A usual cooking night is never cancelled by a paid spot: it's claimed first, and those weeks get no spot.
  let c = join(base(), "lee", lee, "cook");
  c = run(c, "lee", lee, "venue.add", { name: "Lee's", address: "Elsewhere", area: "Camden", lat: 51.5, lng: -0.1 });
  c = run(c, "lee", lee, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  c = run(c, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W1 });
  assert.equal(member(c, "lee").plan.cook.night, 3, "the usual week is untouched");
  assert.deepEqual(c.dinners.filter(d => d.cookId === "lee").map(d => d.date).sort(), ["2030-01-03", "2030-01-10", "2030-01-17", "2030-01-24"]);
  assert.deepEqual(spotsOf(c, "lee"), []);
  // The same, but someone else cooks the Monday of its first week, so that week will have begun by Tuesday.
  const begun = cook(c, "owner", one, "2030-01-07");
  jump(t, "2030-01-08");
  const later = rollForward(c);
  assert.deepEqual([later.dinners.some(d => d.cookId === "lee" && d.date === "2030-01-31"), spotsOf(later, "lee")], [true, []], "a new week is claimed for cooking, not paid for");
  // Stopping the usual night: the weeks it leaves uncovered take the spot instead. That includes this week, as its
  // Thursday goes and none of its dinners has happened yet, and the spot was agreed from it.
  const stopped = run(later, "lee", lee, "plan.save", { cook: null, join: null });
  assert.equal(stopped.dinners.some(d => d.cookId === "lee" && d.date > "2030-01-08"), false, "the coming usual nights go");
  assert.deepEqual(spotsOf(stopped, "lee"), [W1, W2, W3, W4]);
  assert.deepEqual(member(stopped, "lee").spot.weeks, [W1, W2, W3, W4]);
  // Once a dinner in this week has happened, its cover stays as it was: only the weeks to come take the spot.
  const stoppedLate = run(begun, "lee", lee, "plan.save", { cook: null, join: null });
  assert.deepEqual([spotsOf(stoppedLate, "lee"), spotWeek(stoppedLate, "lee", W1, "2030-01-08")], [[W2, W3, W4], "started"]);
});

test("a week set by hand stays as set when the group rolls forward; a spot taken by hand is never taken back by pausing", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, "paid");
  g = run(g, "bo", bo, "week.spots", { week: W2, count: 0 });
  assert.deepEqual([g.paidSpots[W2].bo, spotWeek(g, "bo", W2, "2030-01-01")], [0, "hand"]);
  assert.equal(rollForward(g), null);
  jump(t, "2030-01-08");
  assert.equal(rollForward(g).paidSpots[W2].bo, 0, "still as set the week after");
  jump(t, "2030-01-01");
  // A far week set by hand, before the spot reaches it, stays the household's own choice when it does.
  g = run(g, "bo", bo, "week.spots", { week: "2030-02-04", count: 1 });
  assert.ok(member(g, "bo").spot.skipWeeks.includes("2030-02-04"));
  jump(t, "2030-01-15");
  g = rollForward(g);
  assert.equal(spotWeek(g, "bo", "2030-02-04", "2030-01-15"), "covered");
  assert.deepEqual([spotsOf(g, "bo"), member(g, "bo").spot.weeks], [[W1, W3, W4, "2030-02-04"], [W3, W4]]);
  g = run(g, "bo", bo, "member.spot", { spot: null });
  // The coming weeks it added go; a week that's over stays on record, and the one taken by hand stays taken.
  assert.deepEqual(spotsOf(g, "bo"), [W1, "2030-02-04"], "pausing takes back only the coming weeks the spot added");
  assert.deepEqual([spotWeek(g, "bo", W3, "2030-01-15"), spotWeek(g, "bo", W4, "2030-01-15"), member(g, "bo").spot.weeks ?? []], ["paused", "paused", []]);
});

test("pausing frees coming weeks nothing relies on, and keeps begun weeks, hand bookings and marked payments exactly as they were", t => {
  at(t, "2030-01-01");
  let g = join(add(base(), "lee", lee), "bo", bo, "paid");
  g = cook(cook(g, "owner", one, "2030-01-07"), "owner", one, "2030-01-15");
  g = run(g, "bo", bo, "payment.sent", { week: W1, toUserId: "owner", cents: 500, value: true });
  g = run(g, "bo", bo, "rsvp.set", { mealId: on(g, "2030-01-15").id, mode: "pickup", dinerIds: ["bo"] });
  const marked = structuredClone(g.payments);
  assert.throws(() => run(g, "lee", lee, "member.spot", { spot: null }), /already paused/, "nobody else's to pause, and Lee has none");
  assert.throws(() => run(g, "owner", one, "member.spot", { userId: "bo", spot: null }), /Only they/);
  const paused = run(g, "bo", bo, "member.spot", { spot: null });
  assert.equal(member(paused, "bo").spot.paused, true);
  assert.deepEqual(spotsOf(paused, "bo"), [W1, W2], "the marked week and the booked week keep their spot; the other goes");
  assert.deepEqual(member(paused, "bo").spot.weeks, [W1, W2]);
  assert.deepEqual(paused.payments, marked, "marks stay exactly as they were");
  assert.equal(on(paused, "2030-01-15").rsvps.bo.mode, "pickup");
  assert.equal(rollForward(paused), null, "a pause sticks");
  jump(t, "2030-01-08");
  // A week on, a week has come into reach, and still a paused spot adds nothing to it or any other.
  assert.equal(rollForward(paused), null, "no new weeks while paused");
  const later = paused;
  assert.deepEqual([spotsOf(later, "bo"), spotWeek(later, "bo", W4, "2030-01-08")], [[W1, W2], "paused"]);
  // Resuming starts again from the next complete week; weeks it kept stay as they are.
  assert.throws(() => run(later, "bo", bo, "member.spot", { spot: terms(bo, 3000), from: W2 }), /changed since you looked/);
  assert.throws(() => run(later, "bo", bo, "member.spot", { spot: terms(bo), from: W3 }), /next week, or this week too/);
  const resumed = run(later, "bo", bo, "member.spot", { spot: terms(bo), from: W2 });
  assert.deepEqual(spotsOf(resumed, "bo"), [W1, W2, W3, W4]);
  assert.throws(() => run(resumed, "bo", bo, "member.spot", { spot: terms(bo), from: W2 }), /already going/);
  // A week that has begun keeps its spot through a pause too, marked or not.
  const begun = run(run(resumed, "bo", bo, "payment.sent", { week: W1, toUserId: "owner", cents: 500, value: false }), "bo", bo, "member.spot", { spot: null });
  assert.deepEqual(spotsOf(begun, "bo"), [W1, W2]);
});

test("this week too only as an explicit choice, with the usual guards; switching to cooking pauses the spot and keeps the usual week", t => {
  at(t, "2030-01-01");
  let g = join(base(), "lee", lee, "cook");
  assert.throws(() => run(g, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W2 }), /next week, or this week too/);
  const covered = run(g, "lee", lee, "week.cover", { week: THIS, spots: 0, owed: 1 });
  assert.throws(() => run(covered, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: THIS }), /already covers you this week/);
  g = run(g, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: THIS });
  assert.deepEqual(spotsOf(g, "lee"), [THIS, W1, W2, W3]);
  g = cook(g, "owner", one, "2030-01-02");
  assert.deepEqual(ledger(g, THIS).map(l => [l.from, l.to, l.cents]), [["lee", "owner", 500]]);
  assert.throws(() => run(g, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W1 }), /already take part with a paid spot/);
  // Back to cooking: the spot pauses, this week's stays as agreed now someone's cooking it... until it's begun, the
  // payment it owes stays.
  jump(t, "2030-01-03");
  const cooking = run(g, "lee", lee, "member.joining", { joiningRole: "cook" });
  assert.deepEqual([member(cooking, "lee").joiningRole, member(cooking, "lee").spot.paused], ["cook", true]);
  assert.deepEqual(spotsOf(cooking, "lee"), [THIS], "this week has begun, so its spot stays; coming weeks go");
  assert.equal(rollForward(cooking), null);
  // Switching back to paid resumes it, again from the next complete week by default.
  const back = run(cooking, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W1 });
  assert.deepEqual(spotsOf(back, "lee"), [THIS, W1, W2, W3]);
});

test("couples pay per person for the household, and cooking per diner replaces only what it covers", t => {
  at(t, "2030-01-01");
  let g = join(base(), "couple", two, "paid");
  assert.deepEqual([g.paidSpots[W1].couple, coverage(g, "couple", W1)], [2, 2]);
  g = cook(g, "owner", one, "2030-01-07");
  assert.deepEqual(ledger(g, W1).map(l => l.cents), [1000], "two people's share of one night of five, at £25 a week each");
  let d = join(base({ contributionRule: "individual" }), "couple", two, "paid");
  d = cook(d, "couple", two, "2030-01-16");
  assert.deepEqual([d.paidSpots[W2].couple, coverage(d, "couple", W2), spotWeek(d, "couple", W2, "2030-01-01")], [1, 2, "spot"], "one cooks, one keeps a spot");
  assert.equal(rollForward(d), null);
  // A week they cook before the spot reaches it is left as arranged, though that covers only one of them: no second
  // automatic bill. The other one is covered from that week, by hand, and stays so.
  d = cook(d, "couple", two, "2030-01-29");
  jump(t, "2030-01-08");
  d = rollForward(d) ?? d;
  assert.deepEqual([spotWeek(d, "couple", W4, "2030-01-08"), d.paidSpots[W4]?.couple, coverage(d, "couple", W4)], ["cooking", undefined, 1], "partly covered, and shown so");
  d = run(d, "couple", two, "week.spots", { week: W4, count: 1 });
  assert.deepEqual([d.paidSpots[W4].couple, coverage(d, "couple", W4), member(d, "couple").spot.skipWeeks, rollForward(d)], [1, 2, [W4], null]);
});

test("never on top of owed nights or a payment to one cook, never duplicating them, and joining automatically books on it", t => {
  at(t, "2030-01-01");
  // Bo joined before roles, so needs cover to be booked, as a cook wouldn't.
  let g = join(base(), "bo", bo, undefined);
  g = cook(cook(g, "owner", one, "2030-01-15"), "owner", one, "2030-01-22");
  g = run(g, "bo", bo, "week.cover", { week: W2, spots: 0, owed: 1, owedTo: "owner" });
  // A payment to one cook for W3, as saved before paying covered your own night instead.
  g = { ...JSON.parse(JSON.stringify(g)), weekPays: [{ id: "wp-bo", week: W3, userId: "bo", toUserId: "owner", basis: "household", diners: 1, cents: 2500, at: Date.parse("2029-12-31T12:00:00Z") }] };
  g = run(g, "bo", bo, "plan.save", { cook: null, join: { dinerIds: ["bo"], mode: "pickup" } });
  g = cook(g, "owner", one, "2030-01-08");
  assert.equal(autoPlate(g, "bo", on(g, "2030-01-08"), "2030-01-01"), "cover", "not covered yet, so not booked");
  g = run(g, "bo", bo, "member.joining", { joiningRole: "paid", spot: terms(bo), from: W1 });
  assert.deepEqual(spotsOf(g, "bo"), [W1]);
  assert.deepEqual([spotWeek(g, "bo", W2, "2030-01-01"), spotWeek(g, "bo", W3, "2030-01-01")], ["covered", "covered"]);
  assert.equal(weekPays(g).length, 1);
  assert.deepEqual(ledger(g, W3).map(l => [l.kind, l.cents]), [["week", 2500]], "the one cook's weekly payment, alone");
  assert.deepEqual(on(g, "2030-01-08").rsvps.bo, { mode: "pickup", dinerIds: ["bo"], auto: true }, "their own automatic joining books on it");
  assert.deepEqual(member(g, "bo").plan.join, { dinerIds: ["bo"], mode: "pickup" });
  // Nobody gains an automatic joining preference by being let in with a spot.
  const fresh = cook(join(base(), "lee", lee, "paid"), "owner", one, "2030-01-08");
  assert.deepEqual([member(fresh, "lee").plan, on(fresh, "2030-01-08").rsvps], [undefined, {}]);
});

test("only you choose your role or spot: hosts can't, host status is separate, and paid spots can still cook", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "lee", lee, "cook");
  assert.throws(() => run(g, "owner", one, "member.joining", { userId: "bo", joiningRole: "cook" }), /Only they/);
  assert.throws(() => run(g, "owner", one, "member.spot", { userId: "lee", spot: terms(lee), from: W1 }), /Only they/);
  assert.throws(() => run(g, "stranger", one, "member.joining", { joiningRole: "cook" }), /accepted members/);
  assert.throws(() => run(g, "lee", lee, "member.spot", { spot: terms(lee), from: W1 }), /paid spot first/);
  // The owner's own role is theirs to choose, like anyone's; it's no part of hosting.
  const owner = run(g, "owner", one, "member.joining", { joiningRole: "cook" });
  assert.deepEqual([member(owner, "owner").joiningRole, member(owner, "owner").role], ["cook", "owner"]);
  g = run(g, "owner", one, "member.role", { userId: "bo", role: "host" });
  assert.deepEqual([member(g, "bo").role, member(g, "bo").joiningRole, member(g, "bo").spot.paused], ["host", "paid", undefined]);
  // A role never stops anyone cooking or hosting: Bo can still cook and host. Lee, a cook, is in for every dinner, so never
  // adds a shared spot (see "a cook is in for every dinner...").
  g = cook(g, "bo", bo, "2030-01-23");
  assert.throws(() => run(g, "lee", lee, "week.spots", { week: W2, count: 1 }), /take part as a cook/);
  assert.equal(g.paidSpots[W2]?.lee, undefined);
  // Roles of members show to members; to everyone else, nothing about them.
  assert.equal(privateGroup(g, "lee").members.find(m => m.userId === "bo").joiningRole, "paid");
  const listing = JSON.stringify(publicGroup(g, "stranger"));
  for (const secret of ["joiningRole\"", "spot\"", "weeks"]) assert.ok(!listing.includes(secret), secret);
  // A group taking cooks only keeps Bo's spot, and lets them resume it, but nobody can switch to one.
  g = run(run(g, "owner", one, "group.update", { joiningRoles: ["cook"] }), "bo", bo, "member.spot", { spot: null });
  assert.throws(() => run(g, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W1 }), /cooks only right now/);
  assert.equal(member(run(g, "bo", bo, "member.spot", { spot: terms(bo), from: W1 }), "bo").spot.paused, undefined);
});

test("the price stays as agreed while a spot is going: a new price waits for its household, and leaving ends it without leaving coming weeks owed", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, "paid");
  g = cook(g, "owner", one, "2030-01-08");
  assert.equal(ledger(g, W1).length, 1);
  const left = run(g, "bo", bo, "group.leave");
  assert.equal(left.members.some(m => m.userId === "bo"), false);
  assert.deepEqual(spotsOf(left, "bo"), []);
  assert.deepEqual(ledger(left, W1), []);
  // The price moves: the weeks Bo's spot already covers stay at the £25 agreed, one night of five, never £30.
  const repriced = run(g, "owner", one, "group.update", { weeklyPrice: 3000 });
  assert.deepEqual([ledger(repriced, W1).map(l => l.cents), spotsOf(repriced, "bo"), member(repriced, "bo").spot.cents], [[500], [W1, W2, W3], 2500]);
  // A week already under way stays owed, and has to be settled before leaving, as for any spot.
  jump(t, "2030-01-09");
  assert.throws(() => run(rollForward(g) ?? g, "bo", bo, "group.leave"), /Settle outstanding transfers/);
  // A week coming into reach gets no spot at a price Bo never agreed to: it waits for them.
  const later = rollForward(repriced) ?? repriced;
  assert.deepEqual([spotsOf(later, "bo"), spotWeek(later, "bo", W4, "2030-01-09")], [[W1, W2, W3], "price"]);
  // Only Bo carries on, and only at the price now: then that week gets its spot at £30, and the weeks before stay at £25.
  assert.throws(() => run(later, "owner", one, "member.spot", { userId: "bo", spot: terms(bo, 3000), from: W2 }), /Only they/);
  assert.throws(() => run(later, "bo", bo, "member.spot", { spot: terms(bo), from: W2 }), /changed since you looked/);
  const going = run(later, "bo", bo, "member.spot", { spot: terms(bo, 3000), from: W2 });
  assert.deepEqual([spotsOf(going, "bo"), member(going, "bo").spot.cents, member(going, "bo").spot.paused], [[W1, W2, W3, W4], 3000, undefined]);
  const cooked = cook(cook(going, "owner", one, "2030-01-15"), "owner", one, "2030-01-29");
  assert.deepEqual([ledger(cooked, W2).map(l => l.cents), ledger(cooked, W4).map(l => l.cents)], [[500], [600]]);
  assert.throws(() => run(going, "bo", bo, "member.spot", { spot: terms(bo, 3000), from: W2 }), /already going/);
});

test("groups and payments saved before joining roles are untouched: no roles guessed, no spots started, nothing rolled", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, undefined);
  g = cook(g, "owner", one, "2030-01-07");
  g = run(g, "bo", bo, "week.spots", { week: W1, count: 1 });
  g = run(g, "bo", bo, "payment.sent", { week: W1, toUserId: "owner", cents: 500, value: true });
  const saved = JSON.parse(JSON.stringify(g));
  assert.equal(rollForward(saved), null);
  assert.deepEqual(currentGroup(saved), saved);
  jump(t, "2030-02-01");
  assert.equal(rollForward(saved), null, "weeks later, still nothing to roll");
  assert.deepEqual([member(saved, "bo").joiningRole, member(saved, "bo").spot], [undefined, undefined]);
  assert.deepEqual(saved.payments.map(p => [p.key, p.cents, p.sent, p.received]), [[`${W1}|bo|owner`, 500, true, false]]);
});

test("a cook is in for every dinner without cooking, paying or owing that week, and never adds a shared spot or pays one cook for the week", t => {
  at(t, "2030-01-01");
  let g = join(join(join(base(), "lee", lee, "cook"), "bo", bo, "paid"), "couple", two, undefined);
  g = cook(g, "owner", one, "2030-01-08");
  const tue = on(g, "2030-01-08").id, pay = { toUserId: "owner", basis: "household", diners: 1, cents: 2500 };
  // Lee cooks nothing that week, and books anyway: no spot, owed night or money comes of it.
  assert.equal(coverage(g, "lee", W1), 0);
  const booked = run(g, "lee", lee, "rsvp.set", { mealId: tue, mode: "pickup", dinerIds: ["lee"] });
  assert.deepEqual([on(booked, "2030-01-08").rsvps.lee, booked.owedTurns ?? [], booked.paidSpots[W1]?.lee, ledger(booked, W1).filter(l => l.from === "lee"), weekPays(booked)],
    [{ mode: "pickup", dinerIds: ["lee"] }, [], undefined, [], []]);
  // So is asking for dinner on a night nobody has claimed: booked in when someone cooks, owing nobody.
  const asked = run(g, "lee", lee, "day.request", { date: "2030-01-09", mode: "table", dinerIds: ["lee"], owedTo: null });
  assert.deepEqual([asked.dinnerRequests.map(r => [r.userId, r.date]), asked.owedTurns ?? []], [[["lee", "2030-01-09"]], []]);
  // And joining automatically books them in, whether or not they cook that week.
  const auto = run(g, "lee", lee, "plan.save", { cook: null, join: { dinerIds: ["lee"], mode: "pickup" } });
  assert.deepEqual([on(auto, "2030-01-08").rsvps.lee, autoPlate(auto, "lee", on(auto, "2030-01-08"), "2030-01-01")], [{ mode: "pickup", dinerIds: ["lee"], auto: true }, "joined"]);
  // A household that joined before roles still needs cover to book, as ever.
  assert.throws(() => run(g, "couple", two, "rsvp.set", { mealId: tue, mode: "pickup", dinerIds: ["mo", "eli"] }), { message: "Cook, add paid spots or owe a night for these diners first." });
  // Both ways of adding spots to a week are refused for a cook, which doesn't need them.
  assert.throws(() => run(g, "lee", lee, "week.spots", { week: W1, count: 1 }),
    { message: "You take part as a cook, so you don’t need paid spots: you’re in for every dinner as you are. To take paid spots instead, switch to a paid spot in People." });
  assert.throws(() => run(g, "lee", lee, "week.cover", { week: W1, spots: 1, owed: 0 }), /take part as a cook/);
  // Paying one cook for the week, from the week or as they book, is refused: paying covers a night of their own instead.
  assert.throws(() => run(g, "lee", lee, "week.cover", { week: W1, spots: 0, owed: 0, weekPay: pay }), /no longer pays a cook for your whole week/);
  assert.throws(() => run(g, "lee", lee, "rsvp.set", { mealId: tue, mode: "pickup", dinerIds: ["lee"], weekPay: pay }), /no longer pays a cook for your whole week/);
  // A paid spot, and a household that joined before roles, take a week's spots by hand as ever.
  assert.equal(run(g, "bo", bo, "week.spots", { week: THIS, count: 1 }).paidSpots[THIS].bo, 1);
  assert.equal(run(g, "couple", two, "week.cover", { week: W1, spots: 2, owed: 0 }).paidSpots[W1].couple, 2);
  // A cook takes spots by switching to a paid spot in People, as before. Back to cooking, their booking stays.
  const paid = run(booked, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: W1 });
  assert.equal(paid.paidSpots[W1].lee, 1);
  // And a paid spot paused by switching back to cooking leaves nothing their bookings rely on.
  const back = run(paid, "lee", lee, "member.joining", { joiningRole: "cook" });
  assert.deepEqual([spotsOf(back, "lee"), on(back, "2030-01-08").rsvps.lee.mode], [[], "pickup"]);
});

test("a cook keeps spots saved before, can drop them under the usual guards, and never adds to them", t => {
  at(t, "2030-01-01");
  let g = join(base({ contributionRule: "individual" }), "couple", two, undefined);
  g = cook(cook(g, "owner", one, "2030-01-08"), "owner", one, "2030-01-16");
  // Taken by hand before choosing a role, one week's share marked sent; choosing to cook changes none of it.
  g = run(g, "couple", two, "week.spots", { week: W1, count: 1 });
  g = run(g, "couple", two, "week.spots", { week: W2, count: 2 });
  g = run(g, "couple", two, "payment.sent", { week: W1, toUserId: "owner", cents: 500, value: true });
  const marked = structuredClone(g.payments);
  g = run(g, "couple", two, "member.joining", { joiningRole: "cook" });
  assert.deepEqual([member(g, "couple").joiningRole, g.paidSpots[W1].couple, g.paidSpots[W2].couple, g.payments], ["cook", 1, 2, marked]);
  // No more, by either action.
  assert.throws(() => run(g, "couple", two, "week.spots", { week: W1, count: 2 }), /take part as a cook/);
  assert.throws(() => run(g, "couple", two, "week.cover", { week: W1, spots: 2, owed: 0 }), /take part as a cook/);
  // Full payloads keeping the count still save: owing a night for the other one of them. Paying one cook for the week
  // instead is refused, as it is for anyone.
  assert.throws(() => run(g, "couple", two, "week.cover", { week: W1, spots: 1, owed: 0, weekPay: { toUserId: "owner", basis: "diner", diners: 1, cents: 2500 } }), /no longer pays a cook for your whole week/);
  const owing = run(g, "couple", two, "week.cover", { week: W1, spots: 1, owed: 1, owedTo: "owner" });
  assert.deepEqual([owing.paidSpots[W1].couple, coverage(owing, "couple", W1), owing.payments], [1, 2, marked]);
  // Fewer, or none, before the week starts, unless that would change a marked payment.
  assert.equal(run(g, "couple", two, "week.spots", { week: W2, count: 1 }).paidSpots[W2].couple, 1);
  assert.equal(run(g, "couple", two, "week.cover", { week: W2, spots: 0, owed: 1, owedTo: "owner" }).paidSpots[W2].couple, 0);
  assert.throws(() => run(g, "couple", two, "week.spots", { week: W1, count: 0 }), /recorded transfer/);
  // Once a dinner has happened, the week's spots stay as they are, and still never grow.
  jump(t, "2030-01-09");
  assert.throws(() => run(g, "couple", two, "week.spots", { week: W1, count: 0 }), /cannot be reduced after a dinner/);
  assert.throws(() => run(g, "couple", two, "week.spots", { week: W1, count: 2 }), /take part as a cook/);
});

test("giving up a night, a Cook keeps their booking without a new payment or debt, in paid and free groups", t => {
  at(t, "2030-01-01");
  // Lee's role lets them keep Tuesday with Ada after giving up Wednesday.
  const givingUp = g => {
    g = cook(cook(join(g, "lee", lee, "cook"), "owner", one, "2030-01-08"), "lee", lee, "2030-01-09");
    g = run(g, "lee", lee, "rsvp.set", { mealId: on(g, "2030-01-08").id, mode: "pickup", dinerIds: ["lee"] });
    return replace => run(g, "lee", lee, "meal.remove", { mealId: on(g, "2030-01-09").id, replace });
  };
  const paid = givingUp(base());
  assert.throws(() => paid({ week: W1, spots: 1, owed: 0 }), /take part as a cook/);
  assert.throws(() => paid({ week: W1, weekPay: { toUserId: "owner", basis: "household", diners: 1, cents: 2500 } }), /no longer pays a cook for your whole week/);
  assert.throws(() => paid({ week: W1, spots: 0, owed: 1, owedTo: "owner" }), /week changed since you looked/);
  const given = paid();
  assert.deepEqual([on(given, "2030-01-09").cookId, given.paidSpots[W1]?.lee, on(given, "2030-01-08").rsvps.lee.mode, given.owedTurns ?? [], weekPays(given)],
    ["", undefined, "pickup", [], []]);
  // Free groups behave the same way.
  const free = givingUp(base({ weeklyPrice: 0 }));
  assert.throws(() => free({ week: W1, spots: 1, owed: 0 }), /take part as a cook/);
  assert.throws(() => free({ week: W1, weekPay: { toUserId: "owner", basis: "household", diners: 1, cents: 0 } }), /no longer pays a cook for your whole week/);
  const freeGiven = free();
  assert.deepEqual([freeGiven.owedTurns ?? [], on(freeGiven, "2030-01-08").rsvps.lee.mode], [[], "pickup"]);
});

test("practice groups keep roles and ongoing spots on the device, roll forward in view, and reject them on anyone else", t => {
  at(t, "2030-01-01");
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const mixed = "sample:peckham-potluck";
  const go = (groups, action, fields = {}) => changeDemoGroups(groups, "user-a", one, action, { groupId: mixed, ...fields });
  assert.throws(() => go([], "group.request", { joiningRole: "paid", spot: terms(one, 2000) }), /changed since you looked/);
  let groups = go([], "group.request", { joiningRole: "paid", spot: terms(one) });
  const listing = withDemoGroups({ user: { id: "user-a", name: "Ada" }, profile: one, listings: [], groups: [], inviteGroup: null }, groups).listings.find(l => l.id === mixed);
  assert.deepEqual([listing.requestRole, listing.requestSpot, listing.joiningRoles], ["paid", terms(one), ["cook", "paid"]]);
  groups = go(groups, "demo.approve");
  const me = groups[0].members.find(m => m.userId === "user-a");
  assert.deepEqual([me.joiningRole, me.spot.from, me.spot.weeks], ["paid", W1, [W1, W2, W3]]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  jump(t, "2030-01-08");
  const shown = withDemoGroups({ user: { id: "user-a", name: "Ada" }, profile: one, listings: [], groups: [], inviteGroup: null }, readDemoGroups(storage, "user-a")).groups[0];
  assert.equal(shown.paidSpots[W4]["user-a"], 1, "the practice view rolls forward too");
  groups = go(readDemoGroups(storage, "user-a"), "member.spot", { spot: null });
  saveDemoGroups(storage, "user-a", groups);
  assert.equal(readDemoGroups(storage, "user-a")[0].members.find(m => m.userId === "user-a").spot.paused, true);
  const pinned = { ...groups[0], members: groups[0].members.map(m => m.userId === "demo:host" ? { ...m, joiningRole: "paid", spot: { ...me.spot } } : m) };
  saveDemoGroups(storage, "user-a", [pinned]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [], "a role or spot on the practice host is rejected");
  const older = { ...groups[0], members: groups[0].members.map(m => { const rest = { ...m }; delete rest.joiningRole; delete rest.spot; return rest; }), requests: [] };
  saveDemoGroups(storage, "user-a", [older]);
  assert.equal(readDemoGroups(storage, "user-a").length, 1, "spaces saved before roles still load, unchosen");
});

function add(g, id, p) {
  return join(g, id, p, "cook");
}
