import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, coverage, createGroup, ledger, paidPlates, privateGroup, publicGroup, rollForward, weekPays } from "../app/lib/domain.ts";
import { readDemoGroups, saveDemoGroups, changeDemoGroups } from "../app/lib/demo-groups.ts";

// A payment for one dinner, saved before paying the cook covered the week, could once be made to cover that whole week
// instead. Paying now covers your own cooking night (see tests/night-pay.test.mjs), so that's refused from any screen:
// the payment stays for its own dinner. One made to cover its week before stays exactly as it was, mark and all.
// tests/household-pay.test.mjs covers payments for one dinner as saved.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "sakura", diners: [{ id: "cy", name: "Cy", diet: "" }] };
// £25 a week and four dinner nights, Tuesday to Friday.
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
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date, seats = 6) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds });
/** Asking for `who`'s payment for `mealId` to cover its week, as older screens did, exactly as they showed it. */
const widen = (g, who, p, mealId, shown) => run(g, who, p, "payment.widen", { mealId, ...shown });
const paid = g => weekPays(g).map(p => [p.week, p.userId, p.toUserId, p.basis, p.diners, p.cents]);
const saved = g => (g.dinnerPays ?? []).map(p => [p.mealId, p.userId, p.diners, p.basis]);
const lines = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId]);
const marked = (g, week = W) => ledger(g, week).map(l => [l.from, l.to, l.cents, l.kind ?? l.mealId, l.sent, l.received]);
/** When the older version agreed each payment for one dinner. */
const AT = Date.parse("2029-12-30T12:00:00Z");
/**
 * As an older version saved a payment for `date`'s dinner only: `who`'s plate there, `diners` of them paid for, on
 * `basis` (none, as saved before households paid once, means per diner).
 */
function paidDinner(g, who, date, dinerIds, diners, basis) {
  const s = JSON.parse(JSON.stringify(g));
  on(s, date).rsvps[who] = { mode: "table", dinerIds };
  s.dinnerPays = [...(s.dinnerPays ?? []), { mealId: on(s, date).id, userId: who, diners, at: AT, ...(basis ? { basis } : {}) }];
  return s;
}
/** As saved once `who`'s payment for `date`'s dinner was made to cover its week: the same transfer, on the week's line, marked as it was. */
function widened(g, who, date, dinerIds, shown, mark = {}) {
  const s = JSON.parse(JSON.stringify(g));
  const d = on(s, date);
  d.rsvps[who] = { mode: "table", dinerIds };
  s.weekPays = [...(s.weekPays ?? []), { id: `wp-${who}`, week: W, userId: who, toUserId: shown.toUserId, basis: shown.basis, diners: shown.diners, cents: shown.cents,
    at: Date.parse("2030-01-01T12:00:00Z"), fromDinner: { mealId: d.id, date, at: AT } }];
  if (mark.sent || mark.received) {
    s.payments = [...s.payments, { key: `${W}|${who}|${shown.toUserId}|week`, week: W, from: who, to: shown.toUserId, cents: shown.cents, sent: !!mark.sent, received: !!mark.received, kind: "week" }];
  }
  return s;
}
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => e.status === code && pattern.test(e.message), String(pattern));
  assert.equal(JSON.stringify(g), before);
}
/** Mo and Eli's £25 to Ada, once for the household, unmarked. */
const HOUSEHOLD = { toUserId: "owner", basis: "household", diners: 2, cents: 2500, sent: false, received: false };
const STAYS = /stays for its own dinner/;

// The clock starts on Tuesday 1 January 2030. The week in question runs Monday 7 to Friday 11 January; W2 is the next.
const W = "2030-01-07", WED = "2030-01-09", FRI = "2030-01-11";
const W2 = "2030-01-14", TUE2 = "2030-01-15";

test("making a payment for one dinner cover its whole week is refused, whoever asks and however: it stays for its own dinner, marked as it is", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, FRI);
  const wed = on(g, WED).id;
  const legacy = paidDinner(g, "couple", WED, ["mo", "eli"], 2, "household");
  assert.deepEqual(lines(legacy), [["couple", "owner", 2500, wed]]);
  const sent = run(legacy, "couple", two, "payment.sent", { week: W, toUserId: "owner", cents: 2500, mealId: wed, value: true });
  for (const [state, s] of [[legacy, false], [sent, true]]) {
    refused(state, () => widen(state, "couple", two, wed, { ...HOUSEHOLD, sent: s }), STAYS, 409);
    assert.deepEqual([paid(state), saved(state), marked(state)], [[], [[wed, "couple", 2, "household"]], [["couple", "owner", 2500, wed, s, false]]]);
  }
  for (const [who, p] of [["owner", one], ["bo", bo]]) refused(legacy, () => widen(legacy, who, p, wed, HOUSEHOLD), STAYS, 409);
  refused(legacy, () => widen(legacy, "couple", two, "no-such-dinner", HOUSEHOLD), STAYS, 409);
  refused(legacy, () => widen(legacy, "stranger", cy, wed, HOUSEHOLD), /Only accepted members/, 403);
  // Bo's Friday still needs cover of its own; skipping Wednesday lets the unmarked payment go, as ever.
  refused(legacy, () => book(legacy, "couple", two, FRI, "pickup", ["mo", "eli"]), /owe a night/);
  assert.deepEqual(lines(book(legacy, "couple", two, WED, "skip", [])), []);
});

