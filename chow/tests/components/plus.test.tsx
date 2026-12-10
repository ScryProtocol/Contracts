import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// What leaves the page is stood in for: the two calls to /api/plus that the screens make, the app's own load, and
// the one change it sends by itself (what a group's owner was doing when they left for Checkout). The rest of
// app/lib/client is the real thing, and so are the calls themselves where they are what's being tested (through
// vi.importActual, against a fetch that answers as the route would).
vi.mock("../../app/lib/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/lib/client")>()),
  goPlus: vi.fn(),
  syncPlus: vi.fn(),
  loadChow: vi.fn(),
  mutate: vi.fn(),
}));
// The map stands in for itself: Leaflet has no place in jsdom, and nothing here is about it.
vi.mock("../../app/components/hotspot-map", () => ({ default: () => <div data-testid="map" /> }));

import ChowClient from "../../app/chow-client";
import AppSheets from "../../app/components/app-sheets";
import { PlusCare, plusEnds, plusLine, tierPitch } from "../../app/components/plus";
import { ToastProvider } from "../../app/components/ui";
import { goPlus, loadChow, mutate, syncPlus, takePlusReturn } from "../../app/lib/client";
import type { Bootstrap, PlusTier, PlusView } from "../../app/lib/types";
import { ada } from "./fixtures";

const real = await vi.importActual<typeof import("../../app/lib/client")>("../../app/lib/client");
/** Noon UTC on 3 March: the same day wherever this runs. */
const MARCH_3 = Date.UTC(2031, 2, 3, 12);
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const signedOut: Bootstrap = { user: null, auth: {}, profile: null, listings: [], groups: [], inviteGroup: null };
const signedIn = (plus?: PlusView): Bootstrap => ({
  ...signedOut, user: { id: "email:ada", name: "Ada", email: "ada@example.test", notify: "all", signIn: "password" }, profile: ada, ...(plus ? { plus } : {}),
});
/** On neither, where recipes can be planned (so there is a chow+ to offer) and where they can't. */
const NONE: PlusView = { active: false, planning: true }, BARE: PlusView = { active: false };
/** The section is named for the rows in it: both, or chow host alone where there is no chow+ to show. */
const CARE = "chow+ and chow host", HOST_ALONE = "chow host";
const PLAN = "For you: plan dinners with AI.", RUN = "For groups you own: run paid spots. Members pay chow nothing.", RUN_AND_PLAN = `${RUN} Includes chow+.`;

