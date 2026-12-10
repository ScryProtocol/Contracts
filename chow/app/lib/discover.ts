import type { Eligibility, GroupListing } from "./types";
import { SAMPLE_GROUPS } from "./sample-groups.ts";

// Finding a group: the rules behind the Find screen and the landing page, apart from the screens themselves (see
// components/discovery.tsx and components/landing.tsx): which groups a filter shows, which are nearest, how an area
// reads, and the place the map was last taken to.

/** A place the map was taken to: a search result, or where the device said it was. */
export type Place = { label: string; lat: number; lng: number };

const SAMPLE_IDS = new Set(SAMPLE_GROUPS.map((g) => g.id));
/** Practice groups use a private device sandbox; their requests never reach the server. */
export const isSample = (id: string) => id.startsWith("sample:") || SAMPLE_IDS.has(id);

/** Who a group is for, as people look: "singles" and "couples" each include groups for everyone, which they could join. */
export type Kind = "all" | "singles" | "couples";
export const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "All" }, { value: "singles", label: "Singles" }, { value: "couples", label: "Couples" },
];
export const fitsKind = (eligibility: Eligibility, kind: Kind) => kind === "all" || eligibility === kind || eligibility === "mixed";

/** Kilometres between two points: near enough for sorting by distance and saying "about 3 km". */
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dy = (a.lat - b.lat) * 111.2;
  const dx = (a.lng - b.lng) * 111.2 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.sqrt(dx * dx + dy * dy);
}
/** How far `g`'s nearest patch is from `c`, or null with no place to measure from or no patch. */
export function distanceTo(g: Pick<GroupListing, "locations">, c: { lat: number; lng: number } | null): number | null {
  if (!c || !g.locations.length) return null;
  return Math.min(...g.locations.map((l) => km(l, c)));
}
/** The `n` nearest real groups to `c`; with no place to measure from, real groups by name. Practice groups never. */
export function nearest(listings: GroupListing[], c: { lat: number; lng: number } | null, n: number): GroupListing[] {
  return listings.filter((g) => !isSample(g.id))
    .map((g) => ({ g, d: distanceTo(g, c) }))
    .sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity) || a.g.name.localeCompare(b.g.name))
    .slice(0, n).map((x) => x.g);
}

/** How an area reads: "Peckham", from Nominatim's "Peckham, London Borough of Southwark, London, …". */
export function shortArea(label: string): string {
  const first = label.split(",")[0]?.trim() ?? "";
  return (first || label.trim()).slice(0, 60).trim();
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const PLACE_KEY = "chow.place";
/**
 * This device's storage, or undefined where there's none to use: on the server, and where the browser refuses it,
 * as some do with site data blocked or in a private window, by throwing as soon as `localStorage` is so much as read.
 */
export function deviceStorage(): Storage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}
/** The place the map was last taken to on this device, if any: the map opens there next time (London otherwise). */
export function readPlace(storage: Storage | undefined): Place | null {
  try {
    const raw = storage?.getItem(PLACE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Place>;
    if (typeof p.label !== "string" || typeof p.lat !== "number" || typeof p.lng !== "number") return null;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
    return { label: p.label.slice(0, 120), lat: p.lat, lng: p.lng };
  } catch { return null; }
}
/** Keeps `p` as the place the map opens at on this device; null forgets it. Only ever on the device, never sent. */
export function savePlace(storage: Storage | undefined, p: Place | null): void {
  try {
    if (!p) storage?.removeItem(PLACE_KEY);
    else storage?.setItem(PLACE_KEY, JSON.stringify({ label: p.label.slice(0, 120), lat: p.lat, lng: p.lng }));
  } catch { /* storage unavailable: the map just opens on London next time */ }
}
