import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup } from "../app/lib/domain.ts";
import { shownTodos, todoKey, todos } from "../app/lib/todo.ts";

// One list of everything waiting on a household, for the Week tab: in the order it's worth looking at it.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const dee = { name: "Dee", color: "soda", diners: [{ id: "dee", name: "Dee", diet: "No nuts" }] };
const cleo = { name: "Cleo", color: "ube", diners: [{ id: "cleo", name: "Cleo", diet: "" }] };
const base = (patch = {}) => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const ask = (g, id, p) => run(g, id, p, "group.request", { inviteCode: g.inviteCode });
const add = (g, id, p) => run(ask(g, id, p), "ada", ada, "request.approve", { userId: id }, p);
const asCook = (g, id, p) => run(g, id, p, "member.joining", { joiningRole: "cook" });
const usual = (g, who, p, night) => run(g, who, p, "plan.save", { cook: { night, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 }, join: null });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date, extra = {}) => run(g, who, p, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...extra });
const kinds = list => list.map(x => x.kind);
const TODAY = "2030-01-01", TUE = "2030-01-08", WED = "2030-01-09", THU = "2030-01-10", W = "2030-01-07", MON2 = "2030-01-14";

test("a new group starts with its first steps, which go as they're done", t => {
  at(t, TODAY);
  let g = base();
  // Today, Tuesday 1 January, is a dinner night nobody has claimed: the first night to claim.
  assert.deepEqual(todos(g, "ada", TODAY), [{ kind: "invite" }, { kind: "claim", date: TODAY }, { kind: "notes" }, { kind: "usual" }]);
  g = cook(g, "ada", ada, TUE);
  assert.deepEqual(kinds(todos(g, "ada", TODAY)), ["invite", "notes", "usual"], "claimed, with a menu: inviting, food notes and a usual week remain");
  g = add(g, "dee", dee);
  assert.deepEqual(todos(g, "ada", TODAY), [{ kind: "usual" }], "people are in and a night is claimed: the first steps are done, and a usual week is still to set up");
  assert.deepEqual(todos(g, "dee", TODAY), [{ kind: "usual" }], "Dee hasn't chosen how to take part, so isn't covered: nothing to answer yet");
  g = asCook(g, "dee", dee);
  assert.deepEqual(todos(g, "dee", TODAY), [{ kind: "answer", mealId: on(g, TUE).id, date: TUE, cookId: "ada", menu: "Dal" }, { kind: "usual" }], "as a cook, Dee is in for every dinner: Tuesday wants an answer");
});

test("approve Dee, add Tuesday's menu, mark Cleo's money as paid: the host's list, in that order", t => {
  at(t, TODAY);
  let g = add(base(), "cleo", cleo);
  g = run(g, "cleo", cleo, "member.joining", { joiningRole: "paid", spot: { diners: 1, cents: 2500, currency: "GBP" }, from: W });
  // Ada's usual night is Tuesday: each coming Tuesday is claimed for her with no menu yet.
  g = usual(g, "ada", ada, 1);
  g = cook(g, "ada", ada, WED, { menu: "Soup" });
  g = ask(g, "dee", dee);
  jump(t, THU);
  const list = todos(g, "ada", THU);
  assert.deepEqual(kinds(list), ["approve", "menu"], "Tuesday the 8th has passed; the 15th is within the week, the 22nd isn't nagged about yet");
  assert.deepEqual(list[0], { kind: "approve", userId: "dee", name: "Dee", diners: dee.diners, waited: 9 }, "Dee asked on the 1st: nine days waiting by the 10th, for the row to say");
  assert.deepEqual(list[1], { kind: "menu", mealId: on(g, "2030-01-15").id, date: "2030-01-15", planned: true });
  // Cleo, meanwhile, has the coming Tuesdays to answer and nothing to pay until the week is over.
  assert.deepEqual(todos(g, "cleo", THU).map(x => [x.kind, x.date]), [["answer", "2030-01-15"], ["answer", "2030-01-22"], ["usual", undefined]]);
  jump(t, MON2);
  g = run(g, "ada", ada, "chat.send", { text: "hi" });
  const cleos = todos(g, "cleo", MON2);
  assert.deepEqual(kinds(cleos), ["pay", "answer", "answer", "usual"], "last week's unsent share is asked for once the week is over");
  assert.deepEqual([cleos[0].line.to, cleos[0].line.cents], ["ada", 1250], "£6.25 a night for Tuesday and Wednesday");
  // Cleo's spot paid Ada £6.25 a night for Tuesday and Wednesday: once she marks £12.50 sent, Ada has it to confirm.
  g = run(g, "cleo", cleo, "payment.sent", { week: W, toUserId: "ada", cents: 1250, value: true });
  const adas = todos(g, "ada", MON2);
  assert.deepEqual(kinds(adas), ["approve", "confirm", "menu"]);
  assert.deepEqual([adas[1].line.from, adas[1].line.cents, adas[1].line.sent], ["cleo", 1250, true]);
  assert.deepEqual(kinds(todos(g, "cleo", MON2)), ["answer", "answer", "usual"], "marked sent: nothing left to pay");
});

