import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, currentGroup, leaveBlockers, publicGroup, today, zoneOf } from "../app/lib/domain.ts";
import { calendarFeed, utcStamp, zoneOffsetMinutes } from "../app/lib/calendar.ts";
import { DEFAULT_ZONE, ZONES, deviceZone, isZone, zoneChoices, zoneLabel } from "../app/lib/zones.ts";

// Where a group is, as a clock: "today", "past" and "tonight" are read in the group's own time zone, on the server and
// in the calendar feed, so a group in New York opens tonight's card at midnight there, not at 05:00.

const ada = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const base = (patch = {}) => createGroup("ada", ada, {
  name: "Supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
});
const run = (g, action, data = {}) => changeGroup(g, "ada", ada, action, data);
const cook = (g, date) => run(g, "meal.save", { date, menu: "Dal", ingredients: "", allergens: "", note: "", venueId: g.venues[0].id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const at = (t, iso) => { t.mock.timers.reset(); t.mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) }); };

test("a group has a time zone to choose, any the runtime knows, and is London's until it does", () => {
  assert.equal(zoneOf(base()), DEFAULT_ZONE, "a group made without one is London's");
  assert.equal(base().timeZone, undefined, "and stores none, like groups saved before zones existed");
  const ny = base({ timeZone: "America/New_York" });
  assert.equal(ny.timeZone, "America/New_York");
  assert.equal(zoneOf(ny), "America/New_York");
  assert.equal(publicGroup(ny).timeZone, "America/New_York", "listings carry it, so screens outside the group read tonight as it does");
  assert.equal(publicGroup(base()).timeZone, undefined);
  assert.throws(() => base({ timeZone: "Mars/Olympus_Mons" }), /Choose a time zone from the list/);
  const moved = run(base(), "group.update", { timeZone: "Europe/Paris" });
  assert.equal(moved.timeZone, "Europe/Paris");
  assert.throws(() => run(base(), "group.update", { timeZone: "" }), /Choose a time zone/);
});

test("late evening in New York is already tomorrow in London: each group's today is its own", t => {
  at(t, "2030-01-08T03:30:00Z"); // 22:30 on the 7th in New York; 03:30 on the 8th in London
  const london = base(), ny = base({ timeZone: "America/New_York" });
  assert.equal(today(), "2030-01-08");
  assert.equal(today(london), "2030-01-08");
  assert.equal(today(ny), "2030-01-07");
  assert.throws(() => cook(london, "2030-01-07"), /Past dinners cannot be changed/, "in London the 7th has gone");
  const tonight = cook(ny, "2030-01-07");
  assert.equal(tonight.dinners[0].date, "2030-01-07", "in New York it's still tonight, and can be cooked");
  assert.equal(leaveBlockers(tonight, "ada").cooking.length, 1, "and still counts as a coming night of the cook's");
  assert.equal(currentGroup(tonight).dinners.length, 1);
  // Midnight in New York, and no later: the card for the 7th closes, as the plan asks.
  at(t, "2030-01-08T05:00:00Z");
  assert.equal(today(ny), "2030-01-08");
  assert.throws(() => cook(ny, "2030-01-07"), /Past dinners cannot be changed/);
  at(t, "2030-01-08T04:59:00Z");
  assert.equal(today(ny), "2030-01-07");
});

test("the calendar feed writes each group's times from its own clock, as UTC", t => {
  at(t, "2030-01-01T12:00:00Z");
  assert.equal(zoneOffsetMinutes(Date.parse("2030-01-15T12:00:00Z"), "America/New_York"), -300);
  assert.equal(zoneOffsetMinutes(Date.parse("2030-07-15T12:00:00Z"), "America/New_York"), -240);
  assert.equal(zoneOffsetMinutes(Date.parse("2030-07-15T12:00:00Z"), "Europe/London"), 60);
  assert.equal(zoneOffsetMinutes(Date.parse("2030-01-15T12:00:00Z"), "Asia/Kolkata"), 330);
  assert.equal(utcStamp("2030-01-09", "19:00", "Europe/London"), "20300109T190000Z");
  assert.equal(utcStamp("2030-07-09", "19:00", "Europe/London"), "20300709T180000Z", "British Summer Time");
  assert.equal(utcStamp("2030-01-09", "19:00", "America/New_York"), "20300110T000000Z", "7 pm in New York is midnight UTC");
  assert.equal(utcStamp("2030-07-09", "19:00", "America/New_York"), "20300709T230000Z");
  assert.equal(utcStamp("2030-03-30", "01:30", "Europe/London"), "20300330T013000Z", "the clocks go forward at 01:00 on the 30th: 01:30 London reads as 00:30Z, the stamp lands on the hour after the gap");
  assert.equal(utcStamp("2030-07-09", "19:00", "Asia/Kolkata"), "20300709T133000Z");
  let ny = cook(base({ timeZone: "America/New_York" }), "2030-01-09");
  const ics = calendarFeed([ny], "ada", "2030-01-02", "https://example.test/chow/");
  assert.match(ics, /DTSTART:20300109T220000Z\r\nDTEND:20300110T013000Z/, "cooking from 17:00 (an hour and a half before the 18:30 pickup) to 20:30 New York time");
});

test("the list to choose from is short, takes in a device's own zone, and names each by its city and offset", () => {
  assert.ok(ZONES.includes("Europe/London") && ZONES.includes("America/New_York") && ZONES.length < 50);
  assert.ok(zoneChoices("Asia/Kathmandu").includes("Asia/Kathmandu"), "the device's zone joins the list");
  assert.ok(!zoneChoices("Nowhere/Land", "", null, undefined).includes("Nowhere/Land"), "a zone the runtime doesn't know doesn't");
  assert.equal(zoneChoices("Europe/London").length, ZONES.length, "one already there isn't doubled");
  assert.equal(zoneLabel("America/New_York", Date.parse("2030-01-15T12:00:00Z")), "New York (GMT-5)");
  assert.equal(zoneLabel("Europe/London", Date.parse("2030-07-15T12:00:00Z")), "London (GMT+1)");
  assert.equal(zoneLabel("Asia/Kolkata", Date.parse("2030-01-15T12:00:00Z")), "Kolkata (GMT+5:30)");
  assert.ok(isZone("Europe/Paris") && !isZone("Europe/Nowhere") && !isZone("") && !isZone(42));
  assert.ok(isZone(deviceZone()), "this device's zone is one the runtime knows");
});
