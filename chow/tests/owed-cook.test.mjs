import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, coverage, cookCredit, privateGroup, publicGroup, rollForward } from "../app/lib/domain.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

// Owing a night to the cook you choose: anyone else cooking a dinner that week, as with paying one cook for it. The
// server checks the choice and keeps it, whatever anyone books, cooks or gives up. A day nobody has claimed can be owed
// to whoever cooks it instead, and nights saved before choices keep the rule they were made under.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: false, accepting: true, maxDiners: 10, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, profile) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
/** Ada's group with Mo and Eli, Bo and, optionally, Cy. */
const group = (patch = {}, withCy = true) => {
  const g = add(add(base(patch), "couple", two), "bo", bo);
  return withCy ? add(g, "cy", cy) : g;
};
const at = (t, day) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(day + "T12:00:00Z") });
const jump = (t, day) => t.mock.timers.setTime(Date.parse(day + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const book = (g, who, p, date, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds });
const skip = (g, who, p, date) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode: "skip", dinerIds: [] });
/** Covers `week` with owed nights (and paid spots), owed to `owedTo`; left out, as older screens send it. */
const owe = (g, who, p, week, owedTo, owed = 1, spots = 0) => run(g, who, p, "week.cover", { week, spots, owed, ...(owedTo === undefined ? {} : { owedTo }) });
/** Asks for `date`, owing `owedTo` (`null`: whoever cooks it); left out, as older screens send it. */
const ask = (g, who, p, date, owedTo, mode = "pickup", dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "day.request", { date, mode, dinerIds, ...(owedTo === undefined ? {} : { owedTo }) });
const turns = g => g.owedTurns ?? [];
/** Who owes, who it's owed to, and whether that cook was chosen. */
const owing = g => turns(g).map(t => [t.userId, t.toUserId, t.chosen === true]);
const waits = g => (g.dinnerRequests ?? []).map(r => [r.userId, r.date]);
/** Refused with `pattern` and status `code` ("zod": malformed input), leaving the group exactly as it was. */
function refused(g, change, pattern, code = 422) {
  const before = JSON.stringify(g);
  assert.throws(change, e => (code === "zod" ? e.name === "ZodError" : e.status === code && pattern.test(e.message)), String(pattern));
  assert.equal(JSON.stringify(g), before);
}

// The clock starts on Tuesday 1 January 2030. The week owed for runs Monday 7 to Friday 11 January; W2 is the week after.
const W = "2030-01-07", TUE = "2030-01-08", WED = "2030-01-09", THU = "2030-01-10";
const W2 = "2030-01-14", WED2 = "2030-01-16", THU2 = "2030-01-17";

test("the night goes to the cook chosen from that week's cooks, and no booking, takeover or give-up moves it", t => {
  at(t, "2030-01-01");
  let g = group();
  g = cook(cook(g, "owner", one, TUE), "bo", bo, WED);
  g = owe(g, "couple", two, W, "bo");
  assert.deepEqual([owing(g), coverage(g, "couple", W), turns(g).length], [[["couple", "bo", true]], 2, 1], "one night covers the household all week");
  // Ada's Tuesday is their first dinner that week, and that's all it is: the night is Bo's, as chosen.
  g = book(g, "couple", two, TUE);
  assert.deepEqual([turns(g)[0].toUserId, turns(g)[0].fromMealId], ["bo", on(g, TUE).id]);
  g = book(g, "couple", two, WED);
  g = run(g, "owner", one, "meal.swap", { mealId: on(g, TUE).id, requested: true });
  g = run(g, "cy", cy, "meal.take", { mealId: on(g, TUE).id });
  assert.equal(turns(g)[0].toUserId, "bo", "a takeover clears their Tuesday booking, and the night stays Bo's");
  g = run(g, "bo", bo, "meal.remove", { mealId: on(g, WED).id });
  assert.deepEqual([owing(g), on(g, WED).rsvps.couple.mode], [[["couple", "bo", true]], "pickup"], "a cook who stops cooking that week is still the one owed");
  g = book(g, "couple", two, TUE);
  assert.deepEqual([turns(g).length, turns(g)[0].toUserId, turns(g)[0].fromMealId], [1, "bo", on(g, TUE).id]);

  // Bo asks for it back once their first dinner that week has happened, though they never ate with Bo; nobody else can.
  g = cook(g, "bo", bo, THU2);
  const ask2 = (s, who, p) => run(s, who, p, "call.ask", { turnId: turns(s)[0].id, mealId: on(s, THU2).id });
  refused(g, () => ask2(g, "bo", bo), /once their first dinner that week has happened/);
  jump(t, "2030-01-09");
  for (const [who, p] of [["owner", one], ["cy", cy]]) refused(g, () => ask2(g, who, p), /Only the cook this night is owed to/, 403);
  g = ask2(g, "bo", bo);
  g = run(g, "couple", two, "call.accept", { callId: g.callIns[0].id, venueId: g.venues[0].id });
  assert.deepEqual([on(g, THU2).cookId, coverage(g, "bo", W2), cookCredit(g, "couple", W2), turns(g)[0].status], ["couple", 1, 0, "pending"],
    "Bo keeps that week's cooking cover, covering it earns Mo and Eli none, and it's owed until it has happened");
  jump(t, "2030-01-18");
  g = run(g, "bo", bo, "turn.confirm", { turnId: turns(g)[0].id });
  assert.deepEqual([turns(g)[0].status, turns(g)[0].toUserId, turns(g)[0].mealId], ["fulfilled", "bo", on(g, THU2).id]);
});

