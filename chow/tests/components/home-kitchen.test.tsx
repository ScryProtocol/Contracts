import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

// The map stands in for itself: Leaflet has no place in jsdom, and nothing here is about it.
vi.mock("../../app/components/hotspot-map", () => ({ default: () => <div data-testid="map" /> }));

import CaliforniaHomeKitchens from "../../app/california-home-kitchens/page";
import { ListingDetail } from "../../app/components/discovery";
import GroupForm from "../../app/components/group-form";
import { HomeKitchenFacts } from "../../app/components/home-kitchen-facts";
import { Landing } from "../../app/components/landing";
import PeopleView from "../../app/components/people-view";
import { PlusProvider } from "../../app/components/plus";
import { ReportForm } from "../../app/components/report";
import { ToastProvider } from "../../app/components/ui";
import { publicGroup } from "../../app/lib/domain";
import { CATERING_PROBLEM, CDPH, HK_DISCLOSURE, HK_NEEDS_AGENCY, HK_NEEDS_CONSENT, LA_COUNTY } from "../../app/lib/home-kitchen";
import type { Bootstrap, GroupListing, GroupState, PlusView } from "../../app/lib/types";
import { ada, baseGroup, bo, join, renderIn, run, saving } from "./fixtures";

// California's home kitchens on the screens (app/lib/home-kitchen.ts): three more rows on the info card of a paid
// group cooking there, in People, in Find's sheet and (by the same component) on its public page; a permit to post
// in its settings; "Food safety or hygiene" in its report form; its spots never waiting on chow host; and one page
// for anyone signed out. Every other group's screens are exactly as they were, which each of these checks too.