test("a usual week is asked for last, until one is saved: a cooking night, how you join, or both", t => {
  at(t, TODAY);
  let g = cook(add(base(), "dee", dee), "ada", ada, TUE);
  assert.deepEqual(todos(g, "ada", TODAY), [{ kind: "usual" }], "nothing else waits on Ada, so her usual week is the one thing to do");
  assert.deepEqual(kinds(todos(usual(g, "ada", ada, 1), "ada", TODAY)), [], "a usual cooking night saved: done");
  const joins = run(g, "dee", dee, "plan.save", { cook: null, join: { dinerIds: ["dee"], mode: "table" } });
  assert.ok(!todos(joins, "dee", TODAY).some(x => x.kind === "usual"), "joining everyone else's dinners automatically is a usual week too");
  assert.ok(!todos({ ...g, nights: [] }, "ada", TODAY).some(x => x.kind === "usual"), "no dinner nights to plan around: nothing asked");
});

test("nights to cover or cook for someone come first after requests, and more than three of a kind fold away", t => {
  at(t, TODAY);
  let g = add(add(base(), "dee", dee), "cleo", cleo);
  for (const [id, p] of [["dee", dee], ["cleo", cleo]]) g = run(g, id, p, "venue.add", { name: `${p.name}'s`, address: "1 Road", area: "Camden", lat: 51.55, lng: -0.15, makeDefault: true });
  g = cook(cook(g, "dee", dee, TUE), "dee", dee, WED);
  g = run(g, "dee", dee, "night.ask", { mealId: on(g, TUE).id, toUserId: "ada", cents: 2500 });
  g = run(g, "dee", dee, "night.ask", { mealId: on(g, WED).id, toUserId: null, owe: true });
  const list = todos(g, "ada", TODAY);
  assert.deepEqual(list.filter(x => x.kind === "offer").map(x => [x.date, x.asked, x.owe, x.cents]), [[TUE, true, false, 2500], [WED, false, true, 0]], "asked of you first, then offered to anyone");
  // Five households asking: three by name, then the rest counted.
  let h = base();
  for (let i = 0; i < 5; i++) h = ask(h, `p${i}`, { ...dee, name: `P${i}` });
  const hosts = todos(h, "ada", TODAY);
  assert.deepEqual(hosts.filter(x => x.kind === "approve").map(x => x.name), ["P0", "P1", "P2"]);
  assert.deepEqual(hosts.find(x => x.kind === "requests"), { kind: "requests", count: 2 });
});

