import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup, currentGroup, privateGroup, publicGroup, spotWeek } from "../app/lib/domain.ts";
import { OWNER_SPOT, PLUS_SPOT, markPlus, plusFree, plusHolders, pricesSpots, runsPaid, spotTaker } from "../app/lib/plus-spots.ts";

// What waits on a group owner's chow host (app/lib/plus-spots.ts), read off the group before and after a change: a spot
// that costs being taken, by anyone, so every way of taking one names the household taking it (which needs nothing
// itself: the route asks the owner's chow host, and marks the spot), and nothing else does: not a free spot, not a host's
// part in it, not pausing or owing, and never what rolling forward puts in a week by itself. And a price put on the
// group's spots, which is the owner's to pay for too.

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
const ask = (g, id, p, role, extra = {}) => run(g, id, p, "group.request", { inviteCode: g.inviteCode, ...(role ? { joiningRole: role } : {}), ...(role === "paid" ? { spot: terms(p, g.weeklyPrice) } : {}), ...extra });
const approve = (g, id, p) => run(g, "owner", one, "request.approve", { userId: id }, p);
const join = (g, id, p, role) => approve(ask(g, id, p, role), id, p);
const member = (g, id) => g.members.find(m => m.userId === id);
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const book = (g, who, p, date) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode: "pickup", dinerIds: p.diners.map(d => d.id) });
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
/** The change, and who takes a paid spot by it: `[next, taker]`. */
const change = (g, who, p, action, data, applicant) => { const next = run(g, who, p, action, data, applicant); return [next, spotTaker(g, next, who)]; };
const needs = (g, who, p, action, data, applicant) => change(g, who, p, action, data, applicant)[1];

// The clock starts on Tuesday 1 January 2030. This week began on 31 December; the next complete week is 7 January.
const THIS = "2029-12-31", W1 = "2030-01-07", W2 = "2030-01-14", W3 = "2030-01-21", W4 = "2030-01-28";
const MON = "2030-01-07", WED = "2030-01-09", THU = "2030-01-10";