const LA = { name: "Ada’s", address: "42 Private Road", area: "Echo Park", lat: 34.0522, lng: -118.2437 };
const PERMIT = { permit: "PR0012345", agency: LA_COUNTY.agency, consent: true };
/** A paid group cooking in Los Angeles, as its rules make it; `patch` as createGroup takes it. */
const caGroup = (patch: Record<string, unknown> = {}): GroupState => baseGroup({ name: "Echo Park suppers", area: "Echo Park", currency: "USD", weeklyPrice: 4000, venue: LA, ...patch });
const posted = () => run(caGroup(), "ada", ada, "group.update", { homeKitchen: PERMIT });
const NONE: PlusView = { active: false };
const people = (g: GroupState, userId = "ada") => (
  <PeopleView group={g} userId={userId} act={saving()} onSettings={() => {}} onProfile={() => {}} onRecipes={() => {}} onNewRecipe={() => {}} onAddLocation={() => {}} onLeft={() => {}} />
);
const data = (g: GroupListing): Bootstrap => ({
  user: { id: "bo", name: "Bo", email: "bo@example.test", notify: "all", signIn: "password" }, auth: {}, profile: bo, listings: [g], groups: [], inviteGroup: null,
});
const sheet = (g: GroupListing, plus?: PlusView, doing = saving()) => {
  render(<ToastProvider value={() => {}}><PlusProvider value={plus}><ListingDetail listing={g} data={data(g)} invite="" act={doing} onOpenGroup={() => {}} onSignIn={() => {}} onProfile={() => {}} /></PlusProvider></ToastProvider>);
  return doing;
};
const facts = (ui: ReactElement) => render(<ul>{ui}</ul>).container.querySelector("ul")!;
const link = (name: string | RegExp) => screen.getByRole("link", { name }) as HTMLAnchorElement;
const chips = () => within(within(screen.getByRole("group", { name: /^Report / })).getByRole("group", { name: "What’s wrong" })).getAllByRole("button").map((b) => b.textContent);
const FOUR = ["Spam or a scam", "Harassment or hate", "Unsafe or illegal", "Something else"];
const FIVE = ["Spam or a scam", "Harassment or hate", "Unsafe or illegal", "Food safety or hygiene", "Something else"];
const settle = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  // The recipe book, which the People tab loads for itself; and a report, taken.
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url) === "/api/reports" ? Response.json({ ok: true }) : Response.json({ recipes: [] }))));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("the rows on a group's info card", () => {
  test("nothing at all for a group that isn't a paid one cooking in California", () => {
    for (const g of [baseGroup(), caGroup({ weeklyPrice: 0 }), publicGroup(baseGroup()), publicGroup(caGroup({ weeklyPrice: 0 }))]) {
      const { container, unmount } = render(<ul><HomeKitchenFacts group={g} /><HomeKitchenFacts group={g} rules host /></ul>);
      expect(container.querySelector("ul")!.innerHTML).toBe("");
      unmount();
    }
  });

  test("the statement with the permit and its agency, the limits, chow's fees and insurance in the law's words, and where to complain", () => {
    const list = facts(<HomeKitchenFacts group={publicGroup(posted())} />);
    const rows = [...list.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toEqual([
      "Made in a Home Kitchen. Permit #PR0012345, issued by Los Angeles County Department of Public Health. 2026 permit limits: 30 meals/day · 90/week · $110,442/year. California’s rules (CDPH)",
      `Fees & insurance. ${HK_DISCLOSURE}`,
      "Food safety. Tell chow with “Report this group”, choosing “Food safety or hygiene”, or tell the California Department of Public Health. Home kitchens on chow",
    ]);
    expect(HK_DISCLOSURE).toBe("Diners pay cooks directly. Betterrr, Inc. (chow) does not carry liability insurance covering food prepared, sold or eaten through chow. No third-party delivery (§114367.5).");
    expect([link("California’s rules (CDPH)").href, link("California Department of Public Health").href, link("Home kitchens on chow").getAttribute("href")])
      .toEqual([CDPH.homeKitchens, CDPH.complaint, "/california-home-kitchens"]);
    for (const a of list.querySelectorAll("a")) expect([a.target, a.rel]).toEqual(["_blank", "noreferrer"]);
  });

  test("a business name and a public address sit beside the permit; with none posted it says so, and tells a host where it goes", () => {
    const full = run(caGroup(), "ada", ada, "group.update", { homeKitchen: { ...PERMIT, business: "Ada’s table", address: "Echo Park, Los Angeles" } });
    expect(facts(<HomeKitchenFacts group={full} rules />).querySelector("li")!.textContent)
      .toContain("Made in a Home Kitchen. Ada’s table · Permit #PR0012345, issued by Los Angeles County Department of Public Health · Echo Park, Los Angeles. 2026 permit limits");
    expect(JSON.stringify(publicGroup(full))).not.toContain("42 Private Road");
    expect(facts(<HomeKitchenFacts group={publicGroup(caGroup())} />).querySelector("li")!.textContent).toContain("Made in a Home Kitchen. The hosts haven’t posted a permit number yet. 2026 permit limits");
    expect(facts(<HomeKitchenFacts group={caGroup()} rules host />).querySelector("li")!.textContent).toContain("No permit number posted yet: add it in group settings.");
  });
});

describe("where the rows show", () => {
  test("People: at the end of “how this group works” for a California group, and a report can be about food safety", async () => {
    renderIn(people(join(posted(), "bo", bo)));
    await settle();
    const card = screen.getByText("how this group works").closest("section")!;
    const rows = [...card.querySelectorAll("ul.rules > li")].map((li) => li.textContent ?? "");
    expect(rows.slice(-3).map((r) => r.split(".")[0])).toEqual(["Made in a Home Kitchen", "Fees & insurance", "Food safety"]);
    expect(rows.at(-3)).toContain("Permit #PR0012345, issued by Los Angeles County Department of Public Health");
    // The group, and a household in it.
    fireEvent.click(screen.getByRole("button", { name: "Report this group" }));
    expect(chips()).toEqual(FIVE);
    expect((within(screen.getByRole("group", { name: "Report this group" })).getByRole("link", { name: "California Department of Public Health" }) as HTMLAnchorElement).href).toBe(CDPH.complaint);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Report Bo" }));
    expect(chips()).toEqual(FIVE);
  });

  test("People: any other group's card and report form are exactly as they were", async () => {
    renderIn(people(join(baseGroup(), "bo", bo)));
    await settle();
    const card = screen.getByText("how this group works").closest("section")!;
    expect(card.textContent).not.toMatch(/Home Kitchen|insurance|Food safety/);
    expect(card.querySelectorAll("ul.rules > li")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Report this group" }));
    expect(chips()).toEqual(FOUR);
    expect(screen.queryByRole("link", { name: /Department of Public Health/ })).toBeNull();
  });

  test("Find's sheet: the rows and a way to report for a California group; neither for any other", () => {
    sheet(publicGroup(posted()));
    expect(screen.getByText("Made in a Home Kitchen.")).toBeTruthy();
    expect(screen.getByText(HK_DISCLOSURE, { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Report this group" }));
    expect(chips()).toEqual(FIVE);
  });
  test("Find's sheet: a London group's is as it was", () => {
    sheet(publicGroup(baseGroup()));
    expect(screen.queryByText("Made in a Home Kitchen.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Report this group" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/insurance|Food safety/);
  });

  test("the landing page links to the page anyone can read", () => {
    render(<Landing data={{ user: null, auth: {}, profile: null, listings: [], groups: [], inviteGroup: null }} onFind={vi.fn()} onSignIn={vi.fn()} onCreate={vi.fn()} onOpenListing={vi.fn()} onInviteCode={vi.fn()} />);
    expect(link("California home kitchens").getAttribute("href")).toBe("/california-home-kitchens");
  });

  test("that page says all of it with nobody signed in: permits, fees, insurance, complaints, and the state's own pages", () => {
    render(<CaliforniaHomeKitchens />);
    const page = document.body.textContent ?? "";
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Home kitchens on chow");
    for (const said of [
      "Made in a Home Kitchen.", "permit number and the agency that issued it", "up to 30 meals a day, 90 a week and $110,442 in sales a year", "None is called “catering”",
      "chow’s fees: $0.", HK_DISCLOSURE, "press “Report this group” and choose “Food safety or hygiene”", "three unrelated food safety or hygiene complaints", "Betterrr, Inc.",
    ]) expect(page, said).toContain(said);
    expect([link("permit requirements").href, link("home kitchens").href, link("what sites like chow owe").href, link("CDPH’s consumer complaint page").href])
      .toEqual([CDPH.permits, CDPH.homeKitchens, CDPH.platforms, CDPH.complaint]);
    expect(link("Back to chow").getAttribute("href")).toBe("/");
  });
});

describe("the report form", () => {
  test("offers food safety only where it's told to, and sends it as the server takes it", async () => {
    const fetcher = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const G = "00000000-0000-4000-8000-0000000000aa", onSent = vi.fn();
    const plain = render(<ReportForm what={{ kind: "group", groupId: G }} about="this group" onSent={() => {}} onClose={() => {}} />);
    expect(chips()).toEqual(FOUR);
    expect(screen.queryByRole("link")).toBeNull();
    plain.unmount();
    render(<ReportForm what={{ kind: "group", groupId: G }} about="this group" foodSafety onSent={onSent} onClose={() => {}} />);
    expect(chips()).toEqual(FIVE);
    expect(link("California Department of Public Health").href).toBe(CDPH.complaint);
    fireEvent.click(screen.getByRole("button", { name: "Food safety or hygiene" }));
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ kind: "group", groupId: G, reason: "food_safety" });
  });
});

describe("paid spots in a California home kitchen", () => {
  // The server never says a California home kitchen's paid spots are off (see plusFree in app/lib/plus-spots.ts), so
  // nothing stands in for the button there; anywhere else it says so while the group's owner isn't on chow host.
  const OWNERS = "Paid spots are off here until the group’s owner is on chow host.";
  test("never wait on chow host: the request button stays where the gate would stand anywhere else", async () => {
    const g = publicGroup(caGroup());
    const doing = sheet(g, NONE);
    fireEvent.click(screen.getByRole("radio", { name: /^Paid spot/ }));
    expect(screen.queryByText(OWNERS)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Get chow/ })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the weekly spot/ }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Request to join with a paid spot" })); await Promise.resolve(); });
    expect(doing).toHaveBeenCalledWith("group.request", { groupId: g.id, message: "", joiningRole: "paid", spot: { diners: 1, cents: 4000, currency: "USD" } });
  });
  test("and the same account at a London group whose owner isn't on chow host still meets the gate, with nothing to buy", () => {
    sheet({ ...publicGroup(baseGroup()), paidSpotsOff: true }, NONE);
    fireEvent.click(screen.getByRole("radio", { name: /^Paid spot/ }));
    expect(screen.getByText(OWNERS)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Request to join/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Get chow/ })).toBeNull();
  });
});

