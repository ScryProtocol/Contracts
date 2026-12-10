import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, leaveBlockers, ledger, ownDebtOnRemoval, stillHere } from "../app/lib/domain.ts";

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "No peanuts" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "Vegetarian" }, { id: "eli", name: "Eli", diet: "No dairy" }] };
const bo = { name: "Bo", color: "matcha", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = (patch = {}) => createGroup("owner", one, {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, profile, joiningRole) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode, message: "Hello", ...(joiningRole ? { joiningRole } : {}) });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const day = "2030-01-07";
const cook = (g, who, p, when = day) => run(g, who, p, "meal.save", {
  date: when, menu: "Rice bowls", ingredients: "Rice", allergens: "Soy", note: "", venueId: g.venues[0].id, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4,
});
const cover = (g, who, p, week, spots, owed) => run(g, who, p, "week.cover", { week, spots, owed });
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const names = g => g.members.map(m => m.userId).sort();

test("a host removes a quiet household; nobody removes the owner or themselves, and only the owner removes a host", () => {
  let g = add(add(add(base(), "couple", two), "bo", bo), "cy", { ...bo, name: "Cy", diners: [{ id: "cy", name: "Cy", diet: "" }] });
  assert.throws(() => run(g, "couple", two, "member.remove", { userId: "bo" }), /Only hosts/);
  assert.throws(() => run(g, "owner", one, "member.remove", { userId: "owner" }), /Leave the group/);
  g = run(g, "owner", one, "member.role", { userId: "bo", role: "host" });
  g = run(g, "owner", one, "member.role", { userId: "cy", role: "host" });
  assert.throws(() => run(g, "bo", bo, "member.remove", { userId: "owner" }), /can’t be removed/);
  assert.throws(() => run(g, "bo", bo, "member.remove", { userId: "cy" }), /Only the owner can remove a host/);
  assert.throws(() => run(g, "bo", bo, "member.remove", { userId: "nobody" }), /Join this group first/);
  const byHost = run(g, "bo", bo, "member.remove", { userId: "couple" });
  assert.deepEqual(names(byHost), ["bo", "cy", "owner"]);
  const byOwner = run(g, "owner", one, "member.remove", { userId: "cy" });
  assert.deepEqual(names(byOwner), ["bo", "couple", "owner"]);
  // Their plates on coming dinners go with them; the dinner stays. (A cook is in for every dinner, so can book one.)
  let booked = cook(add(base(), "couple", two, "cook"), "owner", one);
  booked = run(booked, "couple", two, "rsvp.set", { mealId: booked.dinners[0].id, dinerIds: ["mo", "eli"], mode: "table" });
  assert.ok(booked.dinners[0].rsvps.couple);
  const gone = run(booked, "owner", one, "member.remove", { userId: "couple" });
  assert.equal(gone.dinners.length, 1);
  assert.equal(gone.dinners[0].rsvps.couple, undefined);
});

test("removal says what still holds them; writing off releases their nights, marks money with them paid and writes off owed nights", t => {
  at(t, "2030-01-01");
  let g = add(base(), "couple", two);
  g = cook(g, "couple", two, day);               // they cook Monday the 7th
  g = cover(g, "owner", one, day, 1, 0);         // the owner's paid spot that week pays them for it
  g = cover(g, "couple", two, "2030-01-14", 0, 1); // and they owe a night for the week after
  const b = leaveBlockers(g, "couple");
  assert.equal(b.cooking.length, 1);
  assert.equal(b.transfers.length, 1);
  assert.equal(b.owed.length, 1);
  const why = stillHere(g.members.find(m => m.userId === "couple"), b);
  assert.match(why, /Mo & Eli still cooks 1 coming night, has 1 payment not marked paid and owes 1 cooking night/);
  assert.throws(() => run(g, "owner", one, "member.remove", { userId: "couple" }), /still cooks 1 coming night/);
  assert.throws(() => run(g, "couple", two, "group.leave"), /upcoming cooking turns/);

  // The dinner has happened: what the owner owes them for it stays, and the dinner is history. That's the owner's own
  // debt, so never the owner's to write off.
  jump(t, "2030-01-09");
  assert.deepEqual(ownDebtOnRemoval(g, "owner", "couple").map(l => [l.from, l.to]), [["owner", "couple"]], "the screens see it too");
  assert.throws(() => run(g, "owner", one, "member.remove", { userId: "couple", writeOff: true }), /You owe Mo & Eli on 1 payment not marked paid\./);
  // Another host, owing them nothing, can: the line is marked paid as written off by that host, and the owed night too.
  const withHost = run(add(g, "bo", bo), "owner", one, "member.role", { userId: "bo", role: "host" });
  const later = run(withHost, "bo", bo, "member.remove", { userId: "couple", writeOff: true });
  assert.deepEqual(names(later), ["bo", "owner"]);
  const line = ledger(later, day).find(l => l.to === "couple");
  assert.ok(line.received && line.sent, "the line is marked paid");
  assert.equal(line.writtenOff.by, "bo");
  const turn = later.owedTurns.find(x => x.userId === "couple");
  assert.equal(turn.status, "fulfilled");
  assert.equal(turn.writtenOff.by, "bo");
  assert.deepEqual(leaveBlockers(later, "couple"), { cooking: [], transfers: [], owed: [] });
  // Or the owner pays it and they mark it received: then the owner removes them, and the payment stands as made.
  const cents = ledger(g, day).find(l => l.to === "couple").cents;
  let paid = run(g, "owner", one, "payment.sent", { week: day, toUserId: "couple", value: true, cents });
  paid = run(paid, "couple", two, "payment.received", { week: day, fromUserId: "owner", value: true, cents });
  const settled = run(paid, "owner", one, "member.remove", { userId: "couple", writeOff: true });
  assert.deepEqual(names(settled), ["owner"]);
  const made = ledger(settled, day).find(l => l.to === "couple");
  assert.deepEqual([made.sent, made.received, made.writtenOff], [true, true, undefined]);
  assert.equal(settled.owedTurns.find(x => x.userId === "couple").writtenOff.by, "owner", "their owed night is still the owner's to write off");

  // Before it happens, their night waits for a replacement cook with the owner's plate kept.
  jump(t, "2030-01-02");
  let booked = run(g, "owner", one, "rsvp.set", { mealId: g.dinners[0].id, dinerIds: ["ada"], mode: "table" });
  // What the owner's spot would pay them goes with the night, to whoever takes it over: no debt of the owner's is
  // written off, so the owner may remove them anyway, and the screens offer it.
  assert.ok(leaveBlockers(booked, "couple").transfers.some(l => l.from === "owner"), "a line while they still cook it");
  assert.deepEqual(ownDebtOnRemoval(booked, "owner", "couple"), []);
  const sooner = run(booked, "owner", one, "member.remove", { userId: "couple", writeOff: true });
  const d = sooner.dinners.find(x => x.date === day);
  assert.equal(d.cookId, "");
  assert.equal(d.replacing.from, "couple");
  assert.ok(d.rsvps.owner, "the owner's plate is kept for whoever takes it over");
  assert.equal(ledger(sooner, day).length, 0, "nobody cooks it yet, so nothing is owed for it");
});

