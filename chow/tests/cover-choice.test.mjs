import test from "node:test";
import assert from "node:assert/strict";
import { NO_DRAFT, coverChoice, coverCount, coverFacts, coverFields, coverFloor, coverOptions, coverSame, coverWeekPay, pickMix, pickWay } from "../app/lib/cover-choice.ts";
import { changeGroup, createGroup, weekPays } from "../app/lib/domain.ts";

// The "Can't cook?" sheet's one choice of how to cover a week: owing a night, a couple's two ways or a shared paid spot,
// never two at once. Paying is for one of your own cooking nights instead (see tests/night-pay.test.mjs), so paying one
// cook for the week is never offered; one saved before shows as it is, and can only stay or stop. It opens on what's
// saved, picking another way drops only unsaved picks, what can't change stays, and what it sends is what the server takes.

/** One person, per household, Bo and Cy cooking, nothing saved: patched per case. */
const facts = (patch = {}) => ({ n: 1, household: true, credits: 0, cooks: ["bo", "cy"], started: false, asCook: false, spots: 0, owed: 0, fulfilled: 0, pay: null, ...patch });
/** A payment to Bo for the week, as saved before paying covered your own night. */
const payment = (patch = {}) => ({ to: "bo", basis: "household", diners: 1, cents: 2500, fixed: false, ...patch });
const ways = f => coverOptions(f).map(o => (o.off ? `${o.way}:${o.off}` : o.way));
const draft = (patch = {}) => ({ ...NO_DRAFT, ...patch });

test("opening changes nothing and picks nothing new, and paying one cook for the week is never on offer", () => {
  const empty = facts();
  assert.deepEqual(ways(empty), ["owe", "spots"]);
  assert.deepEqual(coverChoice(empty, NO_DRAFT), { way: null, target: null, missing: "way" });
  for (const f of [facts({ owed: 1 }), facts({ spots: 1 }), facts({ pay: payment() }), facts({ n: 2, household: false, spots: 1, owed: 1 })]) {
    const open = coverChoice(f, NO_DRAFT);
    assert.equal(open.way, "now", "what's saved is first and picked");
    assert.equal(coverOptions(f)[0].way, "now");
    assert.ok(coverSame(f, open.target));
    assert.equal(coverWeekPay(f, open.target.pay), undefined, "a payment saved is left as it is");
  }
  // A draft still holding a way no longer offered, as an older screen's might, falls back to what's saved.
  assert.equal(coverChoice(facts({ owed: 1 }), draft({ way: "pay" })).way, "now");
});

test("for one person, owing a night and a shared spot are one choice: switching drops the other's unsaved pick", () => {
  const f = facts();
  let d = pickWay(NO_DRAFT, "owe");
  assert.equal(coverChoice(f, d).missing, "oweTo", "never a cook picked for you");
  d = { ...d, oweTo: "cy" };
  const owe = coverChoice(f, d).target;
  assert.deepEqual([owe, coverWeekPay(f, owe.pay)], [{ spots: 0, owed: 1, pay: "stop" }, undefined], "owing, with no payment at all");
  d = pickWay(d, "spots");
  assert.equal(d.oweTo, "");
  assert.deepEqual(coverChoice(f, d).target, { spots: 1, owed: 0, pay: "stop" });
  assert.equal(pickWay(d, "spots"), d, "picking the same way again keeps its picks");
});

test("a payment to one cook for the week saved before shows first, and can only stay or stop: another way replaces it only once saved", () => {
  const f = facts({ pay: payment() });
  assert.deepEqual(ways(f), ["now", "owe", "spots", "none"]);
  const owe = coverChoice(f, draft({ way: "owe", oweTo: "cy" })).target;
  assert.deepEqual([owe, coverWeekPay(f, owe.pay)], [{ spots: 0, owed: 1, pay: "stop" }, null]);
  assert.deepEqual(coverFields(f, owe, "w", "cy"), { week: "w", spots: 0, owed: 1, owedTo: "cy", weekPay: null, was: { toUserId: "bo", cents: 2500 } });
  const none = coverChoice(f, draft({ way: "none" })).target;
  assert.deepEqual([none, coverWeekPay(f, none.pay)], [{ spots: 0, owed: 0, pay: "stop" }, null]);
  // Marked, or its week started, it can't stop: per household it covers everyone, so there's nothing to add beside it.
  assert.deepEqual(ways(facts({ pay: payment({ fixed: true }) })), ["now"]);
});