test("asking to join with a paid spot takes one, up front; a cook, a free spot and a withdrawal take nothing", t => {
  at(t, "2030-01-01");
  const g = base();
  // The two lines the server and the screens share: the owner's, who can get chow host, and everyone else's, who can't.
  assert.deepEqual([PLUS_SPOT, OWNER_SPOT], ["Paid spots need chow host.", "Paid spots are off here until the group’s owner is on chow host."]);
  const [asked, taker] = change(g, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: "paid", spot: terms(bo) });
  assert.deepEqual(taker, { who: "bo", ongoing: false }, "nothing is going yet: there is no spot to mark");
  assert.equal(needs(g, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" }), null);
  assert.equal(needs(g, "bo", bo, "group.request", { inviteCode: g.inviteCode }), null, "an older screen's request chooses nothing");
  // A "Free spot" is still the paid role: every check is on what it costs.
  const free = base({ weeklyPrice: 0 });
  assert.equal(needs(free, "bo", bo, "group.request", { inviteCode: free.inviteCode, joiningRole: "paid", spot: terms(bo, 0) }), null);
  // Asked again, it is a new request, and waits again; taking it back never does.
  t.mock.timers.tick(60_000);
  assert.deepEqual(needs(asked, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: "paid", spot: terms(bo), message: "Hello again" }), { who: "bo", ongoing: false });
  assert.equal(needs(asked, "bo", bo, "request.withdraw"), null);
  // Changed to a paid one from a cook's, even in the very same moment.
  const asCook = ask(g, "lee", lee, "cook");
  assert.deepEqual(needs(asCook, "lee", lee, "group.request", { inviteCode: g.inviteCode, joiningRole: "paid", spot: terms(lee) }), { who: "lee", ongoing: false });
  // Somebody else's waiting request is nobody's change: another household asking as a cook needs nothing.
  assert.equal(needs(asked, "lee", lee, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" }), null);
});

test("an approval names the applicant, whoever let them in, and starts the spot the route marks", t => {
  at(t, "2030-01-01");
  const asked = ask(base(), "bo", bo, "paid");
  const [g, taker] = change(asked, "owner", one, "request.approve", { userId: "bo" }, bo);
  assert.deepEqual(taker, { who: "bo", ongoing: true });
  assert.deepEqual([member(g, "bo").spot.from, member(g, "bo").spot.plusplus, member(g, "bo").spot.plus], [W1, undefined, undefined], "the rules know nothing of chow host: the route marks it");
  assert.equal(needs(asked, "owner", one, "request.decline", { userId: "bo" }), null);
  assert.equal(needs(ask(base(), "lee", lee, "cook"), "owner", one, "request.approve", { userId: "lee" }, lee), null, "a cook let in");
  assert.equal(needs(ask(base(), "lee", lee), "owner", one, "request.approve", { userId: "lee" }, lee), null, "an older request, with no role and no spot");
  const free = ask(base({ weeklyPrice: 0 }), "bo", bo, "paid");
  assert.equal(needs(free, "owner", one, "request.approve", { userId: "bo" }, bo), null, "a free spot");
  // Once they're in, the host's later changes are the host's own: their spot is not started again by them.
  assert.equal(needs(g, "owner", one, "group.update", { description: "Soup on Mondays" }), null);
  assert.equal(needs(g, "owner", one, "member.role", { userId: "bo", role: "host" }), null);
});

test("starting your own ongoing spot takes one: taking it, switching to it, this week too, and a host or the owner like anyone", t => {
  at(t, "2030-01-01");
  const g = join(join(base(), "lee", lee, "cook"), "bo", bo);
  const start = (from) => ({ joiningRole: "paid", spot: terms(lee), from });
  assert.deepEqual(needs(g, "lee", lee, "member.joining", start(W1)), { who: "lee", ongoing: true }, "a cook switching");
  assert.deepEqual(needs(g, "bo", bo, "member.joining", { ...start(W1), spot: terms(bo) }), { who: "bo", ongoing: true }, "no role yet, choosing a paid spot");
  const [now, taker] = change(g, "lee", lee, "member.joining", start(THIS));
  assert.deepEqual([taker, now.paidSpots[THIS].lee], [{ who: "lee", ongoing: true }, 1], "this week too: its spots are the ongoing spot's, so it is marked");
  assert.deepEqual(needs(g, "owner", one, "member.joining", { joiningRole: "paid", spot: terms(one), from: W1 }), { who: "owner", ongoing: true });
  // Choosing to cook, and switching back to cooking, never.
  assert.equal(needs(g, "bo", bo, "member.joining", { joiningRole: "cook" }), null);
  assert.equal(needs(now, "lee", lee, "member.joining", { joiningRole: "cook" }), null);
  // In a group whose spots are free, nor does a spot.
  const free = join(base({ weeklyPrice: 0 }), "lee", lee, "cook");
  assert.equal(needs(free, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee, 0), from: W1 }), null);
});

test("resuming a paused spot and carrying on at a new price take one; pausing never does, and a new price takes nobody's spot", t => {
  at(t, "2030-01-01");
  const g = join(base(), "bo", bo, "paid");
  const [paused, pausing] = change(g, "bo", bo, "member.spot", { spot: null });
  assert.deepEqual([pausing, member(paused, "bo").spot.paused], [null, true]);
  assert.deepEqual(needs(paused, "bo", bo, "member.spot", { spot: terms(bo), from: W1 }), { who: "bo", ongoing: true }, "resumed in the same moment it paused, even");
  // A new price: the host's change takes no spot (it waits on the owner's chow host as a price, see pricesSpots below),
  // and the spot holds until its household carries on.
  const [dearer, pricing] = change(g, "owner", one, "group.update", { weeklyPrice: 3000 });
  assert.deepEqual([pricing, pricesSpots(g, dearer)], [null, true]);
  assert.deepEqual(needs(dearer, "bo", bo, "member.spot", { spot: terms(bo, 3000), from: W1 }), { who: "bo", ongoing: true }, "carrying on at the new price");
  // Free, then priced: the free spot that was going took nothing; carrying on at a price does.
  const free = join(base({ weeklyPrice: 0 }), "bo", bo, "paid");
  const priced = run(free, "owner", one, "group.update", { weeklyPrice: 2500 });
  assert.equal(spotTaker(free, priced, "owner"), null);
  assert.deepEqual(needs(priced, "bo", bo, "member.spot", { spot: terms(bo), from: W1 }), { who: "bo", ongoing: true });
  // Priced, then free: carrying on at nothing takes nothing.
  const freed = run(g, "owner", one, "group.update", { weeklyPrice: 0 });
  assert.equal(needs(freed, "bo", bo, "member.spot", { spot: terms(bo, 0), from: W1 }), null);
});