beforeEach(() => {
  vi.mocked(goPlus).mockReset();
  vi.mocked(syncPlus).mockReset();
  vi.mocked(loadChow).mockReset();
  vi.mocked(mutate).mockReset();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("the household sheet's lines and buttons for chow+ and chow host", () => {
  test("each way an account can stand: a line and a button for the one it is on, and for what it could move to", () => {
    /** For each: the rows shown, top to bottom, as [which, whether the account is on it, its line, its button]. */
    const said: [PlusView, [PlusTier, boolean, string, string][]][] = [
      // On neither: both on offer, chow+ only where there are recipes to plan.
      [NONE, [["plus", false, PLAN, "Get chow+"], ["plusplus", false, RUN_AND_PLAN, "Get chow host"]]],
      [BARE, [["plusplus", false, RUN, "Get chow host"]]],
      // On chow+: where it stands, and the way up to chow host.
      [{ active: true, tier: "plus", ends: MARCH_3, planning: true }, [["plus", true, "You’re on chow+. Thank you.", "Manage"], ["plusplus", false, RUN_AND_PLAN, "Get chow host"]]],
      [{ active: true, tier: "plus", ends: MARCH_3, ending: true, planning: true }, [["plus", true, "chow+ until 3 March.", "Manage"], ["plusplus", false, RUN_AND_PLAN, "Get chow host"]]],
      [{ active: true, tier: "plus", ends: MARCH_3, due: true, planning: true }, [["plus", true, "Your last payment didn’t go through.", "Manage"], ["plusplus", false, RUN_AND_PLAN, "Get chow host"]]],
      // Still on it where planning has been switched off since: theirs to manage all the same.
      [{ active: true, tier: "plus" }, [["plus", true, "You’re on chow+. Thank you.", "Manage"], ["plusplus", false, RUN, "Get chow host"]]],
      // On chow host there is nothing more to get: one line and one button.
      [{ active: true, tier: "plusplus", ends: MARCH_3, planning: true }, [["plusplus", true, "You’re on chow host. Thank you.", "Manage"]]],
      [{ active: true, tier: "plusplus", ends: MARCH_3, ending: true }, [["plusplus", true, "chow host until 3 March.", "Manage"]]],
      [{ active: true, tier: "plusplus", ends: MARCH_3, due: true }, [["plusplus", true, "Your last payment didn’t go through.", "Manage"]]],
      // Behind on a payment and set to end: the payment is the one to act on.
      [{ active: true, tier: "plusplus", ends: MARCH_3, ending: true, due: true }, [["plusplus", true, "Your last payment didn’t go through.", "Manage"]]],
      [{ active: true, tier: "plusplus" }, [["plusplus", true, "You’re on chow host. Thank you.", "Manage"]]],
      [{ active: true, tier: "plusplus", ending: true }, [["plusplus", true, "You’re on chow host. Thank you.", "Manage"]]],
    ];
    for (const [plus, rows] of said) {
      const { unmount } = render(<PlusCare plus={plus} />);
      const section = screen.getByRole("region", { name: rows.length === 2 ? CARE : HOST_ALONE });
      const about = JSON.stringify(plus);
      // A row each, led by its name under its own mark (a plus for chow+, the owner's crown for chow host): stitched
      // and empty until the account is on that one.
      expect(Array.from(section.children).map((row) => row.className), about).toEqual(rows.map(() => "plus-tier"));
      expect(Array.from(section.querySelectorAll(".kicker")).map((k) => k.textContent), about).toEqual(rows.map(([tier]) => (tier === "plus" ? "chow+" : "chow host")));
      expect(Array.from(section.querySelectorAll(".plus-mark")).map((m) => [m.className, m.getAttribute("data-tier"), m.parentElement!.className]), about)
        .toEqual(rows.map(([tier, on]) => [on ? "plus-mark" : "plus-mark off", tier, "kicker"]));
      // One line and one button a row, and no more: nothing to read through, nothing to confirm. The name comes first,
      // then its line, then its button.
      expect(Array.from(section.children).map((row) => Array.from(row.children).map((c) => c.className)), about).toEqual(rows.map(([, on]) => ["kicker", on && plus.due ? "tiny warn" : "tiny", "wrap"]));
      expect(Array.from(section.querySelectorAll("p")).map((line) => [line.textContent, line.className]), about)
        .toEqual(rows.map(([, on, line]) => [line, on && plus.due ? "tiny warn" : "tiny"]));
      expect(within(section).getAllByRole("button").map((b) => [b.textContent, b.className]), about)
        .toEqual(rows.map(([, , , label]) => [label, label === "Manage" ? "btn soft mini" : "btn primary mini"]));
      for (const [tier, on, line] of rows) expect(on ? plusLine(plus) : tierPitch(tier, plus), about).toBe(line);
      unmount();
    }
  });

  test("nothing is promised that they don't do: chow+ is a person's own planning and no word of spots, chow host is paid spots in the groups they own, with chow+ only where there is any", () => {
    expect([tierPitch("plus", NONE), tierPitch("plus", BARE)]).toEqual([PLAN, PLAN]);
    expect(tierPitch("plus", NONE)).not.toMatch(/spot|group/i);
    expect([tierPitch("plusplus", NONE), tierPitch("plusplus", BARE), tierPitch("plusplus", { active: true, tier: "plus", planning: true })]).toEqual([RUN_AND_PLAN, RUN, RUN_AND_PLAN]);
    expect(tierPitch("plusplus", BARE)).not.toMatch(/plan|recipe|AI|chow\+/);
    // Who each is for leads its line, and chow host says what it never asks of the members.
    expect([tierPitch("plus", NONE), tierPitch("plusplus", NONE), tierPitch("plusplus", BARE)].map((line) => line.split(":")[0])).toEqual(["For you", "For groups you own", "For groups you own"]);
    for (const plus of [NONE, BARE]) expect(tierPitch("plusplus", plus)).toContain("Members pay chow nothing.");
    expect(tierPitch("plus", NONE)).not.toMatch(/member/i);
    // No price is said here (Stripe's page says it before anything is paid), and nothing of limits.
    const lines = [tierPitch("plus", NONE), tierPitch("plusplus", NONE), tierPitch("plusplus", BARE),
      ...([{ active: true, tier: "plus" }, { active: true, tier: "plusplus", ends: MARCH_3, ending: true }, { active: true, tier: "plusplus", due: true }] as PlusView[]).map(plusLine)];
    for (const line of lines) expect(line).not.toMatch(/limit|unlock|unlimited|as many|[$£€]|\d\.\d\d|month/i);
  });

  test("the day chow host is set to stop is only ever an owner's: said for an ending chow host, and for nothing else", () => {
    expect(plusEnds({ active: true, tier: "plusplus", ends: MARCH_3, ending: true })).toBe("3 March");
    for (const plus of [
      undefined, BARE, { active: true, tier: "plusplus", ends: MARCH_3 }, { active: true, tier: "plusplus", ending: true },
      { active: true, tier: "plus", ends: MARCH_3, ending: true }, { active: false, ends: MARCH_3, ending: true },
    ] as (PlusView | undefined)[]) expect(plusEnds(plus), JSON.stringify(plus)).toBe("");
  });

  test("one press is one call, straight to that one's Checkout: no second step, and the button waits while the browser leaves", async () => {
    let arrive: () => void = () => {};
    vi.mocked(goPlus).mockReturnValue(new Promise((r) => { arrive = r; }));
    render(<PlusCare plus={NONE} />);
    fireEvent.click(button("Get chow host"));
    expect(goPlus).toHaveBeenCalledTimes(1);
    expect(goPlus).toHaveBeenCalledWith("checkout", "plusplus");
    const busy = await screen.findByRole("button", { name: "Off to Stripe…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    fireEvent.click(busy);
    expect(goPlus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    // The address came back and the browser is on its way: still busy, so it can't be pressed twice on the way out.
    await act(async () => arrive());
    expect(button("Off to Stripe…").disabled).toBe(true);
    expect(goPlus).toHaveBeenCalledTimes(1);
  });

  test("each button asks for its own: chow+ from its row, and chow host from an account on chow+ as from one on neither", () => {
    vi.mocked(goPlus).mockResolvedValue();
    const none = render(<PlusCare plus={NONE} />);
    fireEvent.click(button("Get chow+"));
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plus"]]);
    none.unmount();
    // On chow+ already: the same press, and the server moves the subscription they have rather than starting a second.
    render(<PlusCare plus={{ active: true, tier: "plus", planning: true }} />);
    fireEvent.click(button("Get chow host"));
    expect(vi.mocked(goPlus).mock.calls).toEqual([["checkout", "plus"], ["checkout", "plusplus"]]);
  });

  test("“Manage” goes to Stripe's portal, the same way, whichever they are on", async () => {
    vi.mocked(goPlus).mockResolvedValue();
    for (const tier of ["plus", "plusplus"] as const) {
      vi.mocked(goPlus).mockClear();
      const { unmount } = render(<PlusCare plus={{ active: true, tier, ends: MARCH_3 }} />);
      fireEvent.click(button("Manage"));
      // Only which page: the portal shows whatever the account has.
      expect(vi.mocked(goPlus).mock.calls).toEqual([["portal"]]);
      expect((await screen.findByRole("button", { name: "Off to Stripe…" }) as HTMLButtonElement).disabled).toBe(true);
      unmount();
    }
  });

  test("what went wrong is said beside the button, in the server's words, and it can be pressed again", async () => {
    vi.mocked(goPlus).mockRejectedValueOnce(Object.assign(new Error("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b)."), { status: 502 }));
    render(<PlusCare plus={BARE} />);
    fireEvent.click(button("Get chow host"));
    expect((await screen.findByRole("alert")).textContent).toBe("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b).");
    expect(screen.getByRole("alert").className).toBe("err");
    expect(button("Get chow host").disabled).toBe(false);
    expect(screen.getByText(RUN)).toBeTruthy();
    // Pressed again: the old words go, and this time it gets through.
    let arrive: () => void = () => {};
    vi.mocked(goPlus).mockReturnValueOnce(new Promise((r) => { arrive = r; }));
    fireEvent.click(button("Get chow host"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(goPlus).toHaveBeenCalledTimes(2);
    await act(async () => arrive());
  });

  test("a failure of the browser's own gets chow's words, for each of the two pages", async () => {
    vi.mocked(goPlus).mockRejectedValue(new TypeError("Failed to fetch"));
    const first = render(<PlusCare plus={NONE} />);
    fireEvent.click(button("Get chow+"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn’t open Stripe’s checkout. Please try again.");
    // Said under the row it belongs to, and the other row's button is none the worse.
    expect(button("Get chow host").disabled).toBe(false);
    first.unmount();
    render(<PlusCare plus={{ active: true, tier: "plusplus" }} />);
    fireEvent.click(button("Manage"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn’t open Stripe’s page. Please try again.");
    expect(button("Manage").disabled).toBe(false);
  });

  test("come back with the browser's own Back, the page is shown as it was left, and the button isn't stuck", async () => {
    vi.mocked(goPlus).mockResolvedValue();
    render(<PlusCare plus={BARE} />);
    fireEvent.click(button("Get chow host"));
    await screen.findByRole("button", { name: "Off to Stripe…" });
    act(() => { window.dispatchEvent(new Event("pageshow")); });
    expect(button("Get chow host").disabled).toBe(false);
  });
});

describe("in the household sheet", () => {
  const sheet = (data: Bootstrap) => render(
    <ToastProvider value={() => {}}>
      <AppSheets sheet={{ kind: "profile" }} data={data} invite="" act={vi.fn()} onSheet={vi.fn()} onSelectGroup={vi.fn()} onSignedIn={vi.fn()} />
    </ToastProvider>,
  );
  const sections = () => screen.getAllByRole("region").map((s) => s.getAttribute("aria-label"));

  test("the two sit between this device and the account, where the deployment offers them", () => {
    sheet(signedIn(NONE));
    expect(sections()).toEqual(["This device", CARE, "Your account"]);
    expect([button("Get chow+"), button("Get chow host")]).toHaveLength(2);
  });

  test("where they aren't offered there is no sign of either", () => {
    sheet(signedIn());
    expect(sections()).toEqual(["This device", "Your account"]);
    expect(screen.queryByText(/chow\+|chow host|plus/i)).toBeNull();
  });

  test("nor while a new account is still saying who's eating", () => {
    sheet({ ...signedIn(NONE), profile: null });
    expect(sections()).toEqual(["This device"]);
    expect(screen.queryByText(/chow\+|chow host/i)).toBeNull();
  });

  test("deleting the account says first that what they are on ends with it, by name, with no refund; and says nothing of it to an account on neither", () => {
    for (const [tier, name] of [["plus", "chow+"], ["plusplus", "chow host"]] as const) {
      const paying = sheet(signedIn({ active: true, tier, ends: MARCH_3 }));
      fireEvent.click(button("Delete account"));
      expect(screen.getByText(/go for good\./).textContent).toMatch(new RegExp(`go for good\\..* Your ${name.replaceAll("+", "\\+")} ends at once too, with no refund\\.$`));
      paying.unmount();
    }
    sheet(signedIn(NONE));
    fireEvent.click(button("Delete account"));
    expect(screen.getByText(/go for good\./).textContent).not.toMatch(/chow\+|chow host|refund/);
  });
});

describe("to Stripe's pages and back (app/lib/client)", () => {
  const answering = (status: number, body: unknown) => {
    const fetcher = vi.fn(async () => (typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status })));
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  };
  const sent = (fetcher: ReturnType<typeof answering>) => { const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]; return { url, method: init.method, headers: init.headers, body: JSON.parse(String(init.body)) }; };

  test("going asks chow for the page's address, saying only which page, and leaves for it", async () => {
    for (const action of ["checkout", "portal"] as const) {
      const fetcher = answering(200, { url: `https://stripe.test/${action}` });
      const leave = vi.fn();
      await real.goPlus(action, undefined, leave);
      expect(sent(fetcher)).toEqual({ url: "/api/plus", method: "POST", headers: { "Content-Type": "application/json" }, body: { action } });
      expect(leave.mock.calls).toEqual([[`https://stripe.test/${action}`]]);
    }
  });

  test("refused, or answered with no address: nothing is left for, and the words are the server's, with its status", async () => {
    const leave = vi.fn();
    answering(409, { error: "You’re already on chow host." });
    await expect(real.goPlus("checkout", "plusplus", leave)).rejects.toMatchObject({ name: "Error", message: "You’re already on chow host.", status: 409 });
    answering(502, "<html>Bad gateway</html>");
    await expect(real.goPlus("portal", undefined, leave)).rejects.toMatchObject({ message: "That didn’t work. Please try again.", status: 502 });
    answering(200, { ok: true });
    await expect(real.goPlus("checkout", undefined, leave)).rejects.toThrow("That didn’t work. Please try again.");
    expect(leave).not.toHaveBeenCalled();
  });

  test("syncing asks chow to ask Stripe, with nothing of its own to say, and hands back how the account stands", async () => {
    const fetcher = answering(200, { ok: true, plus: { active: true, ends: MARCH_3 } });
    expect(await real.syncPlus()).toEqual({ ok: true, plus: { active: true, ends: MARCH_3 } });
    expect(sent(fetcher).body).toEqual({ action: "sync" });
    answering(429, { error: "Give it a moment, then try again." });
    await expect(real.syncPlus()).rejects.toMatchObject({ message: "Give it a moment, then try again.", status: 429 });
  });

  test("the mark Stripe sends them back with is read once and taken out of the address, leaving the rest", () => {
    window.history.replaceState({ kept: 1 }, "", "/?invite=abc&plus=done&g=xyz#chat");
    expect(takePlusReturn()).toBe("done");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/?invite=abc&g=xyz#chat");
    expect(window.history.state).toEqual({ kept: 1 });
    expect(takePlusReturn()).toBeNull();
    window.history.replaceState(null, "", "/?plus=back");
    expect(takePlusReturn()).toBe("back");
    expect(window.location.href.endsWith("/")).toBe(true);
    expect(window.location.search).toBe("");
  });

  test("anything else in its place is not a way back, and is left alone", () => {
    for (const address of ["/", "/?plus=", "/?plus=paid", "/?plus=DONE", "/?plus=done%20", "/?g=abc", "/?plusdone=1"]) {
      window.history.replaceState(null, "", address);
      expect(takePlusReturn(), address).toBeNull();
      expect(window.location.pathname + window.location.search, address).toBe(address);
    }
  });
});

describe("back in chow from Stripe's pages", () => {
  const toast = () => document.querySelector(".toast")?.textContent ?? "";
  const open = async (address: string) => {
    window.history.replaceState(null, "", address);
    vi.mocked(loadChow).mockResolvedValue(signedOut);
    render(<ChowClient />);
    await screen.findByRole("heading", { name: "Cook one night. Eat all week." });
  };

  test("paid at Checkout: Stripe is asked once how the account stands, thanks are said once by the name of the one that is on, and the address is clean", async () => {
    for (const [tier, thanks] of [["plus", "You’re on chow+. Thank you!"], ["plusplus", "You’re on chow host. Thank you!"]] as const) {
      vi.mocked(syncPlus).mockReset();
      vi.mocked(loadChow).mockReset();
      vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus: { active: true, tier, ends: MARCH_3 } });
      await open("/?plus=done");
      await waitFor(() => expect(toast()).toBe(thanks));
      expect(syncPlus).toHaveBeenCalledTimes(1);
      expect(window.location.search).toBe("");
      // The load after the answer is what shows it on screen.
      await waitFor(() => expect(vi.mocked(loadChow).mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(screen.getByRole("status").textContent).toContain(thanks);
      cleanup();
    }
  });

  test("back from Checkout before the payment is through: asked, and nothing is said that isn't so", async () => {
    vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus: { active: false } });
    await open("/?plus=done");
    await waitFor(() => expect(vi.mocked(loadChow).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(syncPlus).toHaveBeenCalledTimes(1);
    expect(toast()).toBe("");
  });

  test("back from the portal, or from a checkout left unpaid: asked, and quietly", async () => {
    vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus: { active: true, ends: MARCH_3, ending: true } });
    await open("/?plus=back");
    await waitFor(() => expect(vi.mocked(loadChow).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(syncPlus).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("");
    expect(toast()).toBe("");
  });

  test("Stripe couldn't be asked just then: no thanks, no error in their face, and the app loads all the same", async () => {
    vi.mocked(syncPlus).mockRejectedValue(Object.assign(new Error("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b)."), { status: 502 }));
    await open("/?plus=done");
    await waitFor(() => expect(vi.mocked(loadChow).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(toast()).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.search).toBe("");
  });

  test("any other arrival asks Stripe nothing", async () => {
    await open("/");
    await act(async () => {});
    expect(syncPlus).not.toHaveBeenCalled();
    expect(loadChow).toHaveBeenCalledTimes(1);
    expect(toast()).toBe("");
  });
});

describe("paying finishes the tap: what a group's owner was doing when they left for Checkout is saved for them", () => {
  const STASH = "chow.plus.then";
  const toast = () => document.querySelector(".toast")?.textContent ?? "";
  const HOST: PlusView = { active: true, tier: "plusplus", ends: MARCH_3 };
  /** Ada, who owns Supper (or is about to make it), as the app loads her: `plus` is how her account stands. */
  const asAda = (plus: PlusView): Bootstrap => signedIn(plus);
  const cover = { action: "week.cover", fields: { groupId: "g1", week: "2031-03-03", spots: 1, owed: 0 } };
  const making = { action: "group.create", fields: { name: "Supper", weeklyPrice: 2500, currency: "GBP" } };
  const keep = (then: object, at = Date.now()) => sessionStorage.setItem(STASH, JSON.stringify({ ...then, at }));
  /** Back at `address`, signed in as Ada, on chow host unless `plus` says otherwise. */
  const arrive = async (address: string, plus: PlusView = HOST) => {
    window.history.replaceState(null, "", address);
    vi.mocked(loadChow).mockImplementation(async () => asAda(plus));
    render(<ChowClient />);
    await screen.findByText(/^(Up late|Morning|Afternoon|Evening), Ada$/);
  };
  const loadedTwice = () => waitFor(() => expect(vi.mocked(loadChow).mock.calls.length).toBeGreaterThanOrEqual(2));
  beforeEach(() => {
    vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus: HOST });
    vi.mocked(mutate).mockResolvedValue({ ok: true });
  });

  test("a spot being taken is sent once, and said in one line by chow host's name", async () => {
    keep(cover);
    await arrive("/?plus=done");
    await waitFor(() => expect(toast()).toBe("You’re on chow host. Saved."));
    expect(vi.mocked(mutate).mock.calls).toEqual([["week.cover", cover.fields]]);
    expect(syncPlus).toHaveBeenCalledTimes(1);
    expect([sessionStorage.getItem(STASH), window.location.search, screen.queryByRole("dialog")]).toEqual([null, "", null]);
    // Never a second time: not by a later load, and not by loading the page again.
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    cleanup();
    await arrive("/");
    await act(async () => {});
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  test("a group being made with a price is made, and says so", async () => {
    keep(making);
    await arrive("/?plus=done");
    await waitFor(() => expect(toast()).toBe("You’re on chow host. Group started!"));
    expect(vi.mocked(mutate).mock.calls).toEqual([["group.create", making.fields]]);
    expect(sessionStorage.getItem(STASH)).toBeNull();
  });

  test("refused meanwhile (the price changed, say): the server's words are said, and nothing opens", async () => {
    vi.mocked(mutate).mockRejectedValue(new Error("The paid spot’s price or your household changed since you looked. Look again before choosing it."));
    keep(cover);
    await arrive("/?plus=done");
    await waitFor(() => expect(toast()).toBe("The paid spot’s price or your household changed since you looked. Look again before choosing it."));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // A failure of the browser's own gets chow's words instead.
    cleanup();
    vi.mocked(mutate).mockRejectedValue(new TypeError("Failed to fetch"));
    keep(cover);
    await arrive("/?plus=done");
    await waitFor(() => expect(toast()).toBe("You’re on chow host. That last change didn’t save, so please make it again."));
  });

  test("back from a checkout left unpaid, or from the portal: the choice is dropped, and nothing is sent, said or opened", async () => {
    keep(cover);
    await arrive("/?plus=back");
    await loadedTwice();
    expect(mutate).not.toHaveBeenCalled();
    expect([sessionStorage.getItem(STASH), toast(), screen.queryByRole("dialog")]).toEqual([null, "", null]);
    // Nor on a later return that did pay: what was dropped stays dropped.
    cleanup();
    await arrive("/?plus=done");
    await waitFor(() => expect(toast()).toBe("You’re on chow host. Thank you!"));
    expect(mutate).not.toHaveBeenCalled();
  });

  test("paid, but chow host isn't on yet, or Stripe couldn't be asked: nothing is sent on a guess, and the choice is theirs to make again", async () => {
    vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus: { active: false } });
    keep(cover);
    await arrive("/?plus=done", { active: false });
    await loadedTwice();
    expect(mutate).not.toHaveBeenCalled();
    expect([sessionStorage.getItem(STASH), toast()]).toEqual([null, ""]);
    cleanup();
    vi.mocked(syncPlus).mockRejectedValue(Object.assign(new Error("Chow couldn’t reach Stripe just now. Please try again (ref 3f9a1c2b)."), { status: 502 }));
    keep(cover);
    await arrive("/?plus=done", { active: false });
    await loadedTwice();
    expect(mutate).not.toHaveBeenCalled();
    expect([sessionStorage.getItem(STASH), toast()]).toEqual([null, ""]);
  });

  test("it is chow host that finishes it: back on chow+ alone, they are thanked by its name and nothing is sent", async () => {
    const plus: PlusView = { active: true, tier: "plus", ends: MARCH_3, planning: true };
    vi.mocked(syncPlus).mockResolvedValue({ ok: true, plus });
    keep(cover);
    await arrive("/?plus=done", plus);
    await waitFor(() => expect(toast()).toBe("You’re on chow+. Thank you!"));
    expect(mutate).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STASH)).toBeNull();
  });

  test("only an owner's change that waits on chow host, kept within the half hour, is ever sent: anything else is just thanked", async () => {
    const stale = () => keep(cover, Date.now() - 31 * 60_000);
    // Asking to join is never the owner's doing, so it is never finished for anyone: nor is leaving, or giving up a night.
    const asking = () => keep({ action: "group.request", fields: { groupId: "g1", message: "Hello", joiningRole: "paid", spot: { diners: 1, cents: 2500, currency: "GBP" } } });
    const other = () => keep({ action: "group.leave", fields: { groupId: "g1" } });
    const giveUp = () => keep({ action: "meal.remove", fields: { groupId: "g1", mealId: "m1", replace: { week: "2031-03-03", spots: 1, owed: 0 } } });
    const broken = () => sessionStorage.setItem(STASH, "{not json");
    for (const kept of [stale, asking, other, giveUp, broken]) {
      kept();
      await arrive("/?plus=done");
      await waitFor(() => expect(toast()).toBe("You’re on chow host. Thank you!"));
      expect(mutate).not.toHaveBeenCalled();
      expect([sessionStorage.getItem(STASH), screen.queryByRole("dialog")]).toEqual([null, null]);
      cleanup();
    }
  });
});