test("what can't change stays: a started week keeps its spot, and a payment that can't stop stays beside what covers the other one of a couple", () => {
  assert.deepEqual(ways(facts({ started: true, spots: 1 })), ["now"], "one person, already covered");
  const couple = facts({ n: 2, household: false, started: true, pay: payment({ basis: "diner", fixed: true }) });
  assert.deepEqual(ways(couple), ["now", "owe", "spots"]);
  const owe = coverChoice(couple, draft({ way: "owe", oweTo: "cy" })).target;
  assert.deepEqual([owe, coverWeekPay(couple, owe.pay)], [{ spots: 0, owed: 1, pay: "keep" }, undefined]);
  assert.deepEqual(coverChoice(couple, draft({ way: "spots" })).target, { spots: 1, owed: 0, pay: "keep" });
});

test("a couple per person can cover each of them a different way; per household an owed night covers both, never one of them twice", () => {
  const f = facts({ n: 2, household: false });
  assert.deepEqual(ways(f), ["owe", "mix", "spots"]);
  assert.equal(coverChoice(f, draft({ way: "owe", oweTo: "cy" })).missing, "k", "one or both of you, chosen, never assumed");
  assert.deepEqual(coverChoice(f, draft({ way: "owe", oweTo: "cy", k: 2 })).target, { spots: 0, owed: 2, pay: "stop" });
  let d = pickWay(NO_DRAFT, "mix");
  assert.equal(coverChoice(f, d).missing, "oweTo");
  d = { ...pickMix(d, "spot+owe"), oweTo: "cy" };
  const t = coverChoice(f, d).target;
  assert.deepEqual([t, coverCount(f, t)], [{ spots: 1, owed: 1, pay: "stop" }, 2]);
  // Cooking for one of them leaves the other: one way, for them.
  assert.deepEqual(ways(facts({ n: 2, household: false, credits: 1 })), ["owe", "spots"]);
  // Per household there's nothing to mix, and an owed night can't go beside a spot that stays.
  assert.deepEqual(ways(facts({ n: 2 })), ["owe", "spots"]);
  assert.deepEqual(ways(facts({ n: 2, started: true, spots: 1 })), ["now", "owe:household", "spots"]);
  // Nobody else cooking: nobody to owe, said rather than hidden.
  assert.deepEqual(ways(facts({ cooks: [] })), ["owe:cooks", "spots"]);
});

