import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";

// Leaving for Stripe is stood in for; the rest of app/lib/client is the real thing, the stash for the way back included.
vi.mock("../../app/lib/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/lib/client")>()),
  goPlus: vi.fn(),
  searchAreas: async () => [{ label: "Camden, London", lat: 51.54, lng: -0.14 }],
}));
// The map stands in for itself: Leaflet has no place in jsdom, and nothing here is about it.
vi.mock("../../app/components/hotspot-map", () => ({ default: () => <div data-testid="map" /> }));

import { ListingDetail } from "../../app/components/discovery";
import GroupForm from "../../app/components/group-form";
import { CoverSheet } from "../../app/components/group-sheets";
import PeopleView from "../../app/components/people-view";
import { PlusCare, PlusGate, PlusProvider, SpotGate, SpotsOff, spotLock } from "../../app/components/plus";
import { ToastProvider } from "../../app/components/ui";
import { KeepCover, giveUpPlan } from "../../app/components/usual-week";
import { addDays, monday } from "../../app/lib/calculations";
import { goPlus, takePlusThen } from "../../app/lib/client";
import { publicGroup } from "../../app/lib/domain";
import type { Bootstrap, GroupListing, GroupState, PlusView } from "../../app/lib/types";
import { NEXT, ada, baseGroup, bo, cook, cy, join, run, saving } from "./fixtures";

// Paid spots need the chow host of the group's owner, on the four screens a paid spot is taken from
// (app/components/plus.tsx): asking to join with one, taking or resuming your own in People, adding one to a week's
// cover, and keeping your plates with one as you give up a night. Where the server says a group's paid spots are off
// (GroupState.paidSpotsOff: its owner isn't on chow host), the button that would take one gives way, only where that
// button could have been pressed: for the owner, to one line and "Get chow host"; for everyone else, to one line saying
// it is the owner's to get, and nothing to buy, whatever they are on themselves. Without that word, where chow host isn't
// offered, and in a practice group, every screen is as it always was. The server refuses all the same
// (tests/spots-plus-route.test.mjs): this only says so first.

/** Said to the group's owner, with the way to chow host. */
const LINE = "Paid spots need chow host.";
/** Said to everyone else: nothing of theirs to get. */
const OWNERS = "Paid spots are off here until the group’s owner is on chow host.";
const PLAN = "Plan with AI needs chow+.";
const NONE: PlusView = { active: false }, PLUS: PlusView = { active: true, tier: "plus" }, ON: PlusView = { active: true, tier: "plusplus" };
/** Noon UTC on 3 March: the same day wherever this runs. */
const MARCH_3 = Date.UTC(2031, 2, 3, 12);
const STASH = "chow.plus.then";
/** A screen as the app shows it: under the account's own chow+ or chow host as the last load gave it (`undefined`: not offered here). */
const show = (plus: PlusView | undefined, ui: ReactElement) => render(<ToastProvider value={() => {}}><PlusProvider value={plus}>{ui}</PlusProvider></ToastProvider>);
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const radio = (name: RegExp) => screen.getByRole("radio", { name }) as HTMLInputElement;
const gate = () => screen.queryByText(LINE);
const waiting = () => screen.queryByText(OWNERS);
/** A way to Checkout, for either of the two: none is ever shown to anyone but who it is for. */
const getPlus = () => screen.queryByRole("button", { name: /^Get chow(\+| host)$/ }) as HTMLButtonElement | null;
/** What is kept for the way back from Checkout, as it sits in this tab. */
const stashed = () => JSON.parse(sessionStorage.getItem(STASH) ?? "null") as { action: string; fields: Record<string, unknown>; at: number } | null;
const practice = <T extends { id: string }>(g: T): T => ({ ...g, id: "sample:practice-supper" });
/** The group as the server sends it while its owner isn't on chow host. */
const off = <T extends object>(g: T): T & { paidSpotsOff: true } => ({ ...g, paidSpotsOff: true });
const terms = { diners: 1, cents: 2500, currency: "GBP" };
/** A press and everything it sets off, settled. */
const settled = (press: () => void) => act(async () => { press(); await Promise.resolve(); });

