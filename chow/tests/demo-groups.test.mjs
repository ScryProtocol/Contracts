import test from "node:test";
import assert from "node:assert/strict";
import { changeDemoGroups, checkDemoProfile, readDemoGroups, saveDemoGroups, withDemoGroups } from "../app/lib/demo-groups.ts";

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bootstrap = (actor = "user-a", profile = one) => ({
  user: actor ? { id: actor, name: profile.name } : null, profile: actor ? profile : null,
  listings: [], groups: [], inviteGroup: null,
});
const mixed = "sample:peckham-potluck";
const run = (groups, action, groupId = mixed, profile = one, actor = "user-a", fields = {}) =>
  changeDemoGroups(groups, actor, profile, action, { groupId, ...fields });

test("practice requests persist, withdraw, re-request, approve and leave without real group membership", () => {
  let groups = run([], "group.request");
  let data = withDemoGroups(bootstrap(), groups);
  assert.equal(data.listings.length, 12);
  assert.equal(data.listings.find(g => g.id === mixed).relationship, "pending");
  assert.equal(data.groups.length, 0);
  groups = run(groups, "request.withdraw");
  assert.equal(withDemoGroups(bootstrap(), groups).listings.find(g => g.id === mixed).relationship, "withdrawn");
  groups = run(groups, "group.request");
  groups = run(groups, "demo.approve");
  data = withDemoGroups(bootstrap(), groups);
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].members.find(m => m.userId === "user-a").role, "member");
  assert.equal(data.listings.find(g => g.id === mixed).relationship, "member");
  assert.ok(data.groups[0].venues.every(v => v.address.includes("no real meeting address")));
  groups = run(groups, "chat.send", mixed, one, "user-a", { text: "Practice only" });
  assert.equal(groups[0].chat[0].text, "Practice only");
  assert.deepEqual(run(groups, "group.leave"), []);
});

test("household rules apply to requests and approval using the current profile", () => {
  assert.throws(() => run([], "group.request", "sample:two-at-the-table"), /household/);
  assert.throws(() => run([], "group.request", "sample:solo-supper-club", two), /household/);
  let groups = run([], "group.request", "sample:two-at-the-table", two);
  assert.throws(() => run(groups, "demo.approve", "sample:two-at-the-table"), /no longer fits/);
  groups = run(groups, "demo.approve", "sample:two-at-the-table", two);
  assert.equal(groups[0].members.find(m => m.userId === "user-a").diners.length, 2);
  assert.throws(() => checkDemoProfile(groups, "user-a", { diners: one.diners }), /Leave your practice/);
});

test("approval cannot skip requesting, target another account or affect a real group", () => {
  assert.throws(() => run([], "demo.approve"), /already been handled/);
  const groups = run([], "group.request");
  assert.throws(() => run(groups, "demo.approve", mixed, one, "user-b"), /already been handled/);
  assert.throws(() => run(groups, "demo.approve", crypto.randomUUID()), /isn’t available/);
  assert.equal(withDemoGroups(bootstrap(null), groups).groups.length, 0);
  assert.ok(withDemoGroups(bootstrap(null), groups).listings.every(g => g.relationship === "none"));
});

test("device persistence is account-scoped and rejects broken snapshots", () => {
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const groups = run([], "group.request");
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  assert.deepEqual(readDemoGroups(storage, "user-b"), []);
  const raw = [...values.values()][0];
  storage.setItem("chow.practice.v1.user-b", raw);
  assert.deepEqual(readDemoGroups(storage, "user-b"), []);
  storage.setItem("chow.practice.v1.user-a", "{broken");
  assert.deepEqual(readDemoGroups(storage, "user-a"), []);
  assert.deepEqual(readDemoGroups(undefined, "user-a"), []);
  assert.throws(() => saveDemoGroups(undefined, "user-a", groups), /couldn’t save/);
});

const deviceStorage = () => {
  const values = new Map();
  return { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
};

test("practice groups keep explicit food styles, reject unknown ones and still load older snapshots", () => {
  const storage = deviceStorage();
  const listings = withDemoGroups(bootstrap(), []).listings;
  for (const style of ["meat", "vegetarian", "vegan", "pescatarian"]) assert.ok(listings.some(l => l.foodStyle === style));
  const groups = run([], "group.request", "sample:herne-hill-two-peas", two);
  assert.equal(groups[0].foodStyle, "vegan");
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  const older = { ...groups[0] };
  delete older.foodStyle;
  saveDemoGroups(storage, "user-a", [older]);
  const loaded = readDemoGroups(storage, "user-a");
  assert.equal(loaded.length, 1);
  assert.equal("foodStyle" in loaded[0], false, "an unset style stays unset");
  saveDemoGroups(storage, "user-a", [{ ...groups[0], foodStyle: "carnivore" }]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), []);
});

