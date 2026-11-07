import test from "node:test";
import assert from "node:assert/strict";
import { createGroup, changeGroup, publicGroup } from "../app/lib/domain.ts";
import { getCookLocation } from "../app/lib/cook-location.ts";
import { changeDemoGroups, readDemoGroups, saveDemoGroups } from "../app/lib/demo-groups.ts";

const p = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
const q = { name: "Jo", color: "matcha", diners: [{ id: "jo", name: "Jo", diet: "" }] };
const venue = (name = "Kitchen") => ({ name, address: `${name} private address`, area: "Camden", lat: 51.54, lng: -0.14 });
const base = () => createGroup("owner", p, {
  name: "Supper", description: "", area: "Camden", color: "yolk", eligibility: "mixed", contributionRule: "household",
  listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: venue(),
});
const run = (g, action, fields = {}, actor = "owner") => changeGroup(g, actor, actor === "owner" ? p : q, action, fields);
const addMember = g => changeGroup(run(g, "group.request", {}, "jo"), "owner", p, "request.approve", { userId: "jo" }, q);
const meal = (date = "2030-01-07", patch = {}) => ({
  date, menu: "Dinner", ingredients: "", allergens: "", note: "", time: "19:00", pickupTime: "18:30",
  allowTable: true, allowPickup: true, seats: 8, ...patch,
});

test("new and older groups resolve only the household's own location until explicitly chosen", () => {
  let g = addMember(base());
  assert.equal(g.members[0].cookVenueId, g.venues[0].id);
  delete g.members[0].cookVenueId;
  assert.equal(getCookLocation(g, "owner").id, g.venues[0].id);
  assert.equal(getCookLocation(g, "jo"), undefined);
  assert.equal(getCookLocation(g, "outsider"), undefined);
  assert.throws(() => run(g, "meal.save", meal(), "jo"), /Choose or add your cook location/);
  g = run(g, "venue.add", venue("Jo's kitchen"), "jo");
  assert.equal(getCookLocation(g, "jo").id, g.venues[1].id);
});

test("defaults are personal, validated, and never included in public discovery data", () => {
  let g = addMember(base());
  g = run(g, "venue.add", venue("Other kitchen"));
  const first = g.venues[0].id, other = g.venues[1].id;
  assert.equal(getCookLocation(g, "owner").id, first);
  g = run(g, "venue.default", { venueId: other }, "jo");
  assert.equal(getCookLocation(g, "jo").id, other);
  assert.equal(getCookLocation(g, "owner").id, first);
  assert.throws(() => run(g, "venue.default", { venueId: other, userId: "owner" }, "jo"), /only your own/);
  assert.throws(() => run(g, "venue.default", { venueId: "foreign-group-venue" }), /in this group/);
  assert.throws(() => run(g, "venue.default", { venueId: other }, "outsider"), /accepted members/);
  const published = JSON.stringify(publicGroup(g));
  for (const secret of ["cookVenueId", first, other, "private address"]) assert.ok(!published.includes(secret));
});

test("adding a one-night location with makeDefault false does not silently save a default", () => {
  let g = addMember(base());
  g = run(g, "venue.add", { ...venue("One-night kitchen"), makeDefault: false }, "jo");
  const venueId = g.venues[1].id;
  assert.equal(getCookLocation(g, "jo"), undefined);
  g = run(g, "meal.save", meal("2030-01-07", { venueId }), "jo");
  assert.equal(g.dinners[0].venueId, venueId);
  assert.equal(getCookLocation(g, "jo"), undefined);
});

test("new dinners use the saved default, one-night overrides and host edits preserve booked venues", () => {
  let g = addMember(base());
  g = run(g, "venue.add", { ...venue("New kitchen"), makeDefault: true });
  const original = g.venues[0].id, next = g.venues[1].id;
  g = run(g, "meal.save", meal());
  assert.equal(g.dinners[0].venueId, next);
  g = run(g, "meal.save", meal("2030-01-08", { venueId: original }));
  assert.equal(getCookLocation(g, "owner").id, next);
  g = run(g, "venue.default", { venueId: original });
  assert.equal(g.dinners[0].venueId, next);
  g = run(g, "venue.default", { venueId: next }, "jo");
  g = run(g, "meal.save", meal("2030-01-09"), "jo");
  const joDinner = g.dinners.find(d => d.cookId === "jo");
  g = run(g, "meal.save", meal("2030-01-09", { id: joDinner.id, menu: "Edited by host" }));
  assert.equal(g.dinners.find(d => d.id === joDinner.id).venueId, next);
});

test("removed defaults are cleared and venues used by upcoming dinners cannot be removed", () => {
  let g = addMember(base());
  g = run(g, "venue.add", { ...venue("Shared kitchen"), makeDefault: true });
  const removeId = g.venues[1].id;
  g = run(g, "venue.default", { venueId: removeId }, "jo");
  g = run(g, "venue.remove", { venueId: removeId });
  assert.ok(g.members.every(m => m.cookVenueId !== removeId));
  assert.equal(getCookLocation(g, "jo"), undefined);
  assert.equal(getCookLocation(g, "owner").id, g.venues[0].id);
  g = run(g, "venue.add", venue("Another kitchen"));
  g = run(g, "meal.save", meal());
  assert.throws(() => run(g, "venue.remove", { venueId: g.dinners[0].venueId }), /upcoming dinner/);
});

test("a practice cook location survives storage and supplies the dinner default", () => {
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "ada", p, "group.request", { groupId });
  groups = changeDemoGroups(groups, "ada", p, "demo.approve", { groupId });
  const venueId = groups[0].venues[1].id;
  groups = changeDemoGroups(groups, "ada", p, "venue.default", { groupId, venueId });
  const values = new Map(), storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  saveDemoGroups(storage, "ada", groups);
  groups = readDemoGroups(storage, "ada");
  assert.equal(getCookLocation(groups[0], "ada").id, venueId);
  // Peckham's configured nights include Tuesday.
  groups = changeDemoGroups(groups, "ada", p, "meal.save", { groupId, ...meal("2030-01-08") });
  assert.equal(groups[0].dinners[0].venueId, venueId);
});