beforeEach(() => {
  vi.mocked(goPlus).mockReset();
  vi.mocked(goPlus).mockResolvedValue();
  sessionStorage.clear();
  // The recipe book, which the People tab loads for itself.
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ recipes: [] })));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("the gate itself", () => {
  test("one line and one button; one press keeps the choice for the way back and leaves for chow host's Checkout, once", async () => {
    let arrive: () => void = () => {};
    vi.mocked(goPlus).mockReturnValue(new Promise((r) => { arrive = r; }));
    const before = Date.now();
    const { container } = show(NONE, <PlusGate tier="plusplus" then={{ action: "week.cover", fields: { groupId: "g1", week: "2031-03-03", spots: 1, owed: 0 } }} />);
    expect(screen.getByText(LINE).className).toBe("plus-note");
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Get chow host", "btn primary mini"]]);
    // One block: the line keeps close to its button. No lock, no sheet, nothing to confirm: the one mark is chow host's own, leading its line.
    expect(screen.getByText(LINE).parentElement).toBe(container.querySelector(".plus-gate"));
    expect(container.querySelector(".plus-gate")!.contains(button("Get chow host"))).toBe(true);
    expect(container.querySelectorAll("dialog, [role=dialog], .banner")).toHaveLength(0);
    expect(Array.from(container.querySelectorAll("svg")).map((s) => [s.parentElement!.className, s.parentElement!.parentElement])).toEqual([["plus-mark", screen.getByText(LINE)]]);
    // chow host's own mark: the crown of the group's owner, whose it is to get.
    expect(container.querySelector(".plus-mark")!.getAttribute("data-tier")).toBe("plusplus");
    fireEvent.click(button("Get chow host"));
    expect(goPlus).toHaveBeenCalledTimes(1);
    expect(goPlus).toHaveBeenCalledWith("checkout", "plusplus");
    const kept = stashed()!;
    expect([kept.action, kept.fields]).toEqual(["week.cover", { groupId: "g1", week: "2031-03-03", spots: 1, owed: 0 }]);
    expect(kept.at).toBeGreaterThanOrEqual(before);
    const busy = await screen.findByRole("button", { name: "Off to Stripe…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    expect(goPlus).toHaveBeenCalledTimes(1);
    await act(async () => arrive());
  });

  test("for chow+ it says what that is for, and leaves for chow+'s Checkout", () => {
    const { container } = show({ active: false, planning: true }, <PlusGate tier="plus" />);
    expect(screen.getByText(PLAN).className).toBe("plus-note");
    expect(screen.getByText(PLAN).parentElement).toBe(container.querySelector(".plus-gate"));
    expect(container.querySelector(".plus-mark")!.getAttribute("data-tier")).toBe("plus");
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Get chow+", "btn primary mini"]]);
    expect(gate()).toBeNull();
    fireEvent.click(button("Get chow+"));
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plus"]]);
  });

  test("as wide as the button it stands in for, with what sat beside that button still beside it", () => {
    show(NONE, <PlusGate tier="plusplus" wide><button type="button" className="btn ghost wide">Not now</button></PlusGate>);
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Get chow host", "btn primary wide"], ["Not now", "btn ghost wide"]]);
    expect(button("Get chow host").parentElement).toBe(button("Not now").parentElement);
  });

  test("what went wrong on the way is said beside it, and the choice is still kept for the next press", async () => {
    vi.mocked(goPlus).mockRejectedValueOnce(Object.assign(new Error("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b)."), { status: 502 }));
    show(NONE, <PlusGate tier="plusplus" then={{ action: "member.spot", fields: { groupId: "g1" } }} />);
    fireEvent.click(button("Get chow host"));
    expect((await screen.findByRole("alert")).textContent).toBe("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b).");
    expect(button("Get chow host").disabled).toBe(false);
    expect(stashed()?.action).toBe("member.spot");
  });

  test("a press with no choice behind it drops whatever was kept: the household sheet's buttons, and a gate that finishes nothing", () => {
    const keep = () => sessionStorage.setItem(STASH, JSON.stringify({ action: "week.cover", fields: { groupId: "g1" }, at: Date.now() }));
    keep();
    const care = render(<PlusCare plus={NONE} />);
    fireEvent.click(button("Get chow host"));
    expect(sessionStorage.getItem(STASH)).toBeNull();
    expect(goPlus).toHaveBeenCalledWith("checkout", "plusplus");
    care.unmount();
    keep();
    const manage = render(<PlusCare plus={ON} />);
    fireEvent.click(button("Manage"));
    expect(sessionStorage.getItem(STASH)).toBeNull();
    expect(goPlus).toHaveBeenLastCalledWith("portal");
    manage.unmount();
    keep();
    const spots = show(NONE, <PlusGate tier="plusplus" />);
    fireEvent.click(button("Get chow host"));
    expect(sessionStorage.getItem(STASH)).toBeNull();
    spots.unmount();
    // And nothing is ever kept for chow+: a recipe is planned again by hand.
    keep();
    show(NONE, <PlusGate tier="plus" />);
    fireEvent.click(button("Get chow+"));
    expect(sessionStorage.getItem(STASH)).toBeNull();
  });

  test("what is kept is read back once, and only a change that waits on an owner's chow host and is under half an hour old", () => {
    const put = (kept: unknown) => sessionStorage.setItem(STASH, typeof kept === "string" ? kept : JSON.stringify(kept));
    const now = Date.now();
    put({ action: "member.joining", fields: { groupId: "g1", joiningRole: "paid" }, at: now });
    expect(takePlusThen(now + 29 * 60_000)).toEqual({ action: "member.joining", fields: { groupId: "g1", joiningRole: "paid" } });
    expect(sessionStorage.getItem(STASH)).toBeNull();
    expect(takePlusThen()).toBeNull();
    // Pricing a group's spots as it is made or changed, letting a household in with one, and the owner's own three ways of taking one.
    for (const action of ["group.create", "group.update", "request.approve", "member.joining", "member.spot", "week.cover"]) {
      put({ action, fields: {}, at: now });
      expect(takePlusThen(now)?.action, action).toBe(action);
    }
    const never: unknown[] = [
      { action: "member.spot", fields: {}, at: now - 30 * 60_000 }, { action: "member.spot", fields: {}, at: now - 24 * 60 * 60_000 },
      // Asking to join is never the owner's doing, so it is never finished for anyone: nor is giving up a night, leaving or paying.
      { action: "group.request", fields: { groupId: "g1" }, at: now },
      { action: "meal.remove", fields: { mealId: "m1" }, at: now }, { action: "group.leave", fields: {}, at: now }, { action: "payment.sent", fields: {}, at: now },
      { action: "week.cover", at: now }, { action: "week.cover", fields: [1], at: now }, { action: "week.cover", fields: "spots", at: now },
      { action: "week.cover", fields: {} }, { action: "week.cover", fields: {}, at: "now" }, { fields: {}, at: now }, null, [], 7, "{not json", "",
    ];
    for (const kept of never) {
      put(kept);
      expect(takePlusThen(now), JSON.stringify(kept)).toBeNull();
      expect(sessionStorage.getItem(STASH), JSON.stringify(kept)).toBeNull();
    }
  });
});

describe("whose it is to get (spotLock), and what stands in for everyone else", () => {
  test("the server's word, read with who is looking: the owner's to get, everyone else's to wait for, and never a practice group's", () => {
    const g = baseGroup();
    expect(g.ownerId).toBe("ada");
    expect([spotLock(off(g), "ada"), spotLock(off(g), "bo"), spotLock(off(g), ""), spotLock(off(g))]).toEqual(["owner", "wait", "wait", "wait"]);
    // A listing names no owner: whoever reads one isn't in the group yet.
    expect([spotLock(off(publicGroup(g))), spotLock(off(publicGroup(g)), "ada")]).toEqual(["wait", "wait"]);
    // Without that word nothing waits, whoever asks; nor in a practice group, which never reached the server.
    expect([spotLock(g, "ada"), spotLock(g, "bo"), spotLock(publicGroup(g)), spotLock(practice(off(g)), "ada"), spotLock(practice(off(g)), "bo")]).toEqual(["", "", "", "", ""]);
  });

  test("everyone else gets one line and nothing to buy, with what sat beside the button still there", () => {
    const { container, unmount } = show(NONE, <SpotsOff />);
    expect(screen.getByText(OWNERS).className).toBe("plus-note");
    expect(screen.getByText(OWNERS).parentElement).toBe(container.querySelector(".plus-gate"));
    expect(Array.from(container.querySelectorAll("svg")).map((s) => [s.parentElement!.className, s.parentElement!.getAttribute("data-tier")])).toEqual([["plus-mark", "plusplus"]]);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.querySelector(".plus-gate")!.children).toHaveLength(1);
    unmount();
    const small = show(NONE, <SpotsOff><button type="button" className="btn soft mini">Cancel</button></SpotsOff>);
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.parentElement!.className])).toEqual([["Cancel", "wrap"]]);
    small.unmount();
    show(NONE, <SpotsOff wide><button type="button" className="btn ghost wide">Not now</button></SpotsOff>);
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.parentElement!.className])).toEqual([["Not now", "col"]]);
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("one stand-in picks between the two: the way to chow host for the owner, the line for anyone else", () => {
    const then = { action: "member.spot" as const, fields: { groupId: "g1" } };
    const owner = show(NONE, <SpotGate lock="owner" then={then}><button type="button">Cancel</button></SpotGate>);
    expect([!!gate(), !!waiting(), screen.getAllByRole("button").map((b) => b.textContent)]).toEqual([true, false, ["Get chow host", "Cancel"]]);
    fireEvent.click(button("Get chow host"));
    expect([vi.mocked(goPlus).mock.calls, stashed()?.action]).toEqual([[["checkout", "plusplus"]], "member.spot"]);
    owner.unmount();
    sessionStorage.clear();
    show(NONE, <SpotGate lock="wait" then={then}><button type="button">Cancel</button></SpotGate>);
    expect([!!gate(), !!waiting(), screen.getAllByRole("button").map((b) => b.textContent)]).toEqual([false, true, ["Cancel"]]);
    // Nothing of theirs to finish, so nothing is kept.
    expect(stashed()).toBeNull();
  });
});