test("adding paid spots to a week by hand takes them; lowering them, owing a night and free spots never do", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "couple", two), "lee", lee);
  g = cook(g, "owner", one, WED);
  assert.deepEqual(needs(g, "lee", lee, "week.spots", { week: W1, count: 1 }), { who: "lee", ongoing: false }, "the older paid-only form");
  const [one_, first] = change(g, "couple", two, "week.cover", { week: W1, spots: 1, owed: 0 });
  assert.deepEqual(first, { who: "couple", ongoing: false });
  assert.deepEqual(needs(one_, "couple", two, "week.cover", { week: W1, spots: 2, owed: 0 }), { who: "couple", ongoing: false }, "one more is one more");
  assert.equal(needs(one_, "couple", two, "week.cover", { week: W1, spots: 1, owed: 0 }), null, "saved again as it is");
  assert.equal(needs(one_, "couple", two, "week.cover", { week: W1, spots: 0, owed: 0 }), null, "lowered");
  assert.equal(needs(g, "couple", two, "week.cover", { week: W1, spots: 0, owed: 1, owedTo: "owner" }), null, "a night owed");
  assert.equal(needs(one_, "couple", two, "week.cover", { week: W1, spots: 0, owed: 1, owedTo: "owner" }), null, "a spot swapped for a night owed");
  // Someone else's spots that week are theirs: Lee booking on their own cover adds nothing.
  const both = run(one_, "lee", lee, "week.spots", { week: W1, count: 1 });
  assert.equal(needs(both, "lee", lee, "rsvp.set", { mealId: on(both, WED).id, mode: "pickup", dinerIds: ["lee"] }), null);
  // Where spots are free there is nothing to wait on.
  const free = join(base({ weeklyPrice: 0 }), "lee", lee);
  assert.equal(needs(free, "lee", lee, "week.spots", { week: W1, count: 1 }), null);
  assert.equal(needs(free, "lee", lee, "week.cover", { week: W1, spots: 1, owed: 0 }), null);
});

test("keeping your plates with spots as you give up a night takes them; letting them go or owing a night doesn't", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, THU);
  const booked = book(g, "bo", bo, WED);
  const giveUp = (from, replace) => needs(from, "bo", bo, "meal.remove", { mealId: on(from, THU).id, ...(replace ? { replace } : {}) });
  assert.deepEqual(giveUp(booked, { week: W1, spots: 1, owed: 0 }), { who: "bo", ongoing: false });
  assert.equal(giveUp(booked, { week: W1, spots: 0, owed: 1, owedTo: "owner" }), null);
  assert.equal(giveUp(g), null, "nothing booked: nothing to keep");
  // Skipping your usual night, the same: the spots are added by hand, as you give it up.
  let u = join(base(), "bo", bo);
  u = run(u, "bo", bo, "venue.add", { name: "Bo's", address: "Elsewhere", area: "Camden", lat: 51.5, lng: -0.1 });
  u = run(u, "bo", bo, "plan.save", { cook: { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  u = book(cook(u, "owner", one, WED), "bo", bo, WED);
  const skip = (replace) => needs(u, "bo", bo, "plan.skipWeek", { week: W1, skip: true, ...(replace ? { replace } : {}) });
  assert.deepEqual(skip({ week: W1, spots: 1, owed: 0 }), { who: "bo", ongoing: false });
  assert.equal(skip({ week: W1, spots: 0, owed: 1, owedTo: "owner" }), null);
  // A week with no plate of theirs riding on it just goes.
  assert.equal(needs(u, "bo", bo, "plan.skipWeek", { week: W2, skip: true }), null);
});

test("everything that takes no spot names nobody: settings, chat, leaving, being removed, a household nobody let in", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "lee", lee, "cook");
  g = cook(g, "owner", one, MON);
  assert.equal(needs(g, "owner", one, "group.update", { nights: [0, 1, 2], maxDiners: 12 }), null);
  assert.equal(needs(g, "bo", bo, "chat.send", { text: "hi" }), null);
  assert.equal(needs(g, "bo", bo, "rsvp.set", { mealId: on(g, MON).id, mode: "pickup", dinerIds: ["bo"] }), null, "booked on the spot they already have");
  assert.equal(needs(g, "bo", bo, "group.leave"), null);
  assert.equal(needs(g, "owner", one, "member.remove", { userId: "bo" }), null);
  assert.equal(needs(g, "lee", lee, "meal.save", { date: WED, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 }), null);
  // Nobody is named who isn't there to be: the same group before and after names no one, whoever asks.
  for (const who of ["owner", "bo", "lee", "stranger", ""]) assert.equal(spotTaker(g, g, who), null, who);
});