test("owing from a dinner can name another cook of that week, and a skip later never hands the night to someone else", t => {
  at(t, "2030-01-01");
  let g = group({}, false);
  g = cook(cook(g, "owner", one, TUE), "bo", bo, WED);
  g = ask(g, "couple", two, TUE, "bo");
  assert.deepEqual([on(g, TUE).rsvps.couple, turns(g).map(x => [x.date, x.toUserId, x.chosen])], [{ mode: "pickup", dinerIds: ["mo", "eli"] }, [[TUE, "bo", true]]]);
  g = book(g, "couple", two, WED);
  g = skip(g, "couple", two, TUE);
  assert.deepEqual(turns(g).map(x => [x.date, x.toUserId, x.chosen, x.fromMealId]), [[undefined, "bo", true, on(g, WED).id]],
    "free of Tuesday, it stays Bo's while Wednesday relies on it, not the cook of their first dinner");
  // Without anything else relying on it, skipping lets it go, as before.
  const alone = skip(ask(cook(group({}, false), "owner", one, TUE), "couple", two, TUE, "owner"), "couple", two, TUE);
  assert.deepEqual(turns(alone), []);
});

test("a choice survives reloads, rolling forward, automatic joins and practice spaces, and stays inside the group", t => {
  at(t, "2030-01-01");
  let g = group({}, false);
  g = cook(cook(g, "owner", one, TUE), "bo", bo, THU);
  g = run(g, "couple", two, "plan.save", { cook: null, join: { dinerIds: ["mo", "eli"], mode: "pickup" } });
  assert.equal(on(g, TUE).rsvps.couple, undefined, "not covered yet, so not booked");
  const chosen = owe(g, "couple", two, W, "bo");
  const inferred = owe(g, "couple", two, W);
  const plate = { mode: "pickup", dinerIds: ["mo", "eli"], auto: true };
  for (const s of [chosen, inferred]) assert.deepEqual([on(s, TUE).rsvps.couple, on(s, THU).rsvps.couple], [plate, plate], "joined automatically on that cover");
  assert.deepEqual([owing(chosen), owing(inferred)], [[["couple", "bo", true]], [["couple", "owner", false]]],
    "the first automatic booking names the cook only when nobody was chosen");

  // Saved, loaded again later, rolled forward and changed by someone else: the same cook, seen only by the group.
  let saved = JSON.parse(JSON.stringify(chosen));
  jump(t, "2030-01-05");
  saved = rollForward(saved) ?? saved;
  saved = run(saved, "owner", one, "chat.send", { text: "See you Tuesday" });
  assert.deepEqual(owing(saved), [["couple", "bo", true]]);
  for (const who of ["couple", "bo", "owner"]) assert.deepEqual(owing(privateGroup(saved, who)), [["couple", "bo", true]], who);
  const listing = JSON.stringify(publicGroup(saved, "stranger"));
  for (const secret of ["owedTurns", "chosen", turns(saved)[0].id]) assert.ok(!listing.includes(secret), secret);

  // A practice space keeps it through a reload too, so its bookings never rename it either.
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", bo, "group.request", { groupId });
  groups = changeDemoGroups(groups, "user-a", bo, "demo.approve", { groupId });
  const hostTue = { id: "host-tue", date: TUE, menu: "Soup", ingredients: "", allergens: "", note: "", cookId: "demo:host", venueId: groups[0].venues[0].id,
    time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, swapRequested: false, rsvps: {} };
  groups = [{ ...groups[0], dinners: [hostTue] }];
  groups = changeDemoGroups(groups, "user-a", bo, "week.cover", { groupId, week: W, spots: 0, owed: 1, owedTo: "demo:host" });
  saveDemoGroups(storage, "user-a", groups);
  const loaded = readDemoGroups(storage, "user-a");
  assert.deepEqual(loaded, groups);
  assert.deepEqual(owing(loaded[0]), [["user-a", "demo:host", true]]);
});

