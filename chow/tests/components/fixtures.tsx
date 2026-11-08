import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { addDays } from "../../app/lib/calculations";
import { createGroup, changeGroup } from "../../app/lib/domain";
import type { GroupState, Profile } from "../../app/lib/types";
import { ToastProvider } from "../../app/components/ui";

// Groups for the sheets to render, built through the rules themselves, on dates ahead of today wherever this runs.

export const ada: Profile = { name: "Ada", color: "yolk", diners: [{ id: "ada", name: "Ada", diet: "" }] };
export const bo: Profile = { name: "Bo", color: "matcha", diners: [{ id: "bo", name: "Bo", diet: "No nuts" }] };
export const cy: Profile = { name: "Cy & Di", color: "soda", diners: [{ id: "cy", name: "Cy", diet: "" }, { id: "di", name: "Di", diet: "" }] };

export const TODAY = new Date().toISOString().slice(0, 10);
/** A week from today: a dinner night in every fixture group, and safely in the future in any time zone. */
export const NEXT = addDays(TODAY, 7);

export function baseGroup(patch: Record<string, unknown> = {}): GroupState {
  return createGroup("ada", ada, {
    name: "Supper", description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
    listed: true, accepting: true, maxDiners: 8, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
    venue: { name: "Ada’s", address: "42 Private Road", area: "Camden", lat: 51.54, lng: -0.14 }, ...patch,
  });
}
export const run = (g: GroupState, who: string, p: Profile, action: string, data: Record<string, unknown> = {}, applicant?: Profile) =>
  changeGroup(g, who, p, action, { groupId: g.id, ...data }, applicant);
/** `id` asks to join as `role` (a cook unless said) and Ada lets them in. */
export function join(g: GroupState, id: string, p: Profile, role: "cook" | "paid" | null = "cook"): GroupState {
  const asked = run(g, id, p, "group.request", { inviteCode: g.inviteCode, ...(role ? { joiningRole: role } : {}),
    ...(role === "paid" ? { spot: { diners: p.diners.length, cents: g.weeklyPrice, currency: g.currency } } : {}) });
  return run(asked, "ada", ada, "request.approve", { userId: id }, p);
}
export const cook = (g: GroupState, who: string, p: Profile, date: string, extra: Record<string, unknown> = {}) => run(g, who, p, "meal.save", {
  date, menu: "Dal", ingredients: "Lentils", allergens: "", note: "", venueId: g.venues[0]!.id, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, ...extra,
});

/** An `act` that saves and says so. */
export const saving = () => vi.fn(async () => ({ ok: true as const }));
/** An `act` that refuses with the server's words, as the routes throw them (a plain Error). */
export const refusing = (message: string) => vi.fn(async () => { throw new Error(message); });
/** Renders a sheet the way the app does: inside a toast provider. */
export const renderIn = (ui: ReactElement) => render(<ToastProvider value={() => {}}>{ui}</ToastProvider>);