test("rolling forward never counts: the weeks an ongoing spot puts spots in are nobody's change, however stale the copy saved", t => {
  at(t, "2030-01-01");
  let g = join(base(), "bo", bo, "paid");
  g = cook(g, "owner", one, "2030-02-07");
  assert.deepEqual(member(g, "bo").spot.weeks, [W1, W2, W3]);
  // Nobody opens the group for 35 days. Bo's next change finds five more weeks covered by the roll, and books on one.
  jump(t, "2030-02-05");
  const [late, booking] = change(g, "bo", bo, "rsvp.set", { mealId: on(g, "2030-02-07").id, mode: "pickup", dinerIds: ["bo"] });
  assert.deepEqual(Object.keys(late.paidSpots).filter(w => late.paidSpots[w].bo && !g.paidSpots[w]?.bo), [W4, "2030-02-04", "2030-02-11", "2030-02-18", "2030-02-25"]);
  assert.equal(booking, null);
  assert.equal(needs(g, "owner", one, "chat.send", { text: "anyone there?" }), null, "nor is it the next person's to answer for");
  assert.deepEqual(late.paidSpots, currentGroup(g).paidSpots, "the same spots anyone would have been shown");

  // A copy saved a day behind: on Monday a new week comes into reach, and Bo saves that week's cover exactly as the
  // roll just made it. By hand now, so the week is off the spot's list, and still nothing was added.
  jump(t, "2030-01-06");
  let s = join(base(), "bo", bo, "paid");
  assert.equal(s.paidSpots[W4]?.bo, undefined);
  jump(t, "2030-01-07");
  const [same, saving] = change(s, "bo", bo, "week.cover", { week: W4, spots: 1, owed: 0 });
  assert.deepEqual([same.paidSpots[W4].bo, member(same, "bo").spot.weeks.includes(W4), member(same, "bo").spot.skipWeeks], [1, false, [W4]]);
  assert.equal(saving, null);
  // Lowered by hand and raised again, that one is theirs.
  const none = run(same, "bo", bo, "week.cover", { week: W4, spots: 0, owed: 0 });
  assert.deepEqual(needs(none, "bo", bo, "week.cover", { week: W4, spots: 1, owed: 0 }), { who: "bo", ongoing: false });

  // The ongoing spot stepping aside for a night they cook, then taking the week over as they give it up: its own
  // doing in that very change, on terms already agreed.
  s = cook(s, "bo", bo, "2030-01-16");
  assert.deepEqual([s.paidSpots[W2].bo, spotWeek(s, "bo", W2, "2030-01-07")], [0, "cooking"]);
  const [back, givingUp] = change(s, "bo", bo, "meal.remove", { mealId: on(s, "2030-01-16").id });
  assert.deepEqual([back.paidSpots[W2].bo, spotWeek(back, "bo", W2, "2030-01-07")], [1, "spot"]);
  assert.equal(givingUp, null);
});

test("spots added by hand to a week a paused spot still holds are by hand: the spot's list of weeks excuses only weeks new to it", t => {
  at(t, "2030-01-01");
  // Per diner: a night cooked covers one of a couple, so their spot there shrinks to the other one's.
  let g = join(base({ contributionRule: "individual" }), "couple", two, "paid");
  g = cook(g, "owner", one, MON);
  g = book(g, "couple", two, MON);
  g = cook(g, "couple", two, WED);
  assert.deepEqual([g.paidSpots[W1].couple, member(g, "couple").spot.weeks], [1, [W1, W2, W3]]);
  // Paused, it lets go of the weeks nothing relies on, and holds the one their own booking does.
  g = run(g, "couple", two, "member.spot", { spot: null });
  assert.deepEqual([member(g, "couple").spot.paused, member(g, "couple").spot.weeks, g.paidSpots[W1].couple], [true, [W1], 1]);
  // Giving up their night, they keep Monday's plates with one more spot, in a week still on the spot's list.
  const [kept, taker] = change(g, "couple", two, "meal.remove", { mealId: on(g, WED).id, replace: { week: W1, spots: 1, owed: 0 } });
  assert.deepEqual([kept.paidSpots[W1].couple, member(kept, "couple").spot.weeks], [2, [W1]]);
  assert.deepEqual(taker, { who: "couple", ongoing: false });
});

