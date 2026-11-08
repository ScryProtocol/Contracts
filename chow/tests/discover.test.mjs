import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, distanceTo, fitsKind, isSample, nearest, readPlace, savePlace, shortArea } from "../app/lib/discover.ts";
import { SAMPLE_GROUPS } from "../app/lib/sample-groups.ts";

// Finding a group: which groups a filter shows, which are nearest, how an area reads, and the remembered place.

const listing = (id, name, eligibility, lat, lng) => ({
  id, name, description: "", area: "Somewhere", color: "yolk", eligibility, contributionRule: "household", listed: true, accepting: true,
  maxDiners: 8, memberCount: 2, householdCount: 2, weeklyPrice: 2500, currency: "GBP", nights: [1], relationship: "none",
  locations: lat === undefined ? [] : [{ lat, lng, area: "Somewhere" }],
});

test("Singles and Couples each include groups for everyone, which they could join; All is everything", () => {
  assert.deepEqual(KINDS.map(k => k.value), ["all", "singles", "couples"], "no third option: both of the others already include groups for everyone");
  for (const e of ["singles", "couples", "mixed"]) assert.ok(fitsKind(e, "all"));
  assert.ok(fitsKind("singles", "singles"));
  assert.ok(fitsKind("mixed", "singles"), "a single person can join a group for everyone");
  assert.ok(!fitsKind("couples", "singles"));
  assert.ok(fitsKind("couples", "couples"));
  assert.ok(fitsKind("mixed", "couples"));
  assert.ok(!fitsKind("singles", "couples"));
});

test("the nearest real groups come by distance, never a practice group; with no place known, real groups by name", () => {
  const here = { lat: 51.50, lng: -0.10 };
  const groups = [
    listing("far", "Far Table", "mixed", 51.60, -0.10),
    listing("near", "Near Table", "mixed", 51.51, -0.10),
    listing("nowhere", "Nowhere Table", "mixed"),
    ...SAMPLE_GROUPS.slice(0, 3),
  ];
  assert.deepEqual(nearest(groups, here, 2).map(g => g.id), ["near", "far"]);
  assert.deepEqual(nearest(groups, here, 5).map(g => g.id), ["near", "far", "nowhere"], "a group with no patch to measure comes last, and practice groups not at all");
  assert.deepEqual(nearest(groups, null, 5).map(g => g.name), ["Far Table", "Near Table", "Nowhere Table"]);
  assert.ok(SAMPLE_GROUPS.every(g => isSample(g.id)));
  assert.equal(Math.round(distanceTo(groups[0], here)), 11, "about 11 km from one tenth of a degree of latitude");
  assert.equal(distanceTo(groups[2], here), null);
  assert.equal(distanceTo(groups[1], null), null);
});

test("an area reads like a neighbourhood: the first part of a long place name, capped", () => {
  assert.equal(shortArea("Peckham, London Borough of Southwark, London, Greater London, England, SE15, United Kingdom"), "Peckham");
  assert.equal(shortArea("SE15 4ST, Peckham, London"), "SE15 4ST");
  assert.equal(shortArea("  Leeds  "), "Leeds");
  assert.equal(shortArea(", London"), ", London".trim().slice(0, 60), "nothing before the comma: the label as it is, trimmed");
  assert.equal(shortArea("x".repeat(80)).length, 60);
});

test("the place the map was last taken to is kept on the device, read back checked, and can be forgotten", () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  assert.equal(readPlace(storage), null);
  assert.equal(readPlace(undefined), null, "no storage at all is fine");
  savePlace(storage, { label: "Peckham, London", lat: 51.474, lng: -0.068 });
  assert.deepEqual(readPlace(storage), { label: "Peckham, London", lat: 51.474, lng: -0.068 });
  store.set("chow.place", JSON.stringify({ label: "Nowhere", lat: 123, lng: 0 }));
  assert.equal(readPlace(storage), null, "an impossible latitude is ignored");
  store.set("chow.place", "not json");
  assert.equal(readPlace(storage), null);
  savePlace(storage, { label: "Leeds", lat: 53.8, lng: -1.55 });
  savePlace(storage, null);
  assert.equal(readPlace(storage), null, "forgotten");
  savePlace(undefined, { label: "Leeds", lat: 53.8, lng: -1.55 });
});