describe("the permit in group settings", () => {
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  const consent = () => screen.getByRole("checkbox", { name: /^Share with health agencies/ }) as HTMLInputElement;
  const saved = () => vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => {});
  const press = () => fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

  test("asked only of a paid group cooking in California, and gone again when its spots are free", () => {
    for (const g of [baseGroup(), caGroup({ weeklyPrice: 0 })]) {
      const { unmount } = renderIn(<GroupForm group={g} partySize={1} save={saved()} onCancel={() => {}} />);
      expect(screen.queryByText("california home kitchen (optional)")).toBeNull();
      unmount();
    }
    renderIn(<GroupForm group={caGroup()} partySize={1} save={saved()} onCancel={() => {}} />);
    expect(screen.getByText("california home kitchen (optional)")).toBeTruthy();
    expect(screen.getByText(/2026 permit limits: 30 meals\/day · 90\/week · \$110,442\/year\./)).toBeTruthy();
    expect(link("What chow posts").getAttribute("href")).toBe("/california-home-kitchens");
    fireEvent.change(screen.getByRole("spinbutton", { name: "paid spot, per person per week" }), { target: { value: "0" } });
    expect(screen.queryByText("california home kitchen (optional)")).toBeNull();
  });

  test("LA County is one tap; a number needs its agency and the host's consent; then it's sent, and only it", async () => {
    const save = saved();
    renderIn(<GroupForm group={caGroup()} partySize={1} save={save} onCancel={() => {}} />);
    fireEvent.change(field("permit #"), { target: { value: " PR0012345 " } });
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(HK_NEEDS_AGENCY);
    const chip = screen.getByRole("button", { name: "LA County" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(chip);
    expect([field("issuing agency").value, chip.getAttribute("aria-pressed")]).toEqual(["Los Angeles County Department of Public Health", "true"]);
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(HK_NEEDS_CONSENT);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(consent());
    press();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toEqual({ homeKitchen: { permit: "PR0012345", agency: "Los Angeles County Department of Public Health", consent: true } });
  });

  test("one already posted is shown as saved, and an unrelated change sends nothing of it", async () => {
    const save = saved();
    renderIn(<GroupForm group={posted()} partySize={1} save={save} onCancel={() => {}} />);
    expect([field("permit #").value, field("issuing agency").value, consent().checked]).toEqual(["PR0012345", LA_COUNTY.agency, true]);
    fireEvent.change(screen.getByLabelText("a few words about it (optional)"), { target: { value: "Pozole on Sundays" } });
    press();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toEqual({ description: "Pozole on Sundays" });
  });

  test("“catering” is caught before anything is sent, in a California group's name, words or business name, and nowhere else", async () => {
    const save = saved();
    const first = renderIn(<GroupForm group={caGroup()} partySize={1} save={save} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("group name"), { target: { value: "Echo Park Catering" } });
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(CATERING_PROBLEM);
    fireEvent.change(screen.getByLabelText("group name"), { target: { value: "Echo Park suppers" } });
    fireEvent.change(field("business name (optional)"), { target: { value: "Ada Caterers" } });
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(CATERING_PROBLEM);
    expect(save).not.toHaveBeenCalled();
    first.unmount();
    renderIn(<GroupForm group={baseGroup()} partySize={1} save={save} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("group name"), { target: { value: "Camden Catering" } });
    press();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toEqual({ name: "Camden Catering" });
  });
});