test("no complete pick covers anyone twice, drops what can't change, or stops a payment that can't stop", () => {
  let checked = 0;
  for (const n of [1, 2]) for (const household of [true, false]) for (const started of [false, true]) {
    const pays = [null];
    for (const fixed of [false, true]) for (let diners = 1; diners <= (household ? 1 : n); diners++) {
      pays.push(payment({ basis: household ? "household" : "diner", diners, cents: 2500 * (household ? 1 : diners), fixed }));
    }
    for (const credits of household ? [0, n] : [...Array(n + 1).keys()]) for (let spots = 0; spots <= n; spots++) for (let owed = 0; owed <= (household ? 1 : n); owed++) for (const pay of pays) {
      const f = facts({ n, household, credits, started, spots, owed, pay });
      if (coverCount(f, { spots, owed, pay: "keep" }) > n) continue;
      const floor = coverFloor(f);
      for (const o of coverOptions(f)) {
        if (o.off) continue;
        for (const k of [null, ...o.ks]) for (const mix of [null, ...o.mixes]) {
          const { target, missing } = coverChoice(f, draft({ way: o.way, k, mix, oweTo: "cy" }));
          if (!target || missing) continue;
          const what = JSON.stringify({ f, way: o.way, k, mix, target });
          assert.ok(coverCount(f, target) <= n, `covered twice: ${what}`);
          assert.ok(target.spots >= floor.spots && target.owed >= floor.owed, `dropped what stays: ${what}`);
          assert.ok(target.spots <= n && target.owed <= (household ? 1 : n), what);
          assert.ok(target.pay === "keep" || target.pay === "stop", `never a new payment: ${what}`);
          if (pay?.fixed) assert.equal(target.pay, "keep", `stopped a payment that can't stop: ${what}`);
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 50);
});

test("cooks need no new weekly cover; saved spots can stay, shrink or stop without creating a debt", () => {
  const cookFacts = (patch = {}) => facts({ asCook: true, ...patch });
  // Nothing saved: no weekly payment or debt is needed to join, for singles or couples.
  assert.deepEqual(ways(cookFacts()), []);
  assert.deepEqual(coverOptions(cookFacts({ n: 2, household: false })), []);
  assert.deepEqual(coverChoice(cookFacts(), draft({ way: "spots", k: 1 })), { way: null, target: null, missing: "way" }, "a spot picked anyway is never taken");
  // A spot saved before can be kept or dropped. An obsolete owing choice changes nothing.
  const one = cookFacts({ spots: 1 });
  assert.deepEqual(ways(one), ["now", "none"]);
  assert.deepEqual(coverChoice(one, NO_DRAFT).target, { spots: 1, owed: 0, pay: "keep" });
  assert.deepEqual(coverChoice(one, draft({ way: "owe", oweTo: "bo" })).target, { spots: 1, owed: 0, pay: "keep" });
  // A couple with two can keep just one; an obsolete mixed choice changes nothing.
  const both = cookFacts({ n: 2, household: false, spots: 2 });
  assert.deepEqual(ways(both), ["now", "spots", "none"]);
  assert.deepEqual(coverOptions(both).find(o => o.way === "spots").ks, [1]);
  assert.deepEqual(coverChoice(both, draft({ way: "mix", mix: "spot+owe", oweTo: "cy" })).target, { spots: 2, owed: 0, pay: "keep" });
  // Once the week has started its spot stays; anyone else could add one for the other of them, a cook can't.
  const started = { n: 2, household: false, spots: 1, started: true };
  assert.deepEqual([ways(cookFacts(started)), ways(facts(started))], [["now"], ["now", "owe", "spots"]]);
  // Whatever is saved and picked, never more spots than saved.
  let checked = 0;
  for (const n of [1, 2]) for (const household of [true, false]) for (const begun of [false, true]) for (let spots = 0; spots <= n; spots++) for (let owed = 0; owed <= (household ? 1 : n); owed++) {
    const f = cookFacts({ n, household, started: begun, spots, owed });
    if (coverCount(f, { spots, owed, pay: "keep" }) > n) continue;
    for (const o of coverOptions(f)) for (const k of [null, ...o.ks]) for (const mix of [null, ...o.mixes]) {
      const { target } = coverChoice(f, draft({ way: o.way, k, mix, oweTo: "cy" }));
      if (!target) continue;
      assert.ok(target.spots <= spots, JSON.stringify({ f, way: o.way, k, mix, target }));
      assert.ok(target.owed <= owed, "weekly cover never adds an owed night for a cook");
      checked++;
    }
  }
  assert.ok(checked > 20);
});

/* ---------- what the sheet sends, as the server takes it ---------- */

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id = "couple", profile = two) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const cook = (g, who, p, date, seats = 6) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats });
const paid = g => weekPays(g).map(p => [p.week, p.userId, p.toUserId, p.basis, p.diners, p.cents]);
const owedTo = (g, who) => (g.owedTurns ?? []).filter(t => t.userId === who).map(t => t.toUserId);
/** Saving `d` as the sheet does: the week it picks, sent with "week.cover". */
function save(g, who, p, day, d) {
  const f = coverFacts(g, who, W, day);
  const { target, missing } = coverChoice(f, d);
  assert.equal(missing, "");
  assert.ok(!coverSame(f, target), "a change to save");
  return run(g, who, p, "week.cover", coverFields(f, target, W, d.oweTo));
}

// The clock starts on Tuesday 1 January 2030. The week in question runs Tuesday 8 to Friday 11 January.
const W = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09", FRI = "2030-01-11";

test("on its own, owing Ada a night, then a shared spot instead, each saved as one change", t => {
  at(t, "2030-01-01");
  let g = cook(add(base(), "bo", bo), "owner", one, WED);
  assert.deepEqual(ways(coverFacts(g, "bo", W, "2030-01-01")), ["owe", "spots"]);
  g = save(g, "bo", bo, "2030-01-01", draft({ way: "owe", oweTo: "owner" }));
  assert.deepEqual([owedTo(g, "bo"), g.paidSpots[W]?.bo ?? 0, paid(g)], [["owner"], 0, []]);
  const f = coverFacts(g, "bo", W, "2030-01-01");
  assert.ok(coverSame(f, coverChoice(f, NO_DRAFT).target), "reopened, it shows the owed night and changes nothing");
  g = save(g, "bo", bo, "2030-01-01", draft({ way: "spots", k: 1 }));
  assert.deepEqual([owedTo(g, "bo"), g.paidSpots[W].bo], [[], 1], "the owed night goes as the spot is saved");
});

