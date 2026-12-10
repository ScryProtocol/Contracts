import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup } from "../app/lib/domain.ts";
import { notices } from "../app/lib/notices.ts";
import { ACCOUNT, NEEDED, pushPath, renderChatDigest, renderChatPush, renderNotice, renderPush } from "../app/lib/notify-text.ts";

// What a change means to the people in a group, read off the group before and after it: who hears what.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const bo = { name: "Bo", color: "matcha", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const cy = { name: "Cy & Di", color: "soda", diners: [{ id: "cy", name: "Cy", diet: "" }, { id: "di", name: "Di", diet: "" }] };
const base = () => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
const cook = (g, who, p, date, menu = "Dal", extra = {}) => run(g, who, p, "meal.save", { date, menu, ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...extra });
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const told = (before, after, actor) => notices(before, after, actor, 1).map((n) => [n.kind, n.to.sort().join("+")]);
const MON = "2030-01-07", TUE = "2030-01-08";

test("a request tells the hosts, its answer tells who asked, and a removal tells who went", t => {
  at(t, "2030-01-01");
  let g = base();
  const asked = run(g, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  assert.deepEqual(told(g, asked, "bo"), [["request", "ada"]]);
  assert.deepEqual(notices(g, asked, "bo", 1)[0].payload, { group: "Supper", name: "Bo", diners: 1, role: "cook" });
  const approved = run(asked, "ada", ada, "request.approve", { userId: "bo" }, bo);
  assert.deepEqual(told(asked, approved, "ada"), [["approved", "bo"]]);
  // A second host hears requests too, and Ada doesn't hear what she did herself.
  let two = run(approved, "ada", ada, "member.role", { userId: "bo", role: "host" });
  const cyAsks = run(two, "cy", cy, "group.request", { inviteCode: two.inviteCode, joiningRole: "paid", spot: { diners: 2, cents: 2500, currency: "GBP" } });
  assert.deepEqual(told(two, cyAsks, "cy"), [["request", "ada+bo"]]);
  const declined = run(cyAsks, "bo", bo, "request.decline", { userId: "cy" });
  assert.deepEqual(told(cyAsks, declined, "bo"), [["declined", "cy"]]);
  const removed = run(two, "ada", ada, "member.remove", { userId: "bo" });
  assert.deepEqual(told(two, removed, "ada"), [["removed", "bo"]]);
  const left = run(two, "bo", bo, "group.leave");
  assert.deepEqual(told(two, left, "bo"), [], "leaving is your own doing");
  assert.deepEqual(told(g, g, "ada"), [], "nothing changed, nothing said");
});

test("a request changed while it waits tells the hosts once: three submissions, one notice; asked again after an answer, they hear again", t => {
  at(t, "2030-01-01");
  let g = run(run(base(), "bo", bo, "group.request", { inviteCode: base().inviteCode, joiningRole: "cook" }), "ada", ada, "request.approve", { userId: "bo" }, bo);
  g = run(g, "ada", ada, "member.role", { userId: "bo", role: "host" });
  const heard = [];
  for (const ask of [{ joiningRole: "cook", message: "Hello!" }, { joiningRole: "cook", message: "Hello! We cook a lot of dal." }, { joiningRole: "paid", spot: { diners: 2, cents: 2500, currency: "GBP" } }]) {
    t.mock.timers.tick(60_000); // a minute between each, as a person changing their mind takes
    const next = run(g, "cy", cy, "group.request", { inviteCode: g.inviteCode, ...ask });
    heard.push(...notices(g, next, "cy", 1));
    g = next;
  }
  assert.deepEqual(heard.map((n) => [n.kind, n.to.sort().join("+")]), [["request", "ada+bo"]], "the hosts heard once, of the first");
  assert.deepEqual(g.requests.filter((r) => r.userId === "cy").map((r) => [r.status, r.joiningRole]), [["pending", "paid"]], "and see it as it is now");
  const withdrawn = run(g, "cy", cy, "request.withdraw");
  const again = run(withdrawn, "cy", cy, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  assert.deepEqual(told(withdrawn, again, "cy"), [["request", "ada+bo"]], "withdrawn and asked again: a new request");
  const declined = run(again, "ada", ada, "request.decline", { userId: "cy" });
  const after = run(declined, "cy", cy, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  assert.deepEqual(told(declined, after, "cy"), [["request", "ada+bo"]], "declined and asked again: a new request");
});

test("bookings tell the cook, a menu or a claim tells the booked, and giving up tells them a cook is needed", t => {
  at(t, "2030-01-01");
  let g = run(run(base(), "bo", bo, "group.request", { inviteCode: base().inviteCode, joiningRole: "cook" }), "ada", ada, "request.approve", { userId: "bo" }, bo);
  g = run(g, "bo", bo, "member.joining", { joiningRole: "cook" });
  // Ada's usual Monday claims the 7th with no menu yet: nobody's booked in, so nothing is said.
  const noMenu = run(g, "ada", ada, "plan.save", { cook: { night: 0, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 }, join: null });
  assert.ok(noMenu.dinners.some((d) => d.date === MON && !d.menu));
  assert.deepEqual(told(g, noMenu, "ada"), [], "a dinner nobody's booked into yet says nothing");
  const monday = noMenu.dinners.find((d) => d.date === MON);
  const booked = run(noMenu, "bo", bo, "rsvp.set", { mealId: monday.id, dinerIds: ["bo"], mode: "table" });
  assert.deepEqual(told(noMenu, booked, "bo"), [["booked", "ada"]]);
  assert.deepEqual(notices(noMenu, booked, "bo", 1)[0].payload, { group: "Supper", date: MON, who: "Bo", plates: 1, mode: "table", mealId: monday.id });
  const skipped = run(booked, "bo", bo, "rsvp.set", { mealId: monday.id, dinerIds: [], mode: "skip" });
  assert.deepEqual(told(booked, skipped, "bo"), [], "skipping says nothing");
  const menu = cook(booked, "ada", ada, MON, "Dal", { id: monday.id });
  assert.deepEqual(told(booked, menu, "ada"), [["menu", "bo"]]);
  assert.equal(notices(booked, menu, "ada", 1)[0].payload.menu, "Dal");
  const same = cook(menu, "ada", ada, MON, "Dal and rice", { id: monday.id });
  assert.deepEqual(told(menu, same, "ada"), [], "a menu changed isn't a menu added");
  // Ada gives her night up: Bo, booked in, hears a cook is needed. Bo takes it over: nobody's told twice over.
  const gone = run(menu, "ada", ada, "meal.remove", { mealId: monday.id });
  assert.deepEqual(told(menu, gone, "ada"), [["givenUp", "bo"]]);
  // Someone asks for dinner on an open night and Ada claims it with a menu: they hear it's on.
  const asked = run(g, "bo", bo, "day.request", { date: TUE, dinerIds: ["bo"], mode: "table" });
  const claimed = cook(asked, "ada", ada, TUE, "Soup");
  assert.deepEqual(told(asked, claimed, "ada"), [["menu", "bo"]]);
});

test("offers to cook in someone's place go to the one asked or to everyone, and answers go back", t => {
  at(t, "2030-01-01");
  let g = base();
  for (const [id, p] of [["bo", bo], ["cy", cy]]) {
    g = run(g, id, p, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
    g = run(g, "ada", ada, "request.approve", { userId: id }, p);
  }
  g = cook(g, "ada", ada, MON);
  const meal = g.dinners[0].id;
  const toBo = run(g, "ada", ada, "night.ask", { mealId: meal, toUserId: "bo", cents: 2500 });
  assert.deepEqual(told(g, toBo, "ada"), [["offerMade", "bo"]]);
  assert.equal(notices(g, toBo, "ada", 1)[0].payload.asked, true);
  const toAll = run(g, "ada", ada, "night.ask", { mealId: meal, toUserId: null, owe: true });
  assert.deepEqual(told(g, toAll, "ada"), [["offerMade", "bo+cy"]]);
  const pay = toBo.nightPays.find((p) => p.status === "pending");
  const declined = run(toBo, "bo", bo, "night.decline", { payId: pay.id });
  assert.deepEqual(told(toBo, declined, "bo"), [["offerAnswered", "ada"]]);
  assert.equal(notices(toBo, declined, "bo", 1)[0].payload.status, "declined");
});

test("the words: a subject and a plain-text body each, with the app and the way to stop them under every one", () => {
  const link = "https://example.test/chow/?g=1", manage = "https://example.test/chow/api/notices?prefs=1&u=x&k=y";
  const m = renderNotice({ kind: "request", payload: { group: "Supper", name: "Bo", diners: 2, role: "paid" } }, link, manage);
  assert.equal(m.subject, "Bo asked to join Supper");
  assert.match(m.text, /^Bo \(2 diners\) asked to join Supper with a paid spot\. Say yes or no in People\./);
  assert.ok(m.text.endsWith(`— chow · ${link}\nEmail from chow: ${manage}`));
  assert.equal(renderNotice({ kind: "booked", payload: { group: "Supper", date: "2030-01-15", who: "Cy & Di", plates: 2, mode: "pickup" } }, link, manage).subject, "Cy & Di booked for Tuesday 15 January");
  assert.match(renderNotice({ kind: "offerMade", payload: { group: "Supper", date: "2030-01-15", by: "Ada", cents: 2500, currency: "GBP", owe: false, asked: false } }, link, manage).subject, /Ada is offering Tuesday 15 January for £25/);
  assert.match(renderNotice({ kind: "offerMade", payload: { group: "Supper", date: "2030-01-15", by: "Ada", cents: 0, currency: "GBP", owe: true, asked: true } }, link, manage).text, /for a night they’ll owe you/);
  assert.match(renderNotice({ kind: "reset", payload: { link: "https://example.test/chow/?reset=abc" } }, link, manage).text, /https:\/\/example\.test\/chow\/\?reset=abc/);
  const digest = renderChatDigest("Supper", [{ name: "Ada", text: "Soup tonight" }, { name: "Bo", text: "x".repeat(200) }], link, manage);
  assert.equal(digest.subject, "2 new messages in Supper");
  assert.match(digest.text, /^Ada: Soup tonight\nBo: x{139}…\n/);
  assert.ok(NEEDED.has("request") && NEEDED.has("booked") && !NEEDED.has("chat") && !NEEDED.has("menu"), "requests and bookings, not talk or menus");
});

test("as a notification: the email's subject and words, no foot and no link, opening the group on the tab it's about", () => {
  const link = "https://example.test/?g=g1", manage = "https://example.test/api/notices?prefs=1&u=x&k=y";
  const payloads = {
    request: { group: "Supper", name: "Bo", diners: 2, role: "paid" },
    approved: { group: "Supper" }, declined: { group: "Supper" }, removed: { group: "Supper" },
    booked: { group: "Supper", date: "2030-01-15", who: "Ada", plates: 2, mode: "table", mealId: "m1" },
    givenUp: { group: "Supper", date: "2030-01-15", by: "Ada" },
    menu: { group: "Supper", date: "2030-01-15", menu: "Dal", cook: "Ada", mealId: "m1" },
    remind: { group: "Supper", date: "2030-01-15", cook: "Ada", menu: "Dal" },
    callAsked: { group: "Supper", date: "2030-01-15", by: "Ada" },
    callAnswered: { group: "Supper", date: "2030-01-15", by: "Ada", status: "accepted" },
    offerMade: { group: "Supper", date: "2030-01-15", by: "Ada", cents: 2500, currency: "GBP", owe: false, asked: false },
    offerAnswered: { group: "Supper", date: "2030-01-15", by: "Ada", status: "declined" },
    owedFixed: { group: "Supper", by: "Ada" },
    chat: { name: "Ada", text: "Soup?" },
  };
  const tabs = { request: "people", callAsked: "money", callAnswered: "money", owedFixed: "money", chat: "chat" };
  for (const [kind, payload] of Object.entries(payloads)) {
    const push = renderPush({ kind, payload }, "g1", "n-" + kind);
    const mail = renderNotice({ kind, payload }, link, manage);
    assert.equal(push.title, mail.subject, kind);
    assert.ok(mail.text.startsWith(push.body + "\n\n— chow"), `${kind}: the email's words, without its foot`);
    assert.doesNotMatch(push.body, /https?:|— chow|Email from chow/, `${kind}: no link and no foot`);
    assert.equal(push.tag, "n-" + kind);
    const meal = payload.mealId ? "&meal=m1" : "";
    assert.equal(push.url, kind === "removed" ? "" : `?g=g1${meal}#${tabs[kind] ?? "week"}`, kind);
  }
  assert.equal(renderPush({ kind: "booked", payload: payloads.booked }, "g1", "n").title, "Ada booked for Tuesday 15 January");
  assert.equal(renderPush({ kind: "booked", payload: payloads.booked }, "g1", "n").body, "Ada booked 2 plates at the table for your dinner on Tuesday 15 January.");
  // About the account itself: never on a lock screen, wherever it would go.
  for (const kind of ACCOUNT) {
    assert.equal(renderPush({ kind, payload: { link: "https://example.test/?reset=abc", to: "a@example.test" } }, "", "n"), null, kind);
    assert.equal(pushPath(kind, "", {}), "");
  }
  assert.equal(pushPath("booked", "a b&c", { mealId: "m/1" }), "?g=a%20b%26c&meal=m%2F1#week", "ids are escaped");
  assert.equal(pushPath("approved", "", {}), "", "no group, nowhere in particular");
});

test("chat as a notification: one message says who and what, several the last few, and each replaces the last for that group", () => {
  const one = renderChatPush("Supper", [{ name: "Ada", text: "Soup tonight?" }], "g1");
  assert.deepEqual(one, { title: "Ada in Supper", body: "Soup tonight?", url: "?g=g1#chat", tag: "chat:g1" });
  assert.equal(renderChatPush("Supper", [{ name: "Ada", text: "x".repeat(200) }], "g1").body, "x".repeat(139) + "…");
  const many = renderChatPush("Supper", [{ name: "Ada", text: "Soup?" }, { name: "Bo", text: "Yes" }, { name: "Cy", text: "Bread too" }, { name: "Ada", text: "Lovely" }], "g1");
  assert.equal(many.title, "4 new messages in Supper");
  assert.equal(many.body, "Bo: Yes\nCy: Bread too\nAda: Lovely");
  assert.equal(many.tag, "chat:g1");
  assert.equal(many.url, "?g=g1#chat");
});