test("only another cook of that week can be chosen: never yourself, someone not cooking, an outsider, or a cook who just stopped", t => {
  at(t, "2030-01-01");
  let g = group();
  g = cook(cook(g, "owner", one, TUE), "bo", bo, WED2); // Bo cooks the week after, not this one; Cy doesn't cook
  refused(g, () => owe(g, "couple", two, W, "couple"), /owe yourself/);
  refused(g, () => owe(g, "couple", two, W, "cy"), /changed since you looked/, 409);
  refused(g, () => owe(g, "couple", two, W, "bo"), /changed since you looked/, 409);
  refused(g, () => owe(g, "couple", two, W, "stranger"), /not in this group/, 409);
  refused(g, () => owe(g, "couple", two, W, null), /Choose which of that week’s cooks/);
  for (const bad of ["", 7, { userId: "owner" }, "x".repeat(101)]) refused(g, () => owe(g, "couple", two, W, bad), null, "zod");
  refused(g, () => owe(g, "stranger", two, W, "owner"), /accepted members/, 403);
  // The same checks when asking for a day, where `null` (whoever cooks it) is also a choice.
  refused(g, () => ask(g, "couple", two, THU, "couple"), /owe yourself/);
  refused(g, () => ask(g, "couple", two, THU, "cy"), /changed since you looked/, 409);
  refused(g, () => ask(g, "couple", two, THU, "stranger"), /not in this group/, 409);
  refused(g, () => ask(g, "couple", two, TUE, "bo"), /changed since you looked/, 409);
  // Ada stops cooking that week after the screen showed her: the choice is stale, and nothing is saved.
  const gone = run(g, "owner", one, "meal.remove", { mealId: on(g, TUE).id });
  refused(gone, () => owe(gone, "couple", two, W, "owner"), /changed since you looked/, 409);
  assert.deepEqual(owing(owe(g, "couple", two, W, "owner")), [["couple", "owner", true]]);

  // Giving up a night to keep your plates: the same check, on the week as it is without that night. Only its cook chooses.
  let k = group();
  k = cook(cook(k, "owner", one, WED), "bo", bo, THU);
  k = book(k, "bo", bo, WED);
  const keep = owedTo => ({ week: W, spots: 0, owed: 1, owedTo });
  const giveUp = replace => run(k, "bo", bo, "meal.remove", { mealId: on(k, THU).id, replace });
  refused(k, () => giveUp(keep("bo")), /owe yourself/);
  refused(k, () => giveUp(keep("cy")), /changed since you looked/, 409);
  refused(k, () => giveUp({ week: W, spots: 1, owed: 0, owedTo: "owner" }), /only when owing a night/);
  refused(k, () => giveUp(keep(null)), null, "zod");
  refused(k, () => run(k, "owner", one, "meal.remove", { mealId: on(k, THU).id, replace: keep("owner") }), /Only the cook can choose/, 403);
  const kept = giveUp(keep("owner"));
  assert.deepEqual([owing(kept), on(kept, THU).cookId, on(kept, WED).rsvps.bo], [[["bo", "owner", true]], "", { mode: "pickup", dinerIds: ["bo"] }]);
});

