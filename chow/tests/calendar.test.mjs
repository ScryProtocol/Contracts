import test from "node:test";
import assert from "node:assert/strict";
import { changeGroup, createGroup } from "../app/lib/domain.ts";
import { FEED_WEEKS_BACK, calendarFeed, feedEvents, feedRole, foldLine, icsText } from "../app/lib/calendar.ts";

// A calendar feed people subscribe to once: every dinner they cook or are booked into, across their groups, as a
// calendar file that follows the week as it changes.

const ada = { name: "Ada Lovelace", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "" }, { id: "eli", name: "Eli", diet: "" }] };
const bo = { name: "Bo", color: "ube", diners: [{ id: "bo", name: "Bo", diet: "" }] };
const base = (patch = {}) => createGroup("owner", ada, {
  name: "Supper, Camden", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road; Camden", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});
const run = (g, who, p, action, data = {}, applicant) => changeGroup(g, who, p, action, data, applicant);
/** Joins as a cook, so booking any dinner needs no cover. */
function add(g, id, profile) {
  g = run(g, id, profile, "group.request", { inviteCode: g.inviteCode, joiningRole: "cook" });
  return run(g, "owner", ada, "request.approve", { userId: id }, profile);
}
const at = (t, when) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(when + "T12:00:00Z") }); };
const on = (g, date) => g.dinners.find(d => d.date === date);
const cook = (g, who, p, date, extra = {}) => run(g, who, p, "meal.save", { date, menu: "Dal, rice", ingredients: "", allergens: "Nuts", note: "Bring a box", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...extra });
const book = (g, who, p, date, mode, dinerIds = p.diners.map(d => d.id)) => run(g, who, p, "rsvp.set", { mealId: on(g, date).id, mode, dinerIds });
const LINK = "https://pogchamp.tv/chow/";
const TODAY = "2030-01-01", WED = "2030-01-09", THU = "2030-01-10", FRI = "2030-01-11";

test("every dinner you cook, eat at or pick up is an event; skipped, unanswered and other people's aren't", t => {
  at(t, TODAY);
  let g = add(add(base(), "couple", two), "bo", bo);
  g = cook(cook(cook(g, "owner", ada, WED), "bo", bo, THU), "bo", bo, FRI, { menu: "Soup" });
  g = book(g, "couple", two, WED, "table");
  g = book(g, "couple", two, THU, "pickup", ["mo"]);
  g = book(g, "couple", two, FRI, "skip", []);
  const couple = feedEvents([g], "couple", TODAY, LINK);
  assert.deepEqual(couple.map(e => [e.date, e.start, e.end, e.summary, e.tentative]), [
    [WED, "19:00", "20:30", "Dinner at Ada’s: Dal, rice", false],
    [THU, "18:30", "19:00", "Pick up Dal, rice from Bo", false],
  ]);
  assert.match(couple[0].description, /^Ada cooking\. You’re at the table \(both of you\)\.\nMenu: Dal, rice\nContains: Nuts\nBring a box\nTable at 7 pm · Pickup from 6:30 pm\nSupper, Camden · https/);
  assert.match(couple[1].description, /You’re picking up \(one of you\)/);
  assert.equal(couple[0].location, "Ada's, 42 Private Road; Camden");
  assert.equal(couple[0].uid, `${g.id}.${on(g, WED).id}@chow`);
  // Ada cooks Wednesday: from 90 minutes before the earliest serving time until 90 after the table, for the plates booked.
  const own = feedEvents([g], "owner", TODAY, LINK);
  assert.deepEqual(own.map(e => [e.date, e.start, e.end, e.summary]), [[WED, "17:00", "20:30", "Cook Dal, rice for Supper, Camden"]]);
  assert.match(own[0].description, /^You’re cooking for 3 plates\./);
  // Bo cooks Thursday and Friday, and isn't booked anywhere else.
  assert.deepEqual(feedEvents([g], "bo", TODAY, LINK).map(e => e.summary), ["Cook Dal, rice for Supper, Camden", "Cook Soup for Supper, Camden"]);
  assert.equal(feedRole(on(g, FRI), "couple"), null);
  assert.deepEqual(feedEvents([g], "stranger", TODAY, LINK), []);
});

