import test from "node:test";
import assert from "node:assert/strict";
import { groupHull, hullCenter, placeLabels } from "../app/components/map-geometry.ts";

function encloses(hull, lat, lng) {
  let sign = 0;
  for (let i = 0; i < hull.length; i++) {
    const [ay, ax] = hull[i], [by, bx] = hull[(i + 1) % hull.length];
    const cross = (bx - ax) * (lat - ay) - (by - ay) * (lng - ax);
    if (Math.abs(cross) < 1e-10) continue;
    const next = Math.sign(cross);
    if (sign && next !== sign) return false;
    sign = next;
  }
  return hull.length >= 3;
}

test("one hotspot encloses every location, including distant outliers", () => {
  const locations = [
    { lat: 51.54, lng: -0.14 }, { lat: 51.56, lng: -0.12 },
    { lat: 51.52, lng: -0.16 }, { lat: 51.62, lng: -0.28 },
  ];
  const hull = groupHull(locations);
  for (const p of locations) assert.ok(encloses(hull, p.lat, p.lng));
});

test("one or repeated locations produce a padded area, not a point", () => {
  const p = { lat: 51.54, lng: -0.14 };
  const one = groupHull([p]);
  assert.equal(one.length, 12);
  assert.ok(encloses(one, p.lat, p.lng));
  assert.deepEqual(groupHull([p, p, p]), one);
});

test("antimeridian groups use a short connected polygon", () => {
  const hull = groupHull([{ lat: 10, lng: 179.98 }, { lat: 10.02, lng: -179.98 }]);
  const xs = hull.map(p => p[1]);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.1);
  assert.ok(encloses(hull, 10, 179.98));
  assert.ok(encloses(hull, 10.02, 180.02));
});

test("invalid locations cannot generate map geometry", () => {
  assert.deepEqual(groupHull([]), []);
  assert.deepEqual(groupHull([{ lat: NaN, lng: 0 }, { lat: 91, lng: 0 }, { lat: 0, lng: Infinity }]), []);
});

test("a group's label sits inside its one hotspot", () => {
  const spread = groupHull([{ lat: 51.474, lng: -0.068 }, { lat: 51.466, lng: -0.070 }, { lat: 51.470, lng: -0.060 }, { lat: 51.53, lng: -0.15 }]);
  const [lat, lng] = hullCenter(spread);
  assert.ok(encloses(spread, lat, lng));
  const [olat, olng] = hullCenter(groupHull([{ lat: 51.54, lng: -0.14 }]));
  assert.ok(Math.abs(olat - 51.54) < 1e-9 && Math.abs(olng + 0.14) < 1e-9);
  assert.equal(hullCenter([]), null);
});

const VIEW = { w: 300, h: 200 };
const ids = (open) => [...open.keys()].sort();

test("names open where they fit and fold to a mark where they would pile up", () => {
  const open = placeLabels([
    { id: "a", x: 60, y: 60, w: 100, h: 30 },
    { id: "b", x: 170, y: 70, w: 150, h: 30 }, // too long for the right edge, and the left runs into "a"
    { id: "c", x: 150, y: 160, w: 80, h: 30 },
  ], VIEW, 30);
  assert.deepEqual(ids(open), ["a", "c"]);
  assert.equal(open.get("a"), "right");
});

test("a name near the right edge opens to the left, keeping its mark in place", () => {
  assert.equal(placeLabels([{ id: "d", x: 260, y: 100, w: 100, h: 30 }], VIEW, 30).get("d"), "left");
});

test("the selected name always opens, ahead of the usual order, even out of view", () => {
  const open = placeLabels([
    { id: "a", x: 60, y: 60, w: 100, h: 30 },
    { id: "b", x: 80, y: 90, w: 100, h: 30, keep: true },
  ], VIEW, 30);
  assert.deepEqual(ids(open), ["b"]);
  assert.deepEqual(ids(placeLabels([{ id: "far", x: -500, y: 20, w: 80, h: 30, keep: true }], VIEW, 30)), ["far"]);
});

test("names stay inside the frame, off the controls, and never cover another group's mark", () => {
  const edge = { id: "edge", x: 20, y: 100, w: 120, h: 30 };
  assert.equal(placeLabels([edge], VIEW, 30).size, 1);
  assert.equal(placeLabels([edge], VIEW, 30, [], 10).size, 0);
  assert.equal(placeLabels([{ id: "off", x: -40, y: 100, w: 40, h: 30 }], VIEW, 30).size, 0);
  assert.equal(placeLabels([{ id: "under", x: 200, y: 40, w: 60, h: 30 }], VIEW, 30, [{ x0: 140, y0: 10, x1: 290, y1: 120 }]).size, 0);
  // Either way "mid" opens it would cover a neighbour's mark, and neither neighbour has room, so all stay marks.
  const open = placeLabels([
    { id: "mid", x: 150, y: 100, w: 120, h: 30 },
    { id: "west", x: 100, y: 100, w: 300, h: 30 },
    { id: "east", x: 200, y: 100, w: 300, h: 30 },
  ], VIEW, 30);
  assert.equal(open.size, 0);
});