test("one made to cover its week before stays exactly as it was: same cook, amount and mark, covering every dinner that week and no other", t => {
  at(t, "2030-01-01");
  let g = add(add(base()), "bo", bo);
  g = cook(cook(g, "owner", one, WED), "bo", bo, FRI);
  const wed = on(g, WED).id;
  for (const [s, r] of [[false, false], [true, false], [true, true]]) {
    const w = widened(g, "couple", WED, ["mo", "eli"], HOUSEHOLD, { sent: s, received: r });
    const agreed = [["couple", "owner", 2500, "week", s, r]];
    assert.deepEqual([marked(w), paid(w), w.weekPays[0].fromDinner], [agreed, [[W, "couple", "owner", "household", 2, 2500]], { mealId: wed, date: WED, at: AT }]);
    assert.deepEqual([w.dinnerPays ?? [], paidPlates(w, "couple", on(w, WED)), coverage(w, "couple", W)], [[], 0, 2]);
    // Bo's Friday is covered too, with nothing more to pay; skipping Wednesday keeps it, through a reload.
    const fri = book(w, "couple", two, FRI, "pickup", ["mo", "eli"]);
    assert.deepEqual(marked(fri), agreed);
    const skipped = JSON.parse(JSON.stringify(book(fri, "couple", two, WED, "skip", [])));
    assert.deepEqual([marked(skipped), paid(skipped), rollForward(skipped)], [agreed, paid(w), null]);
    assert.deepEqual(marked(privateGroup(skipped, "couple")), agreed);
  }
  // Never another week.
  const w = cook(widened(g, "couple", WED, ["mo", "eli"], HOUSEHOLD), "owner", one, TUE2);
  assert.deepEqual([on(w, TUE2).rsvps.couple, coverage(w, "couple", W2), lines(w, W2)], [undefined, 0, []]);
});

test("kept among members, through saving and loading, and on the device in practice spaces, where making one is refused too", t => {
  at(t, "2030-01-01");
  const g = cook(add(base()), "owner", one, WED);
  const wed = on(g, WED).id;
  const stored = JSON.parse(JSON.stringify(widened(g, "couple", WED, ["mo", "eli"], HOUSEHOLD)));
  assert.deepEqual(privateGroup(stored, "owner").weekPays[0].fromDinner, { mealId: wed, date: WED, at: AT }, "members see where it came from");
  assert.throws(() => privateGroup(stored, "stranger"), /Join/);
  const listing = JSON.stringify(publicGroup(stored));
  for (const secret of ["fromDinner", "weekPays", "dinnerPays", wed]) assert.ok(!listing.includes(secret), secret);

  // Practice: refused there too, and one saved before round-trips with where it came from.
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const mixed = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", one, "group.request", { groupId: mixed });
  groups = changeDemoGroups(groups, "user-a", one, "demo.approve", { groupId: mixed });
  const host = { id: "practice-dinner", date: WED, menu: "Practice dal", ingredients: "", allergens: "", note: "",
    cookId: "demo:host", venueId: groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4, swapRequested: false,
    rsvps: { "user-a": { mode: "pickup", dinerIds: ["ada"] } } };
  const practice = { ...groups[0], dinners: [host], dinnerPays: [{ mealId: host.id, userId: "user-a", diners: 1, at: AT, basis: "household" }] };
  assert.throws(() => changeDemoGroups([practice], "user-a", one, "payment.widen", { groupId: mixed, mealId: host.id, toUserId: "demo:host", basis: "household", diners: 1, cents: 2500, sent: false, received: false }), STAYS);
  const kept = { ...practice, dinnerPays: [], weekPays: [{ id: "wp-1", week: W, userId: "user-a", toUserId: "demo:host", basis: "household", diners: 1, cents: 2500, at: 2, fromDinner: { mealId: host.id, date: WED, at: AT } }] };
  saveDemoGroups(storage, "user-a", [kept]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [kept]);
});