test("the mark: set on a spot that started under the gate, kept through a pause, and gone when it starts again", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "lee", lee, "paid");
  assert.deepEqual(plusHolders(g), [], "spots going from before, or where nothing was needed, are nobody's to pause");
  markPlus(g, "bo");
  assert.deepEqual([member(g, "bo").spot.plusplus, member(g, "lee").spot.plusplus, plusHolders(g)], [true, undefined, ["bo"]]);
  assert.equal("plus" in member(g, "bo").spot, false, "the mark is chow host's: the one chow Plus left is never made again");
  markPlus(g, "owner");
  markPlus(g, "nobody");
  assert.deepEqual([member(g, "owner").spot, plusHolders(g)], [undefined, ["bo"]], "no spot, no mark");
  // It rides through every other change, and through rolling forward.
  g = run(g, "owner", one, "chat.send", { text: "hi" });
  jump(t, "2030-01-08");
  assert.deepEqual([plusHolders(currentGroup(g)), member(currentGroup(g), "bo").spot.weeks.includes(W4)], [["bo"], true]);
  // Its own household sees it; what paused a spot is between that household and the group's owner, who is shown no
  // more of it than anyone else.
  assert.equal(member(privateGroup(g, "bo"), "bo").spot.plusplus, true);
  for (const who of ["lee", "owner"]) assert.equal("plusplus" in member(privateGroup(g, who), "bo").spot, false, who);
  assert.equal(member(g, "bo").spot.plusplus, true, "the group itself is left as it was");
  // Paused it keeps the mark and is nobody's to pause again; started again it is a fresh spot, with none.
  g = run(g, "bo", bo, "member.spot", { spot: null });
  assert.deepEqual([member(g, "bo").spot.plusplus, plusHolders(g)], [true, []]);
  assert.equal("plusplus" in member(privateGroup(g, "lee"), "bo").spot, false, "paused, least of all");
  g = run(g, "bo", bo, "member.spot", { spot: terms(bo), from: "2030-01-14" });
  assert.deepEqual([member(g, "bo").spot.paused, "plusplus" in member(g, "bo").spot, plusHolders(g)], [undefined, false, []]);
  // Marked by hand-added spots? Never: only a change that starts the ongoing spot says `ongoing`.
  markPlus(g, "lee");
  g = run(g, "lee", lee, "member.joining", { joiningRole: "cook" });
  assert.deepEqual(plusHolders(g), [], "switched to cooking, it is paused");
  const back = run(g, "lee", lee, "member.joining", { joiningRole: "paid", spot: terms(lee), from: "2030-01-14" });
  assert.equal("plusplus" in member(back, "lee").spot, false);
});

test("the mark chow Plus left, when a household held one for itself, means nothing now: it pauses nothing and is shown to nobody", t => {
  at(t, "2030-01-01");
  let g = join(join(base(), "bo", bo, "paid"), "lee", lee, "paid");
  // Bo's spot as it was saved while a household's own chow Plus was what a paid spot needed.
  member(g, "bo").spot.plus = true;
  assert.deepEqual(plusHolders(g), [], "what was agreed then carries on, whatever the owner is on");
  // Nobody is shown it, its own household included, and the group itself is left as it was.
  for (const who of ["bo", "lee", "owner"]) assert.equal("plus" in member(privateGroup(g, who), "bo").spot, false, who);
  assert.equal(member(g, "bo").spot.plus, true);
  // It rides along unread: through other changes, a pause, and rolling forward.
  g = run(g, "owner", one, "chat.send", { text: "hi" });
  jump(t, "2030-01-08");
  assert.deepEqual([member(currentGroup(g), "bo").spot.plus, plusHolders(currentGroup(g))], [true, []]);
  // Beside chow host's own mark, as a spot would carry both only by hand: the new one counts, and only it is shown, to its household.
  markPlus(g, "bo");
  assert.deepEqual([plusHolders(g), member(privateGroup(g, "bo"), "bo").spot.plusplus, "plus" in member(privateGroup(g, "bo"), "bo").spot], [["bo"], true, false]);
  const seen = member(privateGroup(g, "lee"), "bo").spot;
  assert.deepEqual(["plus" in seen, "plusplus" in seen, seen.cents], [false, false, 2500], "and to everyone else, neither: the spot itself as ever");
  // Started again, a fresh spot has neither.
  g = run(run(g, "bo", bo, "member.spot", { spot: null }), "bo", bo, "member.spot", { spot: terms(bo), from: "2030-01-14" });
  assert.deepEqual(["plus" in member(g, "bo").spot, "plusplus" in member(g, "bo").spot], [false, false]);
});