test("choosing never adds cover: one night per household, one per diner, and nothing new where nothing is missing", t => {
  at(t, "2030-01-01");
  let h = group();
  h = cook(cook(h, "owner", one, TUE), "bo", bo, WED);
  h = owe(h, "couple", two, W, "bo");
  // Covered all week already: asking for Thursday, or booking Ada's Tuesday from it, owes nobody anything new.
  h = ask(h, "couple", two, THU, "owner", "table");
  assert.deepEqual([owing(h), waits(h)], [[["couple", "bo", true]], [["couple", THU]]]);
  h = ask(h, "couple", two, TUE, "owner");
  assert.deepEqual([owing(h), on(h, TUE).rsvps.couple], [[["couple", "bo", true]], { mode: "pickup", dinerIds: ["mo", "eli"] }]);
  h = cook(h, "cy", cy, THU);
  assert.deepEqual([owing(h), on(h, THU).rsvps.couple], [[["couple", "bo", true]], { mode: "table", dinerIds: ["mo", "eli"] }], "claimed and booked as asked: still one night, still Bo's");
  refused(h, () => owe(h, "couple", two, W, "owner", 2), null, "zod");
  // A paid spot for one of a couple and a household night for both would cover one of them twice.
  let p = group({}, false);
  p = cook(p, "bo", bo, WED);
  refused(p, () => owe(p, "couple", two, W, "bo", 1, 1), /not both/);

  // Per diner: a night for each of them, all to the cook chosen; the same cover sent again adds nothing.
  let i = group({ contributionRule: "individual" }, false);
  i = cook(cook(i, "owner", one, TUE), "bo", bo, WED);
  i = owe(i, "couple", two, W, "bo", 2);
  assert.deepEqual([owing(i), coverage(i, "couple", W)], [[["couple", "bo", true], ["couple", "bo", true]], 2]);
  assert.deepEqual(owing(owe(i, "couple", two, W, "owner", 2)), owing(i));
  // Cooking already covers one of them: only one more night fits, and a paid spot beside it covers nobody twice.
  let c = group({ contributionRule: "individual" }, false);
  c = cook(cook(c, "owner", one, TUE), "couple", two, THU);
  refused(c, () => owe(c, "couple", two, W, "owner", 2), /already cover/);
  assert.deepEqual([owing(owe(c, "couple", two, W, "owner")), coverage(owe(c, "couple", two, W, "owner"), "couple", W)], [[["couple", "owner", true]], 2]);
  let s = group({ contributionRule: "individual" }, false);
  s = owe(cook(s, "bo", bo, WED), "couple", two, W, "bo", 1, 1);
  assert.deepEqual([owing(s), s.paidSpots[W].couple, coverage(s, "couple", W)], [[["couple", "bo", true]], 1, 2]);

  // Giving up a night owes exactly what it leaves missing, to the cook chosen; more is refused.
  let k = group({ contributionRule: "individual" }, false);
  k = cook(k, "bo", bo, WED);
  k = cook(cook(k, "couple", two, TUE), "couple", two, THU);
  k = book(k, "couple", two, WED);
  const giveUp = owed => run(k, "couple", two, "meal.remove", { mealId: on(k, THU).id, replace: { week: W, spots: 0, owed, owedTo: "bo" } });
  refused(k, () => giveUp(2), /Your week changed since you looked/, 409);
  k = giveUp(1);
  assert.deepEqual([owing(k), coverage(k, "couple", W)], [[["couple", "bo", true]], 2]);
});