test("the owner hands the group to a host and can then leave like anyone", () => {
  let g = add(add(base(), "couple", two), "bo", bo);
  assert.throws(() => run(g, "couple", two, "group.transfer", { userId: "couple" }), /Only the owner/);
  assert.throws(() => run(g, "owner", one, "group.transfer", { userId: "owner" }), /already own/);
  assert.throws(() => run(g, "owner", one, "group.transfer", { userId: "couple" }), /Make them a host first/);
  assert.throws(() => run(g, "owner", one, "group.leave"), /Hand the group over/);
  g = run(g, "owner", one, "member.role", { userId: "couple", role: "host" });
  g = run(g, "owner", one, "group.transfer", { userId: "couple" });
  assert.equal(g.ownerId, "couple");
  assert.equal(g.members.find(m => m.userId === "couple").role, "owner");
  assert.equal(g.members.find(m => m.userId === "owner").role, "host");
  assert.throws(() => run(g, "owner", one, "member.role", { userId: "bo", role: "host" }), /Only the owner/);
  g = run(g, "owner", one, "group.leave");
  assert.deepEqual(names(g), ["bo", "couple"]);
});

test("closing waits for owed cooking nights as it does for money: made up, taken off a week not begun, or written off", t => {
  at(t, "2030-01-01");
  let g = add(add(base(), "couple", two), "bo", bo);
  g = cover(g, "couple", two, "2030-01-14", 0, 1);
  assert.throws(() => run(g, "owner", one, "group.close"), { message: "1 owed cooking night is still to be made up. Make it up first, or remove that household anyway to write it off. Then the group can close." });
  assert.ok(run(cover(g, "couple", two, "2030-01-14", 0, 0), "owner", one, "group.close").closed, "taken off a week that hasn't begun, it closes");
  g = cover(g, "bo", bo, "2030-01-21", 0, 1);
  assert.throws(() => run(g, "owner", one, "group.close"), /2 owed cooking nights are still to be made up/);
  g = run(g, "owner", one, "member.remove", { userId: "couple", writeOff: true });
  assert.throws(() => run(g, "owner", one, "group.close"), /1 owed cooking night/);
  g = run(g, "owner", one, "member.remove", { userId: "bo", writeOff: true });
  assert.ok(run(g, "owner", one, "group.close").closed, "written off with their households, it closes");
});

test("closing waits for dinners to happen and money to settle, drops nights only usual weeks claimed, then refuses every change", t => {
  at(t, "2030-01-01");
  let g = add(base(), "couple", two);
  g = cook(g, "owner", one, day);
  g = cover(g, "couple", two, day, 2, 0); // their paid spots owe the owner for Monday
  assert.throws(() => run(g, "couple", two, "group.close"), /Only the owner/);
  assert.throws(() => run(g, "owner", one, "group.close"), /Dinners are still coming up/);
  jump(t, "2030-01-09");
  assert.throws(() => run(g, "owner", one, "group.close"), /Settle what’s owed/);
  const owed = ledger(g, day).find(l => l.from === "couple" && l.to === "owner");
  g = run(g, "owner", one, "payment.received", { week: day, fromUserId: "couple", cents: owed.cents, value: true });
  // A usual week claims coming nights, but those aren't dinners anyone arranged: closing lets them go.
  g = run(g, "owner", one, "plan.save", { cook: { night: 0, time: "18:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 4 }, join: null });
  assert.ok(g.dinners.some(d => d.planned && d.date > "2030-01-09"), "usual nights are planned ahead");
  const closed = run(g, "owner", one, "group.close");
  assert.equal(closed.closed.by, "owner");
  assert.equal(closed.listed, false);
  assert.equal(closed.accepting, false);
  assert.ok(!closed.dinners.some(d => d.date > "2030-01-09"), "planned nights went with the group");
  assert.equal(closed.dinners.length, 1, "the dinner that happened stays as history");
  for (const [who, p, action, data] of [["owner", one, "group.update", { name: "x" }], ["couple", two, "chat.send", { text: "hi" }], ["couple", two, "group.leave", {}]]) {
    assert.throws(() => run(closed, who, p, action, data), /This group has closed/);
  }
});