test("practice owed nights persist on the device, stay the member's own and block leaving", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  const week = "2030-01-07";
  let groups = run(run([], "group.request"), "demo.approve");
  groups = run(groups, "week.cover", mixed, one, "user-a", { week, spots: 0, owed: 1 });
  assert.deepEqual(groups[0].owedTurns.map(x => [x.userId, x.week, x.status]), [["user-a", week, "pending"]]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  assert.throws(() => run(groups, "group.leave"), /owed cooking nights/);
  saveDemoGroups(storage, "user-a", [{ ...groups[0], owedTurns: [{ ...groups[0].owedTurns[0], userId: "demo:host" }] }]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [], "a debt pinned on someone else is rejected");
  groups = run(groups, "week.cover", mixed, one, "user-a", { week, spots: 0, owed: 0 });
  assert.deepEqual(run(groups, "group.leave"), []);
});

test("practice owed nights keep who they're owed to through a reload; older ones stay unnamed", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  let groups = run(run([], "group.request"), "demo.approve");
  groups = run(groups, "week.cover", mixed, one, "user-a", { week: "2030-01-07", spots: 0, owed: 1 });
  const [turn] = groups[0].owedTurns;
  assert.equal(turn.toUserId, null, "nobody named before a dinner is booked");
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups);
  const named = [{ ...groups[0], owedTurns: [{ ...turn, toUserId: "demo:host", fromMealId: "tue", returnMealId: "later", confirmedBy: "demo:host" }] }];
  saveDemoGroups(storage, "user-a", named);
  assert.deepEqual(readDemoGroups(storage, "user-a"), named, "the cook, its dinner and the return dinner survive");
  const older = { ...turn };
  delete older.toUserId;
  saveDemoGroups(storage, "user-a", [{ ...groups[0], owedTurns: [older] }]);
  assert.equal("toUserId" in readDemoGroups(storage, "user-a")[0].owedTurns[0], false, "an older night stays owed to the group");
  saveDemoGroups(storage, "user-a", [{ ...groups[0], owedTurns: [{ ...turn, toUserId: "user-a" }] }]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [], "a night owed to yourself is rejected");
});

test("practice day requests keep their plate and owed night through a reload, stay the member's own, and lapse like real ones", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  let groups = run(run([], "group.request"), "demo.approve");
  groups = run(groups, "day.request", mixed, one, "user-a", { date: "2030-01-08", mode: "table", dinerIds: ["ada"] });
  const [request] = groups[0].dinnerRequests;
  assert.deepEqual([request.userId, request.date, request.mode, request.dinerIds], ["user-a", "2030-01-08", "table", ["ada"]]);
  assert.deepEqual(groups[0].owedTurns.map(x => [x.userId, x.date, x.toUserId]), [["user-a", "2030-01-08", null]]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups, "the request and the day its night is owed for survive");
  for (const bad of [{ ...request, userId: "demo:host" }, { ...request, mode: "skip" }, { ...request, dinerIds: "ada" }]) {
    saveDemoGroups(storage, "user-a", [{ ...groups[0], dinnerRequests: [bad] }]);
    assert.deepEqual(readDemoGroups(storage, "user-a"), [], `rejected: ${JSON.stringify(bad)}`);
  }
  const older = { ...groups[0] };
  delete older.dinnerRequests;
  saveDemoGroups(storage, "user-a", [older]);
  assert.equal(readDemoGroups(storage, "user-a").length, 1, "spaces saved before requests existed still load");
  assert.throws(() => run(groups, "group.leave"), /owed cooking nights/);
  // Cooking the day yourself replaces the request: nothing owed to yourself.
  const cooked = run(groups, "meal.save", mixed, one, "user-a", { date: "2030-01-08", menu: "Soup", ingredients: "", allergens: "", note: "", venueId: groups[0].venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  assert.deepEqual([cooked[0].dinnerRequests, cooked[0].owedTurns, cooked[0].dinners[0].rsvps], [[], [], {}]);
  // Nobody claims it: the screens show it lapse with the day before anything is saved.
  t.mock.timers.setTime(Date.parse("2030-01-09T12:00:00Z"));
  const shown = withDemoGroups(bootstrap(), groups).groups[0];
  assert.deepEqual([shown.dinnerRequests, shown.owedTurns], [[], []]);
  assert.deepEqual(run(groups, "group.leave"), [], "and leaving is free again");
});

test("practice usual weeks persist on the device, roll forward in view exactly as changes do, and stay the member's own", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  const thursday = { night: 3, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 };
  let groups = run(run([], "group.request"), "demo.approve");
  assert.throws(() => run(groups, "plan.save", mixed, one, "user-a", { cook: thursday, join: null }), /cook location/);
  groups = run(groups, "venue.add", mixed, one, "user-a", { name: "My kitchen", address: "Practice only", area: "Peckham", lat: 51.47, lng: -0.07 });
  groups = run(groups, "plan.save", mixed, one, "user-a", { cook: thursday, join: { dinerIds: ["ada"], mode: "table" } });
  assert.deepEqual(groups[0].dinners.filter(d => d.planned).map(d => d.date), ["2030-01-03", "2030-01-10", "2030-01-17", "2030-01-24"]);
  saveDemoGroups(storage, "user-a", groups);
  const loaded = readDemoGroups(storage, "user-a");
  assert.deepEqual(loaded, groups, "the usual week and its planned nights survive a reload");
  t.mock.timers.setTime(Date.parse("2030-01-08T12:00:00Z"));
  const shown = withDemoGroups(bootstrap(), loaded).groups[0].dinners.find(d => d.date === "2030-01-31");
  assert.equal(shown?.planned, true, "the practice view rolls forward too");
  groups = run(loaded, "meal.save", mixed, one, "user-a", { id: shown.id, date: "2030-01-31", menu: "Practice dal", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 });
  assert.equal(groups[0].dinners.find(d => d.id === shown.id).menu, "Practice dal", "a night only seen in the view can be edited: every copy gives it the same id");
  groups = run(groups, "plan.skipWeek", mixed, one, "user-a", { week: "2030-01-14", skip: true });
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a")[0].members.find(m => m.userId === "user-a").plan.skipWeeks, ["2030-01-14"]);
  const pinned = { ...groups[0], members: groups[0].members.map(m => m.userId === "demo:host" ? { ...m, plan: { cook: thursday } } : m) };
  saveDemoGroups(storage, "user-a", [pinned]);
  assert.deepEqual(readDemoGroups(storage, "user-a"), [], "a usual week on anyone else is rejected");
});