test("a couple per person, a spot for one and Cy owed a night for the other, then two owed nights instead", t => {
  at(t, "2030-01-01");
  let g = add(add(base({ contributionRule: "individual" })), "cy", cy);
  g = cook(cook(g, "owner", one, TUE), "cy", cy, FRI);
  assert.deepEqual(ways(coverFacts(g, "couple", W, "2030-01-01")), ["owe", "mix", "spots"]);
  g = save(g, "couple", two, "2030-01-01", draft({ way: "mix", mix: "spot+owe", oweTo: "cy" }));
  assert.deepEqual([g.paidSpots[W].couple, owedTo(g, "couple")], [1, ["cy"]]);
  g = save(g, "couple", two, "2030-01-01", draft({ way: "owe", oweTo: "owner", k: 2 }));
  assert.deepEqual([g.paidSpots[W].couple, owedTo(g, "couple")], [0, ["cy", "owner"]]);
});

test("a payment to one cook for the week saved before shows as it is: before the week starts it stops as another way is saved, after it stays beside them", t => {
  at(t, "2030-01-01");
  let g = add(add(base({ contributionRule: "individual" })), "cy", cy);
  g = cook(cook(g, "owner", one, TUE), "cy", cy, FRI);
  // As saved before paying covered your own night instead: Mo and Eli pay Ada for one of them, for the week.
  g = JSON.parse(JSON.stringify(g));
  g.weekPays = [{ id: "wp", week: W, userId: "couple", toUserId: "owner", basis: "diner", diners: 1, cents: 2500, at: 1 }];
  const f = coverFacts(g, "couple", W, "2030-01-01");
  assert.deepEqual([f.pay, ways(f)], [{ to: "owner", basis: "diner", diners: 1, cents: 2500, fixed: false }, ["now", "owe", "mix", "spots", "none"]]);
  // Owing two nights instead stops it, in the same save, as it was shown.
  const owed = save(g, "couple", two, "2030-01-01", draft({ way: "owe", oweTo: "cy", k: 2 }));
  assert.deepEqual([paid(owed), owedTo(owed, "couple")], [[], ["cy", "cy"]]);
  // Once the week has started it stays, and the other one of them is covered beside it.
  jump(t, WED);
  const fixed = coverFacts(g, "couple", W, WED);
  assert.deepEqual([fixed.pay.fixed, ways(fixed)], [true, ["now", "owe", "spots"]]);
  const beside = save(g, "couple", two, WED, draft({ way: "owe", oweTo: "cy" }));
  assert.deepEqual([paid(beside), owedTo(beside, "couple")], [paid(g), ["cy"]]);
});

test("cooks can stop old spots without replacing them with a payment or debt", t => {
  at(t, "2030-01-01");
  let g = cook(add(add(base({ contributionRule: "individual" })), "bo", bo), "owner", one, TUE);
  // Spots taken by hand before choosing a role; then both households choose to cook.
  g = run(g, "couple", two, "week.spots", { week: W, count: 2 });
  assert.equal(coverFacts(g, "couple", W, "2030-01-01").asCook, false, "not chosen yet: spots as ever");
  for (const [id, p] of [["couple", two], ["bo", bo]]) g = run(g, id, p, "member.joining", { joiningRole: "cook" });
  assert.deepEqual(ways(coverFacts(g, "bo", W, "2030-01-01")), []);
  const f = coverFacts(g, "couple", W, "2030-01-01");
  assert.deepEqual([f.asCook, ways(f)], [true, ["now", "spots", "none"]]);
  // Keeping just one saves; stopping it needs no replacement cover.
  const fewer = save(g, "couple", two, "2030-01-01", draft({ way: "spots", k: 1 }));
  assert.equal(fewer.paidSpots[W].couple, 1);
  assert.deepEqual(ways(coverFacts(fewer, "couple", W, "2030-01-01")), ["now", "none"]);
  const stopped = save(fewer, "couple", two, "2030-01-01", draft({ way: "none" }));
  assert.deepEqual([stopped.paidSpots[W].couple, owedTo(stopped, "couple"), paid(stopped)], [0, [], []]);
});