describe("asking to join with a paid spot (the group's sheet)", () => {
  const listing = (patch: Partial<GroupListing> = {}): GroupListing => ({ ...publicGroup(baseGroup()), ...patch });
  const data = (g: GroupListing): Bootstrap => ({
    user: { id: "bo", name: "Bo", email: "bo@example.test", notify: "all", signIn: "password" }, auth: {}, profile: bo, listings: [g], groups: [], inviteGroup: null,
  });
  const sheet = (plus: PlusView | undefined, g: GroupListing, act = saving(), invite = "") => {
    show(plus, <ListingDetail listing={g} data={invite ? { ...data(g), inviteGroup: g } : data(g)} invite={invite} act={act} onOpenGroup={() => {}} onSignIn={() => {}} onProfile={() => {}} />);
    return act;
  };
  const paid = () => radio(/^Paid spot/);

  test("a change in the weekly price needs a fresh agreement", () => {
    const save = saving();
    const detail = (g: GroupListing) => (
      <ToastProvider value={() => {}}>
        <ListingDetail listing={g} data={data(g)} invite="" act={save} onOpenGroup={() => {}} onSignIn={() => {}} onProfile={() => {}} />
      </ToastProvider>
    );
    const g = listing();
    const { rerender } = render(detail(g));
    fireEvent.click(paid());
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the weekly spot/ }));
    expect(button("Request to join with a paid spot").disabled).toBe(false);
    rerender(detail({ ...g, weeklyPrice: 3000 }));
    expect((screen.getByRole("checkbox", { name: /I agree.*£30/ }) as HTMLInputElement).checked).toBe(false);
    expect(button("Request to join with a paid spot").disabled).toBe(true);
    fireEvent.submit(document.querySelector("form")!);
    expect(save).not.toHaveBeenCalled();
  });

  test("while the owner isn't on chow host the paid role can still be picked and its price read; the request button gives way to one line, and nothing to buy", () => {
    const g = off(listing());
    const act = sheet(NONE, g);
    expect(waiting()).toBeNull();
    fireEvent.click(paid());
    expect(paid().checked).toBe(true);
    expect(within(screen.getByText("your ongoing paid spot").parentElement!).getByText("Up to £25 a week.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Request to join/ })).toBeNull();
    expect(waiting()!.className).toBe("plus-note");
    expect(waiting()!.closest(".plus-gate")).toBeTruthy();
    // It is the owner's to get: a household asking to join is never shown a way to pay, nor the owner's own line.
    expect([gate(), getPlus()]).toEqual([null, null]);
    // Asking as a cook waits on nothing: the button is back.
    fireEvent.click(radio(/^Cook/));
    expect(waiting()).toBeNull();
    expect(button("Request to join as a cook").disabled).toBe(false);
    // And the form can't be sent from the keyboard past the line.
    fireEvent.click(paid());
    fireEvent.submit(document.querySelector("form")!);
    expect(act).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect([vi.mocked(goPlus).mock.calls, stashed()]).toEqual([[], null]);
  });

  test("whatever the household is on itself, chow+ or chow host of its own, it waits all the same: it is the owner's that counts", () => {
    for (const plus of [PLUS, ON, { ...NONE, planning: true as const }, undefined]) {
      const g = off(listing({ listed: false }));
      const act = sheet(plus, g, saving(), "invite-code-123");
      fireEvent.click(paid());
      fireEvent.change(screen.getByLabelText("say hello (optional)"), { target: { value: "  Hello from Bo  " } });
      expect(waiting()).toBeTruthy();
      expect([screen.queryByRole("button", { name: /^Request to join/ }), getPlus()]).toEqual([null, null]);
      fireEvent.submit(document.querySelector("form")!);
      expect(act).not.toHaveBeenCalled();
      cleanup();
    }
    expect([vi.mocked(goPlus).mock.calls, stashed()]).toEqual([[], null]);
  });

  test("where the owner is on chow host, where chow host isn't offered, in a practice group and where spots are free, the request goes as it always did, with no subscription of the household's own", async () => {
    const free = listing({ weeklyPrice: 0 });
    for (const [plus, g, label] of [[NONE, listing(), "paid"], [undefined, listing(), "paid"], [ON, listing(), "paid"], [NONE, practice(off(listing())), "paid"], [NONE, free, "free"]] as const) {
      const act = saving();
      const { unmount } = show(plus, <ListingDetail listing={g} data={data(g)} invite="" act={act} onOpenGroup={() => {}} onSignIn={() => {}} onProfile={() => {}} />);
      fireEvent.click(radio(label === "free" ? /^Free spot/ : /^Paid spot/));
      expect([gate(), waiting(), getPlus()], g.id).toEqual([null, null, null]);
      if (label === "paid") {
        expect(button("Request to join with a paid spot").disabled).toBe(true);
        fireEvent.submit(document.querySelector("form")!);
        expect(act).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the weekly spot/ }));
      }
      await settled(() => fireEvent.click(button(`Request to join with a ${label} spot`)));
      expect(act).toHaveBeenCalledWith("group.request", { groupId: g.id, message: "", joiningRole: "paid", spot: { ...terms, cents: g.weeklyPrice } });
      unmount();
    }
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("a paid request already waiting, with the owner's chow host since ended: the line sits under “Request pending.”, with withdrawing still beside it", async () => {
    const asked = off(listing({ relationship: "pending", requestRole: "paid", requestSpot: terms as GroupListing["requestSpot"] }));
    const act = sheet(NONE, asked);
    // In the banner that says it's pending: why the hosts can't let them in yet, and nothing for them to pay.
    expect(waiting()!.closest(".banner")).toBe(screen.getByText("Request pending.").closest(".banner"));
    expect([gate(), getPlus()]).toEqual([null, null]);
    expect(button("Withdraw request").disabled).toBe(false);
    expect(button("Withdraw request").closest(".plus-gate")).toBe(waiting()!.closest(".plus-gate"));
    await settled(() => fireEvent.click(button("Withdraw request")));
    expect(act).toHaveBeenCalledWith("request.withdraw", { groupId: asked.id });
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("a request waiting says nothing of it where paid spots are on, as a cook, or for a spot that was free", () => {
    const asked = { relationship: "pending" as const, requestRole: "paid" as const, requestSpot: terms as GroupListing["requestSpot"] };
    for (const [plus, g] of [
      [NONE, listing(asked)], [undefined, listing(asked)], [NONE, off(listing({ relationship: "pending", requestRole: "cook" }))],
      [NONE, off(listing({ ...asked, requestSpot: { ...terms, cents: 0 } as GroupListing["requestSpot"] }))], [NONE, practice(off(listing(asked)))],
    ] as const) {
      const { unmount } = show(plus, <ListingDetail listing={g} data={data(g)} invite="" act={saving()} onOpenGroup={() => {}} onSignIn={() => {}} onProfile={() => {}} />);
      expect(screen.getByText("Request pending.")).toBeTruthy();
      expect([gate(), waiting(), getPlus()]).toEqual([null, null, null]);
      unmount();
    }
  });
});

describe("how you take part (People)", () => {
  const people = (plus: PlusView | undefined, g: GroupState, act = saving(), userId = "bo") => {
    show(plus, <PeopleView group={g} userId={userId} act={act} onSettings={() => {}} onProfile={() => {}} onRecipes={() => {}} onNewRecipe={() => {}} onAddLocation={() => {}} onLeft={() => {}} />);
    return act;
  };
  const part = () => within(screen.getByRole("region", { name: "how you take part" }));
  const asCook = () => join(baseGroup(), "bo", bo, "cook");
  const onSpot = () => join(baseGroup(), "bo", bo, "paid");
  const paused = (g = onSpot()) => run(g, "bo", bo, "member.spot", { spot: null });
  /** As the server saves a spot started while it needed the owner's chow host. */
  const marked = (g: GroupState, who = "bo"): GroupState => ({ ...g, members: g.members.map((m) => (m.userId === who && m.spot ? { ...m, spot: { ...m.spot, plusplus: true as const } } : m)) });
  /** The mark of the chow Plus there was before, which a household held for itself: it means nothing now. */
  const markedBefore = (g: GroupState): GroupState => ({ ...g, members: g.members.map((m) => (m.userId === "bo" && m.spot ? { ...m, spot: { ...m.spot, plus: true as const } } : m)) });
  /** Ada, who owns the group, on a paid spot of her own in it, from next week. */
  const ownerOnSpot = () => run(asCook(), "ada", ada, "member.joining", { joiningRole: "paid", spot: terms, from: monday(NEXT) });

  test("while the owner isn't on chow host, a household taking a paid spot finds one line in the save button's place, with Cancel still beside it and nothing to buy", async () => {
    const g = off(asCook());
    const act = people(NONE, g);
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Switch to a paid spot" })));
    expect(part().getByText(OWNERS).className).toBe("plus-note");
    // The terms are still there to read first, and when it would start to choose; then the line where Save was.
    expect(part().getByText("Up to £25 a week.")).toBeTruthy();
    expect(part().getAllByRole("button").map((b) => b.textContent).slice(-1)).toEqual(["Cancel"]);
    expect(part().queryByRole("button", { name: "Take a paid spot" })).toBeNull();
    expect(part().getByRole("button", { name: "Cancel" }).closest(".plus-gate")).toBe(part().getByText(OWNERS).closest(".plus-gate"));
    // Nowhere on the screen is a member shown a way to pay, or the owner's own line.
    expect([gate(), getPlus(), screen.queryByRole("region", { name: "Paid spots are off" })]).toEqual([null, null, null]);
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Cancel" })));
    expect(part().queryByText(OWNERS)).toBeNull();
    expect([vi.mocked(goPlus).mock.calls, stashed(), act.mock.calls]).toEqual([[], null, []]);
  });

  test("a household that hasn't chosen yet, resuming a paused spot and carrying on at a new price all wait the same way, and nothing is kept", async () => {
    people(NONE, off(join(baseGroup(), "bo", bo, null)));
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Take a paid spot" })));
    expect(part().getAllByRole("button").map((b) => b.textContent).slice(-1)).toEqual(["Cancel"]);
    expect([!!part().queryByText(OWNERS), part().queryByRole("button", { name: "Take a paid spot" })]).toEqual([true, null]);
    cleanup();

    people(PLUS, off(paused()));
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Resume my paid spot" })));
    expect([!!part().queryByText(OWNERS), part().queryByRole("button", { name: "Resume my paid spot" })]).toEqual([true, null]);
    cleanup();

    // Even on chow host of their own, for the groups they own: this one is somebody else's.
    people(ON, off(run(onSpot(), "ada", ada, "group.update", { weeklyPrice: 3000 })));
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Carry on at the new price" })));
    expect(part().getAllByRole("button").map((b) => b.textContent).slice(-1)).toEqual(["Cancel"]);
    expect([!!part().queryByText(OWNERS), part().queryByRole("button", { name: "Carry on at the new price" })]).toEqual([true, null]);
    expect([gate(), getPlus(), vi.mocked(goPlus).mock.calls, stashed()]).toEqual([null, null, [], null]);
  });

  test("the owner taking a paid spot in their own group is led to chow host in the save button's place, and the choice is kept as it would be sent", async () => {
    const g = off(asCook());
    const act = people(NONE, g, saving(), "ada");
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Take a paid spot" })));
    expect(part().getByText(LINE).className).toBe("plus-note");
    expect(part().queryByText(OWNERS)).toBeNull();
    expect(part().getByText("Up to £25 a week.")).toBeTruthy();
    expect(part().getAllByRole("button").map((b) => b.textContent).slice(-2)).toEqual(["Get chow host", "Cancel"]);
    expect(part().queryByRole("button", { name: "Take a paid spot" })).toBeNull();
    expect(part().getByRole("button", { name: "Get chow host" }).className).toBe("btn primary mini");
    expect(part().getByRole("button", { name: "Get chow host" }).parentElement).toBe(part().getByRole("button", { name: "Cancel" }).parentElement);
    fireEvent.click(part().getByRole("button", { name: "Get chow host" }));
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plusplus"]]);
    const kept = stashed()!;
    expect([kept.action, kept.fields]).toEqual(["member.joining", { groupId: g.id, joiningRole: "paid", spot: terms, from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
    expect(act).not.toHaveBeenCalled();
    cleanup();

    // Resuming their own paused spot, the same: kept as the resume it is.
    const stopped = off(run(ownerOnSpot(), "ada", ada, "member.spot", { spot: null }));
    people({ ...NONE, planning: true }, stopped, saving(), "ada");
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Resume my paid spot" })));
    expect(part().queryByRole("button", { name: "Resume my paid spot" })).toBeNull();
    fireEvent.click(part().getByRole("button", { name: "Get chow host" }));
    expect([stashed()!.action, stashed()!.fields.spot, "joiningRole" in stashed()!.fields]).toEqual(["member.spot", terms, false]);
    expect(goPlus).toHaveBeenLastCalledWith("checkout", "plusplus");
  });

  test("pausing and switching to cooking never wait", async () => {
    const act = people(NONE, off(onSpot()));
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Pause my paid spot" })));
    expect([gate(), waiting()]).toEqual([null, null]);
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Pause my paid spot" })));
    expect(act).toHaveBeenCalledWith("member.spot", expect.objectContaining({ spot: null }));
    cleanup();
    const again = people(NONE, off(onSpot()));
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Switch to cooking" })));
    expect([gate(), waiting()]).toEqual([null, null]);
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Switch to cooking" })));
    expect(again).toHaveBeenCalledWith("member.joining", expect.objectContaining({ joiningRole: "cook" }));
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("where the owner is on chow host, where chow host isn't offered, in a practice group and where spots are free, the spot is taken as it always was, by a household on nothing", async () => {
    const free = join(baseGroup({ weeklyPrice: 0 }), "bo", bo, "cook");
    for (const [plus, g, word] of [[NONE, asCook(), "paid"], [undefined, asCook(), "paid"], [ON, asCook(), "paid"], [NONE, practice(off(asCook())), "paid"], [NONE, free, "free"]] as const) {
      const act = people(plus, g);
      await settled(() => fireEvent.click(part().getByRole("button", { name: `Switch to a ${word} spot` })));
      expect([gate(), waiting(), getPlus()], g.id).toEqual([null, null, null]);
      await settled(() => fireEvent.click(part().getByRole("button", { name: `Take a ${word} spot` })));
      expect(act).toHaveBeenCalledWith("member.joining", expect.objectContaining({ groupId: g.id, joiningRole: "paid" }));
      cleanup();
    }
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("the line stays away while the choice couldn't be saved anyway: what stops it is said as ever", async () => {
    // A group that has closed refuses every change, by the rules' own word.
    const closed: GroupState = off({ ...asCook(), closed: { at: 1, by: "ada" } });
    people(NONE, closed);
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Switch to a paid spot" })));
    expect(part().getByRole("alert").textContent).toBe("This group has closed.");
    expect([part().queryByText(OWNERS), part().queryByText(LINE)]).toEqual([null, null]);
    expect((part().getByRole("button", { name: "Take a paid spot" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("a paused spot that was started under the owner's chow host says why it can't be resumed, under its title; one that wasn't says nothing", async () => {
    people(NONE, off(marked(paused())));
    expect(part().getByText("Paid spot, paused")).toBeTruthy();
    expect(part().getByText(OWNERS).className).toBe("plus-note");
    // Once the way to resume it is open, its place says it, and it isn't said twice.
    await settled(() => fireEvent.click(part().getByRole("button", { name: "Resume my paid spot" })));
    expect(part().getAllByText(OWNERS).map((e) => [e.className, !!e.closest(".plus-gate")])).toEqual([["plus-note", true]]);
    cleanup();
    // The owner's own, paused the same way, is said in the words that are theirs to act on.
    people(NONE, off(marked(run(ownerOnSpot(), "ada", ada, "member.spot", { spot: null }), "ada")), saving(), "ada");
    expect(part().getByText("Paid spot, paused")).toBeTruthy();
    expect([part().getByText(LINE).className, part().queryByText(OWNERS)]).toEqual(["plus-note", null]);
    cleanup();
    // Not marked; paid spots on again; not offered; a practice group; and the mark of the chow Plus there was before.
    for (const [plus, g] of [[NONE, off(paused())], [NONE, marked(paused())], [undefined, marked(paused())], [NONE, practice(off(marked(paused())))], [NONE, off(markedBefore(paused()))]] as const) {
      people(plus, g);
      expect(part().getByText("Paid spot, paused")).toBeTruthy();
      expect([gate(), waiting()]).toEqual([null, null]);
      cleanup();
    }
  });

  test("the owner, whose chow host is set to end, is told on their own spot when it will pause; nobody else is told anything of it", () => {
    const ending: PlusView = { active: true, tier: "plusplus", ends: MARCH_3, ending: true };
    people(ending, marked(ownerOnSpot(), "ada"), saving(), "ada");
    expect(part().getByText("Pauses when your chow host ends on 3 March.").className).toBe("plus-note");
    cleanup();
    for (const [plus, g, who] of [
      // A household's spot in someone else's group, whatever that household is on itself.
      [ending, marked(onSpot()), "bo"],
      // The owner's own: not marked; carrying on; ending with no day known; on chow+ only; paused; and where neither is offered.
      [ending, ownerOnSpot(), "ada"], [{ active: true, tier: "plusplus", ends: MARCH_3 } as PlusView, marked(ownerOnSpot(), "ada"), "ada"],
      [{ active: true, tier: "plusplus", ending: true } as PlusView, marked(ownerOnSpot(), "ada"), "ada"],
      [{ active: true, tier: "plus", ends: MARCH_3, ending: true } as PlusView, marked(ownerOnSpot(), "ada"), "ada"],
      [ending, marked(run(ownerOnSpot(), "ada", ada, "member.spot", { spot: null }), "ada"), "ada"], [undefined, marked(ownerOnSpot(), "ada"), "ada"],
    ] as const) {
      people(plus, g, saving(), who);
      expect(part().queryByText(/chow\+|chow host/), who).toBeNull();
      cleanup();
    }
  });
});

describe("the owner's own screen (People)", () => {
  const people = (plus: PlusView | undefined, g: GroupState, userId: string, act = saving()) => {
    show(plus, <PeopleView group={g} userId={userId} act={act} onSettings={() => {}} onProfile={() => {}} onRecipes={() => {}} onNewRecipe={() => {}} onAddLocation={() => {}} onLeft={() => {}} />);
    return act;
  };
  const card = () => screen.queryByRole("region", { name: "Paid spots are off" });
  const SAID = "Paid spots are off in this group until you’re on chow host. Until then nobody can take, resume or add one.";
  /** Bo has asked to join with a paid spot (or as a cook), and the couple cook and host beside Ada. */
  const asked = (role: "paid" | "cook" = "paid") => {
    let g = join(baseGroup(), "cy", cy, "cook");
    g = run(g, "ada", ada, "member.role", { userId: "cy", role: "host" });
    return run(g, "bo", bo, "group.request", { inviteCode: g.inviteCode, joiningRole: role, ...(role === "paid" ? { spot: terms } : {}) });
  };
  const request = () => within(screen.getByRole("article", { name: "Request from Bo" }));

  test("the owner is told what is off for everyone, with the one way to switch it on; nobody else is, nor the owner where nothing is off", () => {
    const g = off(join(baseGroup(), "bo", bo, "cook"));
    people(NONE, g, "ada");
    expect(within(card()!).getByText(SAID).className).toBe("plus-note");
    expect(within(card()!).getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Get chow host", "btn primary mini"]]);
    // A bare button: it finishes nothing, so it keeps nothing.
    sessionStorage.setItem(STASH, JSON.stringify({ action: "week.cover", fields: {}, at: Date.now() }));
    fireEvent.click(within(card()!).getByRole("button", { name: "Get chow host" }));
    expect([vi.mocked(goPlus).mock.calls, sessionStorage.getItem(STASH)]).toEqual([[["checkout", "plusplus"]], null]);
    cleanup();
    for (const [plus, group, who] of [[NONE, g, "bo"], [ON, g, "bo"], [NONE, join(baseGroup(), "bo", bo, "cook"), "ada"], [ON, join(baseGroup(), "bo", bo, "cook"), "ada"], [NONE, practice(g), "ada"]] as const) {
      people(plus, group, who);
      expect([card(), screen.queryByText(SAID), getPlus()], who).toEqual([null, null, null]);
      cleanup();
    }
  });

  test("letting a household in with a paid spot waits on it too: the owner's Approve gives way to chow host, and the approval is kept for the way back", () => {
    const g = off(asked());
    const act = people(NONE, g, "ada");
    expect(request().getByText(LINE).className).toBe("plus-note");
    expect(request().queryByRole("button", { name: "Approve" })).toBeNull();
    expect(request().getAllByRole("button").map((b) => b.textContent)).toEqual(["Get chow host", "Decline"]);
    fireEvent.click(request().getByRole("button", { name: "Get chow host" }));
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plusplus"]]);
    const at = g.requests.find((r) => r.userId === "bo")!.at;
    expect([stashed()!.action, stashed()!.fields]).toEqual(["request.approve", { groupId: g.id, userId: "bo", seen: { at, joiningRole: "paid" } }]);
    expect(act).not.toHaveBeenCalled();
  });

  test("a host who isn't the owner is told it is the owner's, with Approve there but off, and nothing to buy; declining is theirs as ever", async () => {
    const g = off(asked());
    const act = people(NONE, g, "cy");
    expect(request().getByText(OWNERS).className).toBe("plus-note");
    expect((request().getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    expect([request().queryByText(LINE), getPlus(), card()]).toEqual([null, null, null]);
    fireEvent.click(request().getByRole("button", { name: "Approve" }));
    expect(act).not.toHaveBeenCalled();
    expect((request().getByRole("button", { name: "Decline" }) as HTMLButtonElement).disabled).toBe(false);
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("a cook's request, and any request where paid spots are on, is approved as it always was", async () => {
    for (const [g, who] of [[off(asked("cook")), "ada"], [off(asked("cook")), "cy"], [asked(), "ada"], [asked(), "cy"]] as const) {
      const act = people(NONE, g, who);
      expect([request().queryByText(LINE), request().queryByText(OWNERS), request().queryByRole("button", { name: "Get chow host" })]).toEqual([null, null, null]);
      await settled(() => fireEvent.click(request().getByRole("button", { name: "Approve" })));
      expect(act).toHaveBeenCalledWith("request.approve", expect.objectContaining({ groupId: g.id, userId: "bo" }));
      cleanup();
    }
  });
});

describe("a week's cover (Can't cook?)", () => {
  const week = monday(NEXT);
  /** Bo chose no role; Ada cooks a night that week, so there is a cook to owe. */
  const group = (patch: Record<string, unknown> = {}) => cook(join(baseGroup(patch), "bo", bo, null), "ada", ada, addDays(week, 2));
  /** The other way round, for the owner's own week: Bo cooks a night of it, and Ada, who chose no role, has none. */
  const owners = () => cook(join(baseGroup(), "bo", bo, "cook"), "bo", bo, addDays(week, 2));
  const cover = (plus: PlusView | undefined, g: GroupState, act = saving(), userId = "bo") => {
    show(plus, <CoverSheet group={g} userId={userId} week={week} act={act} onClose={() => {}} />);
    return act;
  };
  const spot = () => radio(/^Take a shared paid spot/);

  test("while the owner isn't on chow host, a way that adds a paid spot leads to one line where “Save cover” was, with “Not now” still beneath and nothing to buy", () => {
    const g = off(group());
    const act = cover(NONE, g);
    expect(waiting()).toBeNull();
    expect(button("Pick an option").disabled).toBe(true);
    fireEvent.click(spot());
    expect(screen.queryByRole("button", { name: "Save cover" })).toBeNull();
    expect(waiting()!.className).toBe("plus-note");
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Not now", "btn ghost wide"]]);
    expect(button("Not now").closest(".plus-gate")).toBe(waiting()!.closest(".plus-gate"));
    expect([gate(), vi.mocked(goPlus).mock.calls, stashed(), act.mock.calls]).toEqual([null, [], null, []]);
  });

  test("the owner's own week leads to chow host there, kept as the cover it would have saved", () => {
    const g = off(owners());
    const act = cover(NONE, g, saving(), "ada");
    expect(gate()).toBeNull();
    fireEvent.click(spot());
    expect(screen.queryByRole("button", { name: "Save cover" })).toBeNull();
    expect([!!gate(), waiting()]).toEqual([true, null]);
    expect(screen.getAllByRole("button").map((b) => [b.textContent, b.className])).toEqual([["Get chow host", "btn primary wide"], ["Not now", "btn ghost wide"]]);
    fireEvent.click(getPlus()!);
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plusplus"]]);
    expect([stashed()!.action, stashed()!.fields]).toEqual(["week.cover", { groupId: g.id, week, spots: 1, owed: 0 }]);
    expect(act).not.toHaveBeenCalled();
  });

  test("owing a night, and dropping a spot already saved, never wait", async () => {
    const act = cover(NONE, off(group()));
    fireEvent.click(radio(/^Owe a cook a night/));
    fireEvent.change(screen.getByLabelText("who you’ll owe"), { target: { value: "ada" } });
    expect([gate(), waiting()]).toEqual([null, null]);
    await settled(() => fireEvent.click(button("Save cover")));
    expect(act).toHaveBeenCalledWith("week.cover", expect.objectContaining({ week, spots: 0, owed: 1, owedTo: "ada" }));
    cleanup();
    const saved = off(run(group(), "bo", bo, "week.cover", { week, spots: 1, owed: 0 }));
    const dropping = cover(NONE, saved);
    expect(button("That’s what you have").disabled).toBe(true);
    fireEvent.click(radio(/^No cover/));
    expect([gate(), waiting()]).toEqual([null, null]);
    await settled(() => fireEvent.click(button("Save cover")));
    expect(dropping).toHaveBeenCalledWith("week.cover", expect.objectContaining({ week, spots: 0, owed: 0 }));
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("where the owner is on chow host, where chow host isn't offered, in a practice group and where spots are free, the spot saves as it always did", async () => {
    for (const [plus, g, name] of [[NONE, group(), /^Take a shared paid spot/], [undefined, group(), /^Take a shared paid spot/], [NONE, practice(off(group())), /^Take a shared paid spot/], [NONE, group({ weeklyPrice: 0 }), /^Take a free spot/]] as const) {
      const act = cover(plus, g);
      fireEvent.click(radio(name));
      expect([gate(), waiting(), getPlus()], g.id).toEqual([null, null, null]);
      await settled(() => fireEvent.click(button("Save cover")));
      expect(act).toHaveBeenCalledWith("week.cover", expect.objectContaining({ groupId: g.id, week, spots: 1, owed: 0 }));
      cleanup();
    }
  });

  test("the line stays away while the cover couldn't be saved anyway", () => {
    cover(NONE, off({ ...group(), closed: { at: 1, by: "ada" } }));
    fireEvent.click(spot());
    expect(screen.getByRole("alert").textContent).toBe("This group has closed.");
    expect([gate(), waiting(), getPlus()]).toEqual([null, null, null]);
    expect(button("Save cover").disabled).toBe(true);
  });
});

describe("keeping your plates as you give up a night", () => {
  const week = monday(NEXT), wed = addDays(week, 2), thu = addDays(week, 3);
  /** Bo cooks Thursday and booked Ada's Wednesday on the strength of it: giving Thursday up leaves that plate uncovered. */
  function night(patch: Record<string, unknown> = {}): GroupState {
    let g = cook(cook(join(baseGroup(patch), "bo", bo, null), "ada", ada, wed), "bo", bo, thu);
    g = run(g, "bo", bo, "rsvp.set", { mealId: g.dinners.find((d) => d.date === wed)!.id, mode: "pickup", dinerIds: ["bo"] });
    return g;
  }
  /** The other way round, for the owner: Ada cooks Thursday and booked Bo's Wednesday on the strength of it. */
  function ownersNight(): GroupState {
    let g = cook(cook(join(baseGroup(), "bo", bo, "cook"), "bo", bo, wed), "ada", ada, thu);
    g = run(g, "ada", ada, "rsvp.set", { mealId: g.dinners.find((d) => d.date === wed)!.id, mode: "pickup", dinerIds: ["ada"] });
    return g;
  }
  const keep = (plus: PlusView | undefined, g: GroupState, onChange = vi.fn(), who = "bo") => {
    const me = g.members.find((m) => m.userId === who)!, meal = g.dinners.find((d) => d.date === thu)!;
    show(plus, <KeepCover group={g} me={me} plan={giveUpPlan(g, me, meal, "meal.remove", { mealId: meal.id })} value="" onChange={onChange} />);
    return onChange;
  };
  const OFF = "Off until the group’s owner is on chow host.";

  test("while the owner isn't on chow host, taking a spot is off and says whose it is to switch on, with nothing to buy; owing is as ever", () => {
    const onChange = keep(NONE, off(night()));
    const spot = radio(/^Take a paid spot/);
    expect(spot.disabled).toBe(true);
    expect(spot.closest("label")!.className).toBe("opt wide off");
    expect(within(spot.closest("label")!).getByText(OFF).className).toBe("tiny");
    expect(screen.queryByText(/a week per person/)).toBeNull();
    // The option has said why, led by the mark: stitched and open rather than ruled out, and no button beneath it.
    expect(spot.closest(".opt-gate")!.querySelectorAll(".plus-mark")).toHaveLength(1);
    expect([gate(), waiting(), getPlus(), spot.closest(".opt-gate")!.querySelector("button")]).toEqual([null, null, null, null]);
    const owe = radio(/^Owe a night to the cook/);
    expect(owe.closest(".opt-gate")).toBeNull();
    expect(owe.disabled).toBe(false);
    fireEvent.click(owe);
    expect(onChange).toHaveBeenCalledWith("owe:");
    expect(goPlus).not.toHaveBeenCalled();
  });

  test("the owner giving up their own night is told in two words, and the way to chow host sits under the choices", () => {
    const onChange = keep(NONE, off(ownersNight()), vi.fn(), "ada");
    const spot = radio(/^Take a paid spot/);
    expect(spot.disabled).toBe(true);
    expect(spot.closest("label")!.className).toBe("opt wide off");
    expect(within(spot.closest("label")!).getByText("Needs chow host.").className).toBe("tiny");
    expect(screen.queryByText(OFF)).toBeNull();
    // A bare button: the option above has already said why. The two are one stitched place, open rather than ruled out.
    expect(gate()).toBeNull();
    expect(getPlus()!.className).toBe("btn primary mini");
    expect(getPlus()!.textContent).toBe("Get chow host");
    expect(getPlus()!.compareDocumentPosition(spot) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(spot.closest(".opt-gate")).toBeTruthy();
    expect(getPlus()!.closest(".opt-gate")).toBe(spot.closest(".opt-gate"));
    const owe = radio(/^Owe a night to the cook/);
    expect(owe.closest(".opt-gate")).toBeNull();
    fireEvent.click(owe);
    expect(onChange).toHaveBeenCalledWith("owe:");
    // Giving up a night is never finished for anyone: the press keeps nothing.
    sessionStorage.setItem(STASH, JSON.stringify({ action: "week.cover", fields: {}, at: Date.now() }));
    fireEvent.click(getPlus()!);
    expect([vi.mocked(goPlus).mock.calls, sessionStorage.getItem(STASH)]).toEqual([[["checkout", "plusplus"]], null]);
  });

  test("where the owner is on chow host, where chow host isn't offered, in a practice group and where spots are free, the spot is theirs to choose", () => {
    for (const [plus, g, name] of [[NONE, night(), /^Take a paid spot/], [undefined, night(), /^Take a paid spot/], [NONE, practice(off(night())), /^Take a paid spot/], [NONE, night({ weeklyPrice: 0 }), /^Take a free spot/]] as const) {
      const onChange = keep(plus, g);
      const spot = radio(name);
      expect(spot.disabled, g.id).toBe(false);
      expect(spot.closest("label")!.className).toBe("opt wide");
      expect([screen.queryByText("Needs chow host."), screen.queryByText(OFF), getPlus()]).toEqual([null, null, null]);
      expect(document.querySelector(".opt-gate, .plus-mark")).toBeNull();
      fireEvent.click(spot);
      expect(onChange).toHaveBeenCalledWith("spot");
      cleanup();
    }
  });

  test("where taking a spot is already off for a reason of the rules' own, that reason is what's said, and nothing is added", () => {
    // The price changed since the screen's quote: the spot can't be taken on the terms it would send.
    for (const [g, who] of [[off(night()), "bo"], [off(ownersNight()), "ada"]] as const) {
      const me = g.members.find((m) => m.userId === who)!, meal = g.dinners.find((d) => d.date === thu)!;
      const plan = giveUpPlan(g, me, meal, "meal.remove", { mealId: meal.id });
      const stopped = { ...plan, spot: { ...plan.spot!, next: null, problem: "The spot’s price or dinner nights changed since you looked. Review them and choose again." } };
      show(NONE, <KeepCover group={g} me={me} plan={stopped} value="" onChange={() => {}} />);
      expect(radio(/^Take a paid spot/).disabled).toBe(true);
      expect(screen.getByText("The spot’s price or dinner nights changed since you looked. Review them and choose again.")).toBeTruthy();
      expect([screen.queryByText("Needs chow host."), screen.queryByText(OFF), getPlus()]).toEqual([null, null, null]);
      // Ruled out, not waiting on chow host: faded like any other, and not stitched.
      expect(radio(/^Take a paid spot/).closest("label")!.className).toBe("opt wide off");
      expect(document.querySelector(".opt-gate, .plus-mark")).toBeNull();
      cleanup();
    }
  });
});

describe("pricing a group's spots (the group form)", () => {
  const NOTE = "Paid spots need chow host. Members pay chow nothing. Free spots need nothing.";
  const price = () => screen.getByRole("spinbutton", { name: "paid spot, per person per week" }) as HTMLInputElement;
  const form = (plus: PlusView | undefined, group?: GroupState) => show(plus, <GroupForm group={group} owner partySize={1} save={vi.fn(async () => {})} onCancel={() => {}} />);

  async function newTable(plus?: PlusView) {
    form(plus);
    fireEvent.change(screen.getByLabelText("group name"), { target: { value: "Supper club" } });
    fireEvent.click(radio(/^Vegetarian$/));
    fireEvent.click(button("Next · Your kitchen"));
    fireEvent.change(screen.getByLabelText("full address (private)"), { target: { value: "42 Private Road" } });
    fireEvent.change(screen.getByLabelText("neighbourhood for the map"), { target: { value: "Camden" } });
    await settled(() => fireEvent.click(button("Search")));
    fireEvent.click(button("Camden, London"));
    fireEvent.click(button("Next · How it works"));
    expect(button("Create group").disabled).toBe(false);
    expect(screen.queryByText(NOTE)).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Offer spots" }));
    expect(price().value).toBe("0");
  }

  test("an owner who isn't on chow host is told in one line, under its crown, what it asks of whom, and the button says where it goes", async () => {
    await newTable(NONE);
    fireEvent.change(price(), { target: { value: "25" } });
    const note = screen.getByText(NOTE);
    expect([note.className, note.querySelector(".plus-mark")!.getAttribute("data-tier")]).toEqual(["plus-note", "plusplus"]);
    expect(button("Get chow host and create group").className).toBe("btn primary wide");
    expect(screen.queryByRole("button", { name: "Create group" })).toBeNull();
    // Free spots need nothing: with no price the form is as it always was.
    fireEvent.change(price(), { target: { value: "0" } });
    expect([screen.queryByText(NOTE), screen.queryByRole("button", { name: "Get chow host and create group" }), getPlus()]).toEqual([null, null, null]);
    expect(button("Create group").className).toBe("btn primary wide");
  });

  test("a price changed in a group of their own waits the same way, and says “save”", () => {
    form(PLUS, baseGroup());
    expect([screen.queryByText(NOTE), button("Save settings").className]).toEqual([null, "btn primary wide"]);
    fireEvent.change(price(), { target: { value: "31" } });
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(button("Get chow host and save")).toBeTruthy();
  });

  test("on chow host, or where it isn't offered, a price is set as ever", async () => {
    for (const plus of [ON, undefined]) {
      await newTable(plus);
      fireEvent.change(price(), { target: { value: "25" } });
      expect([screen.queryByText(NOTE), screen.queryByRole("button", { name: /chow host/ })]).toEqual([null, null]);
      expect(button("Create group")).toBeTruthy();
      cleanup();
    }
  });
});