test("a group runs paid spots when they cost and it isn't a home kitchen in California: whole, or as a listing", () => {
  const CA = { name: "Ada's", address: "42 Private Road", area: "Echo Park", lat: 34.0522, lng: -118.2437 };
  const london = base(), free = base({ weeklyPrice: 0 }), ca = base({ venue: CA, currency: "USD" }), caFree = base({ venue: CA, weeklyPrice: 0 });
  assert.deepEqual([london, free, ca, caFree].map(runsPaid), [true, false, false, false]);
  assert.deepEqual([london, free, ca, caFree].map(plusFree), [false, false, true, false], "free spots are nobody's to exempt: there is nothing to run");
  // A listing says the same, by the server's word (its places are rounded for the map).
  assert.deepEqual([london, free, ca, caFree].map(g => runsPaid(publicGroup(g))), [true, false, false, false]);
});

test("pricing the spots waits on the owner's chow host: a price set, or changed, or a new currency; never making them free, or any other setting", t => {
  at(t, "2030-01-01");
  const priced = base(), free = base({ weeklyPrice: 0 });
  const set = (g, patch, who = "owner", p = one) => pricesSpots(g, run(g, who, p, "group.update", patch));
  // Free to paid, and one price to another, up or down.
  assert.equal(set(free, { weeklyPrice: 2500 }), true);
  assert.equal(set(priced, { weeklyPrice: 3000 }), true);
  assert.equal(set(priced, { weeklyPrice: 2000 }), true);
  // The same amount in another currency is another price (a group nobody has committed to can still change it).
  assert.equal(set(priced, { currency: "EUR" }), true);
  assert.equal(set(free, { currency: "EUR" }), false, "nothing costs: a currency alone prices nothing");
  // Made free, saved again at the price it has, or anything else a host sets: nothing.
  assert.equal(set(priced, { weeklyPrice: 0, joiningRoles: ["cook", "paid"] }), false);
  assert.equal(set(priced, { weeklyPrice: 2500 }), false);
  assert.equal(set(priced, { description: "Soup on Mondays", nights: [0, 1, 2], maxDiners: 12, listed: false }), false);
  assert.equal(pricesSpots(priced, priced), false);
  // Whoever of the hosts sets it: the question is only ever what the change does. And it takes nobody's spot.
  const hosted = run(join(priced, "lee", lee, "cook"), "owner", one, "member.role", { userId: "lee", role: "host" });
  const dearer = run(hosted, "lee", lee, "group.update", { weeklyPrice: 3000 });
  assert.deepEqual([pricesSpots(hosted, dearer), spotTaker(hosted, dearer, "lee")], [true, null]);
  // Nor is a spot taken, a request, a pause or a roll ever a price.
  const asked = ask(priced, "bo", bo, "paid");
  const joined = approve(asked, "bo", bo);
  assert.deepEqual([pricesSpots(priced, asked), pricesSpots(asked, joined), pricesSpots(joined, run(joined, "bo", bo, "member.spot", { spot: null }))], [false, false, false]);
  jump(t, "2030-01-08");
  assert.equal(pricesSpots(joined, currentGroup(joined)), false);
  // A home kitchen in California prices its spots as it likes: no chow host is ever asked of it.
  const ca = base({ venue: { name: "Ada's", address: "42 Private Road", area: "Echo Park", lat: 34.0522, lng: -118.2437 }, currency: "USD" });
  assert.equal(set(ca, { weeklyPrice: 4000 }), false);
  assert.equal(set(base({ venue: ca.venues[0], weeklyPrice: 0, currency: "USD" }), { weeklyPrice: 4000 }), false, "nor to start costing there");
});