test("a day nobody has claimed: owe whoever cooks it, or a cook already cooking that week, and no cook is invented", t => {
  at(t, "2030-01-01");
  const g = group();
  // Nobody cooks that week yet, so there's nobody to choose, but Thursday can still be asked for, owed to whoever cooks it.
  refused(g, () => ask(g, "couple", two, THU, "owner"), /changed since you looked/, 409);
  let w = ask(g, "couple", two, THU, null, "table");
  assert.deepEqual([waits(w), turns(w).map(x => [x.date, x.toUserId, "chosen" in x])], [[["couple", THU]], [[THU, null, false]]]);
  w = cook(w, "cy", cy, THU);
  assert.deepEqual(turns(w).map(x => [x.toUserId, x.fromMealId]), [["cy", on(w, THU).id]], "named by the dinner they asked for, once someone cooks it");

  // With Ada cooking Tuesday, Mo and Eli can owe her for Thursday instead: kept whoever claims Thursday, or gives it up.
  let a = cook(g, "owner", one, TUE);
  a = ask(a, "couple", two, THU, "owner", "table");
  assert.deepEqual(turns(a).map(x => [x.date, x.toUserId, x.chosen]), [[THU, "owner", true]]);
  const claimed = cook(a, "bo", bo, THU);
  assert.deepEqual([on(claimed, THU).rsvps.couple, owing(claimed)], [{ mode: "table", dinerIds: ["mo", "eli"] }, [["couple", "owner", true]]]);
  const given = run(claimed, "bo", bo, "meal.remove", { mealId: on(claimed, THU).id });
  assert.deepEqual([on(given, THU).cookId, on(given, THU).rsvps.couple, waits(given), owing(given)], ["", { mode: "table", dinerIds: ["mo", "eli"] }, [], [["couple", "owner", true]]],
    "given up, their booking waits for a replacement cook, still owing Ada");
  // Changing the request starts again: the night to Ada goes and the new one is owed to whoever cooks Thursday. Never both.
  a = ask(a, "couple", two, THU, null, "table");
  assert.deepEqual(turns(a).map(x => [x.date, x.toUserId, "chosen" in x]), [[THU, null, false]]);
  // Withdrawn, or left to pass unclaimed, a request leaves no debt behind.
  const back = ask(a, "couple", two, THU, "owner", "table");
  assert.deepEqual(turns(run(back, "couple", two, "day.withdraw", { date: THU })), []);
  jump(t, "2030-01-11");
  assert.deepEqual(turns(run(back, "owner", one, "chat.send", { text: "Anyone?" })), [], "a day that passed unclaimed lapses");
});

test("older debts stay as they were: unchosen nights keep their rule, older screens still owe the first dinner's cook, and nothing saved is rewritten", t => {
  at(t, "2030-01-01");
  let g = group();
  g = cook(cook(g, "owner", one, TUE), "bo", bo, WED);
  // An older screen sends no choice: the night follows the first dinner booked, as it always did.
  let old = owe(g, "couple", two, W);
  assert.deepEqual([owing(old), "chosen" in turns(old)[0]], [[["couple", null, false]], false]);
  old = book(old, "couple", two, WED);
  assert.deepEqual(owing(old), [["couple", "bo", false]]);
  old = book(old, "couple", two, TUE);
  assert.deepEqual(owing(old), [["couple", "owner", false]]);
  // A night saved unnamed isn't moved or renamed by a choice made for a day that week: it already covers them.
  const saved = ask(JSON.parse(JSON.stringify(owe(g, "couple", two, W))), "couple", two, THU, "bo");
  assert.deepEqual([turns(saved).map(x => [x.toUserId, x.date, "chosen" in x]), waits(saved)], [[[null, undefined, false]], [["couple", THU]]]);
  // An older screen asking for the day still moves it there, as it always did.
  const moved = ask(JSON.parse(JSON.stringify(owe(g, "couple", two, W))), "couple", two, THU);
  assert.deepEqual(turns(moved).map(x => [x.toUserId, x.date, "chosen" in x]), [[null, THU, false]]);

  // Made-up history and nights owed to the group are left exactly as saved, whatever is chosen around them.
  let h = JSON.parse(JSON.stringify(g));
  const history = [
    { id: "old-group", userId: "couple", week: "2029-12-03", status: "pending", createdAt: 1 },
    { id: "old-done", userId: "bo", week: "2029-12-10", status: "fulfilled", createdAt: 2, toUserId: "owner", fromMealId: "gone", mealId: "gone-too", mealDate: "2029-12-20", fulfilledAt: 3, confirmedBy: "owner" },
  ];
  h.owedTurns = structuredClone(history);
  h = owe(h, "couple", two, W, "bo");
  h = ask(h, "cy", cy, THU, "owner");
  h = book(h, "couple", two, TUE);
  assert.deepEqual(turns(h).slice(0, 2), history);
  assert.deepEqual(owing(h).slice(2), [["couple", "bo", true], ["cy", "owner", true]]);
});