test("a practice usual week keeps how each night eats through a reload, and one saved before nights could differ still loads", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  let groups = run(run([], "group.request"), "demo.approve");
  const mine = list => list[0].members.find(m => m.userId === "user-a").plan.join;
  // The group's nights are Tuesday to Friday: Wednesday to go, Friday skipped, the rest at the table.
  groups = run(groups, "plan.save", mixed, one, "user-a", { cook: null, join: { dinerIds: ["ada"], mode: "table", byDay: { 1: "table", 2: "pickup", 4: "skip" } } });
  assert.deepEqual(mine(groups), { dinerIds: ["ada"], mode: "table", byDay: { 2: "pickup", 4: "skip" } });
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups, "each night's way survives a reload");
  assert.deepEqual(mine(readDemoGroups(storage, "user-a")).byDay, { 2: "pickup", 4: "skip" });
  // One way every night is stored as it always was, and loads as it always did.
  groups = run(groups, "plan.save", mixed, one, "user-a", { cook: null, join: { dinerIds: ["ada"], mode: "pickup" } });
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(mine(readDemoGroups(storage, "user-a")), { dinerIds: ["ada"], mode: "pickup" });
  // A way of eating that isn't one, or a night that isn't a night of the week, is a broken snapshot.
  for (const byDay of [{ 2: "maybe" }, { 9: "skip" }, { tue: "table" }]) {
    const broken = { ...groups[0], members: groups[0].members.map(m => m.userId === "user-a" ? { ...m, plan: { ...m.plan, join: { ...m.plan.join, byDay } } } : m) };
    saveDemoGroups(storage, "user-a", [broken]);
    assert.deepEqual(readDemoGroups(storage, "user-a"), [], JSON.stringify(byDay));
  }
});

test("a To do row put away in a practice group stays put away through a reload", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T12:00:00Z") });
  const storage = deviceStorage();
  let groups = run(run([], "group.request"), "demo.approve");
  groups = run(groups, "todo.hide", mixed, one, "user-a", { key: "usual" });
  assert.deepEqual(groups[0].members.find(m => m.userId === "user-a").hidden, ["usual"]);
  saveDemoGroups(storage, "user-a", groups);
  assert.deepEqual(readDemoGroups(storage, "user-a"), groups, "put away on the device, it stays put away");
  groups = run(groups, "todo.show", mixed, one, "user-a", { key: "usual" });
  assert.equal(groups[0].members.find(m => m.userId === "user-a").hidden, undefined);
});