test("a row put away with its ✕ stays off the list until it's brought back: only a row that's there, and rows that go are let go of", t => {
  at(t, TODAY);
  const hide = (g, key, who = "ada", p = ada) => run(g, who, p, "todo.hide", { key });
  const show = (g, key) => run(g, "ada", ada, "todo.show", { key });
  const hidden = (g, who = "ada") => g.members.find(m => m.userId === who).hidden;
  let g = base();
  assert.deepEqual(todos(g, "ada", TODAY).map(todoKey), ["invite", "claim", "notes", "usual"]);
  g = hide(g, "usual");
  assert.deepEqual(hidden(g), ["usual"]);
  assert.deepEqual(kinds(shownTodos(g, "ada", TODAY)), ["invite", "claim", "notes"], "put away: off the list");
  assert.deepEqual(kinds(todos(g, "ada", TODAY)), ["invite", "claim", "notes", "usual"], "still waiting, all the same");
  assert.deepEqual(hidden(hide(g, "menu:nothing")), ["usual"], "only a row that's there can be put away");
  assert.deepEqual(hidden(hide(g, "usual")), ["usual"], "and only once");
  g = hide(g, "invite");
  assert.deepEqual(hidden(g), ["usual", "invite"]);
  // Dee joins: inviting people is done, so its row is let go of as the next one is put away.
  g = add(g, "dee", dee);
  g = hide(g, "notes");
  assert.deepEqual(hidden(g), ["usual", "notes"]);
  assert.deepEqual(kinds(shownTodos(g, "ada", TODAY)), ["claim"]);
  assert.deepEqual(kinds(shownTodos(g, "dee", TODAY)), ["claim", "usual"], "each household's list is its own");
  g = show(g, "usual");
  assert.deepEqual(hidden(g), ["notes"]);
  assert.deepEqual(kinds(shownTodos(g, "ada", TODAY)), ["claim", "usual"], "brought back");
  g = show(g, "notes");
  assert.equal(hidden(g), undefined, "nothing put away: nothing kept");
  assert.throws(() => hide(g, "usual", "cleo", cleo), /accepted members/);
  assert.throws(() => run(g, "ada", ada, "todo.hide", {}), /Required/);
});

test("a dinner you were booked for asks for its score for three days: until it's given, put away, or left to the dinner itself", t => {
  at(t, TODAY);
  let g = asCook(add(asCook(add(base(), "dee", dee), "dee", dee), "cleo", cleo), "cleo", cleo);
  g = cook(cook(g, "ada", ada, TUE), "ada", ada, WED, { menu: "Soup" });
  const tue = on(g, TUE).id, wed = on(g, WED).id;
  for (const mealId of [tue, wed]) g = run(g, "dee", dee, "rsvp.set", { mealId, mode: "table", dinerIds: ["dee"] });
  g = run(g, "cleo", cleo, "rsvp.set", { mealId: tue, mode: "skip", dinerIds: [] });
  const asked = (group, who, day) => todos(group, who, day).filter(x => x.kind === "rate");
  assert.deepEqual(asked(g, "dee", TUE), [], "not on the night itself: it hasn't happened yet");
  jump(t, WED);
  assert.deepEqual(asked(g, "dee", WED), [{ kind: "rate", mealId: tue, date: TUE, cookId: "ada", menu: "Dal" }]);
  assert.deepEqual([asked(g, "ada", WED), asked(g, "cleo", WED)], [[], []], "never its cook, nor a household that skipped it");
  assert.deepEqual(kinds(todos(g, "dee", WED)).slice(-2), ["rate", "usual"], "after what's still to answer, before setting up a usual week");
  jump(t, THU);
  assert.deepEqual(asked(g, "dee", THU).map(x => x.date), [WED, TUE], "newest first");

  // Scores are kept out of the group: what a screen was sent says which this household has given (see GroupState.ratings).
  const sent = (mine) => ({ ...g, ratings: { [tue]: { count: 1, average: null, mine } } });
  assert.deepEqual(asked(sent(8), "dee", THU).map(x => x.date), [WED], "scored: no longer asked for");
  assert.deepEqual(asked(sent(null), "dee", THU).map(x => x.date), [WED, TUE], "another household's score isn't theirs");

  // Put away like any row. The server lists every such dinner, scored or not, so the row on screen can always go.
  const away = run(g, "dee", dee, "todo.hide", { key: `rate:${tue}` });
  assert.deepEqual(away.members.find(m => m.userId === "dee").hidden, [`rate:${tue}`]);
  assert.deepEqual(shownTodos(away, "dee", THU).filter(x => x.kind === "rate").map(x => x.date), [WED]);
  assert.deepEqual(todos(g, "dee", THU).filter(x => x.kind === "rate").map(todoKey), [`rate:${wed}`, `rate:${tue}`]);

  assert.deepEqual(asked(g, "dee", "2030-01-11").map(x => x.date), [WED, TUE], "the third day after Tuesday's");
  assert.deepEqual(asked(g, "dee", "2030-01-12").map(x => x.date), [WED], "then it's left to the dinner itself");
  assert.deepEqual(asked(g, "dee", "2030-01-13"), []);
});
