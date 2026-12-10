import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup, GROWTH_CAP, ledger, SIZE_CAP, sizeProblem, windsDown } from "../app/lib/domain.ts";
import { notices } from "../app/lib/notices.ts";
import { byteLength, insertGroup, updateGroup } from "../app/lib/group-store.ts";
import { migrated } from "./d1-sqlite.mjs";

// How big a group's document can grow (see sizeProblem in app/lib/domain.ts): past GROWTH_CAP it takes on nothing new,
// but settling up and winding down are never refused for its size, up to SIZE_CAP, so a full group is never stuck. And
// requests answered long ago go on the next save, so they can't fill a group up.

const one = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy", color: "matcha", diners: [{ id: "cy", name: "Cy", diet: "" }] };
const fields = {
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
};
const base = () => createGroup("owner", one, { ...fields, venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 } });
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
function add(g, id, profile) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode });
  return run(g, "owner", one, "request.approve", { userId: id }, profile);
}
const at = (t, when) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") });
const jump = (t, when) => t.mock.timers.setTime(Date.parse(when + "T12:00:00Z"));
const W = "2030-01-07";
const size = (g) => byteLength(JSON.stringify(g));
/** `g` grown to exactly `bytes` of JSON, by chat kept in the group from before chat had a table of its own. */
function grown(g, bytes) {
  const old = { id: "old", userId: "owner", name: "Ada", text: "", at: 0 };
  const out = { ...g, chat: [...g.chat, old] };
  old.text = "x".repeat(bytes - size(out));
  assert.equal(size(out), bytes);
  return out;
}
/** A group where the couple's paid spots owe Ada for Monday's dinner. */
function owing() {
  let g = add(base(), "couple", two);
  g = run(g, "owner", one, "meal.save", { date: W, menu: "Soup", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
  return run(g, "couple", two, "week.cover", { week: W, spots: 2, owed: 0 });
}

test("a 749,999-byte group records a payment cleanly, the cook confirms it, and it's saved", async t => {
  at(t, "2030-01-01");
  const full = grown(owing(), 749_999);
  const line = ledger(full, W).find(l => l.from === "couple" && l.to === "owner");
  const sent = { action: "payment.sent", week: W, toUserId: "owner", cents: line.cents, value: true };
  const next = run(full, "couple", two, "payment.sent", sent);
  const bytes = size(next);
  assert.ok(bytes >= GROWTH_CAP, `marking it takes the group past ${GROWTH_CAP} bytes (${bytes})`);
  assert.equal(sizeProblem(full, next, "payment.sent", sent, bytes), "", "and it's saved all the same");
  const received = { action: "payment.received", week: W, fromUserId: "couple", cents: line.cents, value: true };
  const confirmed = run(next, "owner", one, "payment.received", received);
  assert.equal(sizeProblem(next, confirmed, "payment.received", received, size(confirmed)), "");
  assert.deepEqual(ledger(confirmed, W).map(l => [l.sent, l.received]), [[true, true]]);

  // Saved as the route saves it, over the copy it was read from.
  const { sqlite, db } = migrated();
  sqlite.prepare("INSERT INTO profiles (id,data,version) VALUES ('owner',?,1)").run(JSON.stringify(one));
  assert.equal(await insertGroup(db, full, 1), true);
  const [wrote] = await db.batch([updateGroup(db, next, 1)]);
  assert.equal(wrote.results.length, 1);
  const stored = sqlite.prepare("SELECT data, version FROM groups WHERE id=?").get(full.id);
  assert.equal(stored.version, 2);
  assert.equal(JSON.parse(stored.data).payments.find(p => p.from === "couple").sent, true);

  // Anything new is refused at that size.
  const venue = { action: "venue.add", name: "Bo's", address: "1 Lane", area: "Camden", lat: 51.5, lng: -0.1 };
  const bigger = run(full, "owner", one, "venue.add", venue);
  assert.match(sizeProblem(full, bigger, "venue.add", venue, size(bigger)), /history is full/);
  // And nothing past SIZE_CAP, settling up included.
  assert.match(sizeProblem(full, next, "payment.sent", sent, SIZE_CAP + 1), /history is full/);
  assert.equal(sizeProblem(full, next, "payment.sent", sent, SIZE_CAP), "");
});

test("settling up and winding down are never held back by size; anything that grows the group is", t => {
  at(t, "2030-01-01");
  const g = add(base(), "bo", bo);
  const settling = [
    ["payment.sent", {}], ["payment.received", { value: false }], ["payment.settle", {}], ["turn.settle", {}], ["turn.confirm", {}],
    ["member.remove", {}], ["group.leave", {}], ["group.close", {}], ["request.decline", {}], ["request.withdraw", {}],
    ["meal.remove", {}], ["day.withdraw", {}], ["call.cancel", {}], ["call.decline", {}], ["night.cancel", {}], ["night.decline", {}],
    ["rsvp.set", { mode: "skip" }], ["plan.save", { cook: null, join: null }], ["plan.skipWeek", { skip: true }], ["member.spot", { spot: null }],
  ];
  for (const [action, input] of settling) assert.equal(windsDown(g, g, action, input), true, action);
  const growing = [
    ["meal.save", {}], ["venue.add", {}], ["group.request", {}], ["request.approve", {}], ["day.request", {}], ["week.cover", {}], ["chat.send", {}],
    ["rsvp.set", { mode: "table" }], ["plan.save", { cook: null, join: { mode: "table" } }], ["plan.skipWeek", { skip: false }], ["member.spot", { spot: {} }],
  ];
  for (const [action, input] of growing) assert.equal(windsDown(g, g, action, input), false, action);

  // Taking it off the map or closing it to requests, from the whole settings form as the screen sends it, and only that.
  const form = (patch) => ({ ...fields, ...patch });
  const off = run(g, "owner", one, "group.update", form({ listed: false, accepting: false }));
  assert.equal(windsDown(g, off, "group.update", form({ listed: false, accepting: false })), true);
  const both = run(g, "owner", one, "group.update", form({ listed: false, description: "A much longer description than before" }));
  assert.equal(windsDown(g, both, "group.update", {}), false, "not with anything else changed alongside");
  assert.equal(windsDown(off, run(off, "owner", one, "group.update", { listed: true }), "group.update", {}), false, "nor back on the map");

  const full = grown(g, 760_000);
  for (const [action, input] of settling.slice(0, 4)) assert.equal(sizeProblem(full, full, action, input, 760_000), "", action);
  assert.match(sizeProblem(full, full, "meal.save", {}, 760_000), /history is full/);
  assert.equal(sizeProblem(full, full, "meal.save", {}, GROWTH_CAP - 1), "", "under the cap, anything goes");
});

test("requests answered over 30 days ago go on the next save; waiting ones and recent answers stay, and every answer is still told", t => {
  at(t, "2029-11-01");
  let g = run(base(), "cy", cy, "group.request", { inviteCode: base().inviteCode }); // waits two months
  jump(t, "2030-01-01");
  g = run(g, "bo", bo, "group.request", { inviteCode: g.inviteCode });
  g = run(g, "owner", one, "request.decline", { userId: "bo" });
  assert.equal(g.requests.find(r => r.userId === "bo").answeredAt, Date.parse("2030-01-01T12:00:00Z"));
  // Answered before answers were dated: counted from when it was asked.
  g.requests.push({ userId: "old", name: "Old", diners: [], message: "", status: "withdrawn", at: Date.parse("2029-10-01T12:00:00Z") });
  jump(t, "2030-01-31");
  const before = g;
  g = run(g, "owner", one, "request.decline", { userId: "cy" });
  assert.deepEqual(g.requests.map(r => [r.userId, r.status]), [["cy", "declined"], ["bo", "declined"]], "Old's went; Bo's, 30 days on, stays");
  assert.deepEqual(notices(before, g, "owner", 1).map(n => [n.kind, n.to.join()]), [["declined", "cy"]], "Cy, asked long ago, still hears the answer");
  jump(t, "2030-02-01");
  g = run(g, "owner", one, "group.update", { description: "Soup" });
  assert.deepEqual(g.requests.map(r => r.userId), ["cy"], "a day later, Bo's goes too");
});

test("a group full of answered requests isn't stuck: they go on the next save, and it takes on new things again", t => {
  at(t, "2029-11-01");
  let g = base();
  for (let i = 0; i < 40; i++) g.requests.push({ userId: `u${i}`, name: `U${i}`, diners: [], message: "x".repeat(18_000), status: "declined", at: Date.now(), answeredAt: Date.now() });
  g = grown(g, 749_000);
  jump(t, "2030-01-01");
  const venue = { name: "Bo's", address: "1 Lane", area: "Camden", lat: 51.5, lng: -0.1 };
  const next = run(g, "owner", one, "venue.add", venue);
  assert.deepEqual(next.requests, []);
  assert.ok(size(next) < GROWTH_CAP);
  assert.equal(sizeProblem(g, next, "venue.add", venue, size(next)), "");
});
