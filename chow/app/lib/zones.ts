import type { GroupState } from "./types";

// Where a group is, as a clock: the IANA time zone its days turn on. "Today", "past" and "tonight" are read in it on
// the server (today in domain.ts) and on the screens (todayIn in components/kit.tsx), and the calendar feed writes
// its times from it. Groups saved before zones existed have none, and are London's.

export const DEFAULT_ZONE = "Europe/London";
/** The zone a group's days turn on: its own, or London for groups saved before zones existed, and with no group at all. */
export const zoneOf = (g?: Pick<GroupState, "timeZone"> | null) => g?.timeZone || DEFAULT_ZONE;
/** Whether the runtime knows `name` as a time zone. */
export function isZone(name: unknown): name is string {
  if (typeof name !== "string" || !name || name.length > 64) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: name }); return true; } catch { return false; }
}
/** A short list to choose from; the device's own zone joins it when it isn't there (see zoneChoices). */
export const ZONES = [
  "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Brussels", "Europe/Amsterdam", "Europe/Berlin",
  "Europe/Madrid", "Europe/Rome", "Europe/Zurich", "Europe/Stockholm", "Europe/Warsaw", "Europe/Athens", "Europe/Istanbul",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "America/Vancouver",
  "America/Mexico_City", "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "Africa/Johannesburg", "Africa/Lagos", "Africa/Nairobi",
  "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Tokyo", "Asia/Seoul",
  "Australia/Perth", "Australia/Sydney", "Australia/Melbourne", "Pacific/Auckland",
];
/** The list, with any of `extra` the runtime knows added once: the device's zone, or a group's already saved. */
export const zoneChoices = (...extra: (string | undefined | null)[]) => [...new Set([...ZONES, ...extra.filter(isZone)])];
/** "New York (GMT-5)" for America/New_York, as `at`. */
export function zoneLabel(zone: string, at = Date.now()): string {
  const city = (zone.split("/").pop() ?? zone).replace(/_/g, " ");
  try {
    const off = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date(at)).find((p) => p.type === "timeZoneName")?.value ?? "";
    return off ? `${city} (${off})` : city;
  } catch { return city; }
}
/** The zone this device keeps, for a new group's default; London when it can't say. */
export function deviceZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_ZONE; } catch { return DEFAULT_ZONE; }
}
