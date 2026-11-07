// Pure geometry helpers for map overlays and their labels. No imports, no side effects.

type Pt = { x: number; y: number }; // x = longitude, y = latitude

const RING_POINTS = 12;
const RADIUS_DEG = 0.009;
const MIN_COS = 0.15;

/** Map a longitude difference into [-180, 180). */
function wrapDelta(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

/** Z component of (a - o) x (b - o); > 0 means a counter-clockwise turn. */
function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** One monotone-chain half hull; drops its last point (shared with the other half). */
function halfHull(sorted: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of sorted) {
    while (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      if (!a || !b || cross(a, b, p) > 0) break;
      out.pop();
    }
    out.push(p);
  }
  out.pop();
  return out;
}

/**
 * One connected hotspot polygon enclosing every provided public coarse location.
 * Returns Leaflet [lat, lng] vertices. Longitudes are normalized around the first
 * valid location and left unwrapped, so a group straddling the antimeridian renders
 * as the short crossing rather than a world-spanning polygon.
 */
export function groupHull(locations: { lat: number; lng: number }[]): [number, number][] {
  const pts: Pt[] = [];
  let ref: number | null = null;
  for (const loc of Array.isArray(locations) ? locations : []) {
    const lat = loc?.lat;
    const lng = loc?.lng;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (ref === null) ref = lng;
    const cx = ref + wrapDelta(lng - ref);
    const rx = RADIUS_DEG / Math.max(MIN_COS, Math.cos((lat * Math.PI) / 180));
    for (let k = 0; k < RING_POINTS; k++) {
      const t = (2 * Math.PI * k) / RING_POINTS;
      const y = Math.min(90, Math.max(-90, lat + RADIUS_DEG * Math.sin(t)));
      pts.push({ x: cx + rx * Math.cos(t), y });
    }
  }
  if (pts.length === 0) return [];
  pts.sort((p, q) => p.x - q.x || p.y - q.y);
  const hull = halfHull(pts).concat(halfHull(pts.slice().reverse()));
  return hull.map((p): [number, number] => [p.y, p.x]);
}

/** Where a group's name sits: the area-weighted centre of its hull, as [lat, lng], or null for no hull. */
export function hullCenter(hull: [number, number][]): [number, number] | null {
  const first = hull[0];
  if (!first) return null;
  // Measured from the first vertex, so city-scale coordinates keep their precision.
  const [oy, ox] = first;
  let area = 0, cx = 0, cy = 0, sx = 0, sy = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if (!a || !b) continue;
    const ay = a[0] - oy, ax = a[1] - ox, by = b[0] - oy, bx = b[1] - ox;
    const f = ax * by - bx * ay;
    area += f;
    cx += (ax + bx) * f;
    cy += (ay + by) * f;
    sx += ax;
    sy += ay;
  }
  if (Math.abs(area) < 1e-14) return [oy + sy / hull.length, ox + sx / hull.length];
  return [oy + cy / (3 * area), ox + cx / (3 * area)];
}

/** A box in map container pixels. */
export type Rect = { x0: number; y0: number; x1: number; y1: number };
/**
 * A label whose mark (a `mark`-px square) is centred on (x, y); open, it is `w` by `h` px with the mark at one end
 * and the name running right, or left when flipped. `keep`: always open (the selected group).
 */
export type LabelBox = { id: string; x: number; y: number; w: number; h: number; keep?: boolean };
export type LabelSide = "right" | "left";

const SIDES: LabelSide[] = ["right", "left"];
const hits = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const span = (x0: number, x1: number, y: number, h: number, pad: number): Rect => ({ x0: x0 - pad, y0: y - h / 2 - pad, x1: x1 + pad, y1: y + h / 2 + pad });

/**
 * Which group names open, and to which side, so labels stay readable instead of piling up. Every label in view
 * keeps at least its mark, which never moves. Kept labels always open; then, in the given priority order, a name
 * opens to the right, or else the left, only where its box plus `gap` stays `inset` px inside the view and clears
 * the `blocked` controls, every name already open and every other label's mark.
 */
export function placeLabels(items: LabelBox[], view: { w: number; h: number }, mark: number, blocked: Rect[] = [], inset = 0, gap = 4): Map<string, LabelSide> {
  const open = new Map<string, LabelSide>();
  const seen = items.filter((i) => Number.isFinite(i.x) && Number.isFinite(i.y) && i.x >= 0 && i.y >= 0 && i.x <= view.w && i.y <= view.h);
  const marks = seen.map((i) => ({ id: i.id, box: span(i.x - mark / 2, i.x + mark / 2, i.y, mark, 0) }));
  const taken: Rect[] = [];
  const boxFor = (i: LabelBox, side: LabelSide) => side === "right"
    ? span(i.x - mark / 2, i.x - mark / 2 + i.w, i.y, i.h, gap / 2)
    : span(i.x + mark / 2 - i.w, i.x + mark / 2, i.y, i.h, gap / 2);
  const fits = (i: LabelBox, b: Rect) => b.x0 >= inset && b.y0 >= inset && b.x1 <= view.w - inset && b.y1 <= view.h - inset
    && !blocked.some((r) => hits(b, r)) && !taken.some((r) => hits(b, r)) && !marks.some((m) => m.id !== i.id && hits(b, m.box));
  for (const i of items) {
    if (!i.keep) continue;
    const side = SIDES.find((s) => fits(i, boxFor(i, s))) ?? "right";
    open.set(i.id, side);
    if (seen.includes(i)) taken.push(boxFor(i, side));
  }
  for (const i of seen) {
    if (open.has(i.id)) continue;
    const side = SIDES.find((s) => fits(i, boxFor(i, s)));
    if (!side) continue;
    taken.push(boxFor(i, side));
    open.set(i.id, side);
  }
  return open;
}