test("a dinner given up stays on the calendar of whoever's booked, as tentative, and leaves its cook's", t => {
  at(t, TODAY);
  let g = add(base(), "couple", two);
  g = cook(g, "owner", ada, WED);
  g = book(g, "couple", two, WED, "table");
  g = run(g, "owner", ada, "meal.remove", { mealId: on(g, WED).id });
  assert.deepEqual(feedEvents([g], "owner", TODAY, LINK), []);
  const [e] = feedEvents([g], "couple", TODAY, LINK);
  assert.deepEqual([e.summary, e.tentative, e.location], ["Dinner with Supper, Camden: dinner (cook needed)", true, ""]);
  assert.match(e.description, /^Nobody’s cooking it yet\./);
});

test("the feed reaches eight weeks back, spans every group, and is a well-formed calendar file", t => {
  at(t, TODAY);
  let g = add(base(), "couple", two);
  g = cook(g, "owner", ada, WED);
  let other = createGroup("couple", two, { name: "Second group", description: "", area: "Peckham", color: "ube", eligibility: "mixed", contributionRule: "household", listed: true, accepting: true, maxDiners: 8, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6], venue: { name: "Mo's", address: "1 Road", area: "Peckham", lat: 51.47, lng: -0.07 } });
  other = run(other, "couple", two, "meal.save", { date: "2030-01-14", menu: "Soup; bread, butter", ingredients: "", allergens: "", note: "", venueId: other.venues[0].id, time: "18:00", pickupTime: "18:00", allowTable: true, allowPickup: false, seats: 4 });
  g = book(g, "couple", two, WED, "table");
  const later = "2030-02-20";
  const events = feedEvents([g, other], "couple", later, LINK);
  assert.deepEqual(events.map(e => e.date), [WED, "2030-01-14"], "both groups, in date order, still within eight weeks");
  assert.deepEqual(feedEvents([g, other], "couple", "2030-03-12", LINK).map(e => e.date), [], `gone ${FEED_WEEKS_BACK} weeks on`);
  const ics = calendarFeed([g, other], "couple", later, LINK, new Date("2030-02-20T09:30:00Z"));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.match(ics, /DTSTAMP:20300220T093000Z/);
  assert.match(ics, /DTSTART:20300109T190000Z\r\nDTEND:20300109T203000Z/, "a London group in January: its times are UTC as they stand");
  assert.ok(ics.includes("SUMMARY:Cook Soup\\; bread\\, butter for Second group"), "commas and semicolons escaped");
  assert.match(ics, /STATUS:CONFIRMED/);
  assert.match(ics, /REFRESH-INTERVAL;VALUE=DURATION:PT1H/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, `folded: ${line.length}`);
});

test("a note with a bare CR in it stays inside its own DESCRIPTION", t => {
  at(t, TODAY);
  let g = add(base(), "couple", two);
  g = cook(g, "owner", ada, WED, { note: "Bring a box\rSTATUS:CANCELLED" });
  g = book(g, "couple", two, WED, "table");
  const ics = calendarFeed([g], "couple", TODAY, LINK, new Date("2030-01-01T09:30:00Z"));
  assert.ok(!/\r(?!\n)/.test(ics), "no CR but the CRLF that ends each line");
  assert.deepEqual(ics.split("\r\n").filter((line) => line.startsWith("STATUS:")), ["STATUS:CONFIRMED"]);
  assert.ok(ics.replace(/\r\n /g, "").includes("Bring a box\\nSTATUS:CANCELLED"), "the note is kept, escaped");
});

test("text is escaped and long lines fold without splitting a character", () => {
  assert.equal(icsText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  // Every kind of line break, a CR alone included: none is left in to end the line early.
  assert.equal(icsText("one\r\ntwo\rthree\nfour\r\rfive"), "one\\ntwo\\nthree\\nfour\\n\\nfive");
  assert.ok(!/[\r\n]/.test(icsText("Bring a box\rSTATUS:CANCELLED")), "a bare CR can't start a property of its own");
  const long = "DESCRIPTION:" + "é".repeat(100);
  const folded = foldLine(long);
  assert.equal(folded.replace(/\r\n /g, ""), long);
  for (const part of folded.split("\r\n")) assert.ok(new TextEncoder().encode(part).length <= 75);
  assert.equal(foldLine("short"), "short");
});
