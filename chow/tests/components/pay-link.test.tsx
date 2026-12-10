import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { addDays, monday } from "../../app/lib/calculations";
import type { GroupState } from "../../app/lib/types";
import type { Act } from "../../app/lib/use-chow";
import { MoneyView } from "../../app/components/social-views";
import ProfileForm from "../../app/components/profile-form";
import { ToastProvider } from "../../app/components/ui";
import { NEXT, TODAY, ada, baseGroup, bo, cook, join, refusing, renderIn, run, saving } from "./fixtures";

/**
 * Bo, on a paid spot, owes Ada for the one dinner of a week that's over: 12.50, a seventh of the group's 87.50 a week.
 * `payNote` is how Ada says to pay her.
 */
function owing(payNote: string, patch: Record<string, unknown> = {}): GroupState {
  const week = monday(NEXT);
  let g = cook(join(baseGroup({ weeklyPrice: 8750, ...patch }), "bo", bo, null), "ada", ada, NEXT);
  g = run(g, "bo", bo, "week.cover", { week, spots: 1, owed: 0 });
  // Three weeks back, the dinner and the spot that pays for it: over, so due, in any time zone.
  const back = (day: string) => addDays(day, -21);
  return {
    ...g,
    members: g.members.map((m) => (m.userId === "ada" ? { ...m, payNote } : m)),
    paidSpots: { [back(week)]: g.paidSpots[week]! },
    dinners: g.dinners.map((d) => ({ ...d, date: back(d.date) })),
  };
}
/** The two weeks Bo's paid spot owes Ada 12.50 each for, once they're over (see owingTwoWeeks), newest first as Money lists them. */
const WEEKS = [addDays(monday(NEXT), -28), addDays(monday(NEXT), -35)] as const;
/** `g` five weeks back: every week of it is over. */
const fiveWeeksBack = (g: GroupState): GroupState => ({
  ...g,
  paidSpots: Object.fromEntries(Object.entries(g.paidSpots).map(([w, spots]) => [addDays(w, -35), spots])),
  dinners: g.dinners.map((d) => ({ ...d, date: addDays(d.date, -35) })),
});
/** The same over two weeks: 25 in all. With `both`, Ada is on a paid spot for a third that Bo cooks: money each way between the two. */
function owingTwoWeeks(both = false): GroupState {
  const week = monday(NEXT), [second, third] = [addDays(week, 7), addDays(week, 14)];
  let g = cook(cook(join(baseGroup({ weeklyPrice: 8750 }), "bo", bo, null), "ada", ada, week), "ada", ada, second);
  g = run(run(g, "bo", bo, "week.cover", { week, spots: 1, owed: 0 }), "bo", bo, "week.cover", { week: second, spots: 1, owed: 0 });
  if (both) g = run(cook(g, "bo", bo, third), "ada", ada, "week.cover", { week: third, spots: 1, owed: 0 });
  return fiveWeeksBack(g);
}
const owingBothWays = () => owingTwoWeeks(true);
const moneyFor = (g: GroupState, userId = "bo", act: Act = saving()) => <MoneyView group={g} userId={userId} week={monday(TODAY)} onWeek={() => {}} act={act} />;
/** Money over a group that moves on as the rules say, the way the app saves a change and loads what came of it. `sent`: each change as it went. */
function LiveMoney({ start, userId, sent }: { start: GroupState; userId: string; sent: (action: string, fields: Record<string, unknown>) => void }) {
  const [g, setG] = useState(start);
  const act: Act = async (action, fields) => {
    sent(action, fields);
    setG(run(g, userId, userId === "bo" ? bo : ada, action, fields));
    return { ok: true };
  };
  return moneyFor(g, userId, act);
}
const payLinks = () => screen.queryAllByRole("link", { name: /^Pay / });
const copyTiles = () => screen.queryAllByRole("button", { name: /^Copy / });
/** The words at the head of a person's block in Settle up: a line under it can say the same where money runs both ways. */
const atHead = (words: string) => screen.getAllByText(words).find((e) => e.closest(".settle-sums"))!;
const block = (words: string) => atHead(words).closest("li")!;
/** What that head says: the words, then the amount. */
const head = (words: string) => atHead(words).parentElement!.textContent;

/** jsdom has no clipboard: one that takes the text, or one the page isn't allowed. */
function clipboard(allowed: boolean) {
  const writeText = vi.fn(async () => { if (!allowed) throw new Error("NotAllowedError"); });
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}
afterEach(() => { delete (navigator as { clipboard?: unknown }).clipboard; });

describe("paying what you owe, in Money", () => {
  test("a pay link in the cook's note is one button, with what you owe filled in", () => {
    renderIn(moneyFor(owing("paypal.me/adacook")));
    expect(head("You owe Ada")).toBe("You owe Ada£12.50");
    const link = screen.getByRole("link", { name: "Pay £12.50 with PayPal" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://paypal.me/adacook/12.50GBP");
    // A new tab that can't reach back into chow, and isn't told where it came from.
    expect(link.target).toBe("_blank");
    expect(link.rel.split(" ").sort()).toEqual(["noopener", "noreferrer"]);
    // The note was the link and nothing more, so it isn't said again; and there's nothing to copy.
    expect(screen.queryByText(/paypal\.me/)).toBeNull();
    expect(copyTiles()).toHaveLength(0);
  });

  test("whatever else the note says stays beside the button, and the group's name goes with the amount", () => {
    renderIn(moneyFor(owing("Prefer monzo.me/adacook, or cash at the door.", { name: "Camden Supper Club" })));
    expect(screen.getByRole("link", { name: "Pay £12.50 with Monzo" }).getAttribute("href")).toBe("https://monzo.me/adacook/12.50?d=Camden%20Supper%20Club");
    expect(screen.getByText("Prefer monzo.me/adacook, or cash at the door.")).toBeTruthy();
  });

  test("a group in dollars pays through Venmo with the amount and a note", () => {
    renderIn(moneyFor(owing("venmo.com/u/ada-cooks", { currency: "USD" })));
    expect(screen.getByRole("link", { name: "Pay US$12.50 with Venmo" }).getAttribute("href")).toBe("https://venmo.com/ada-cooks?txn=pay&amount=12.50&note=Supper");
  });

  test("where the page takes no amount, or not in the group's currency, the button opens it and claims none", () => {
    const { unmount } = renderIn(moneyFor(owing("wise.com/pay/me/adacook")));
    expect(screen.getByRole("link", { name: "Pay with Wise" }).getAttribute("href")).toBe("https://wise.com/pay/me/adacook");
    unmount();
    renderIn(moneyFor(owing("monzo.me/adacook", { currency: "EUR" })));
    expect(screen.getByRole("link", { name: "Pay with Monzo" }).getAttribute("href")).toBe("https://monzo.me/adacook");
    expect(screen.queryByRole("link", { name: /12\.50/ })).toBeNull();
  });

  test("bank details are no link: a tap copies them, and says so", async () => {
    const writeText = clipboard(true);
    const notify = vi.fn();
    render(<ToastProvider value={notify}>{moneyFor(owing("04-00-04 12345678"))}</ToastProvider>);
    expect(payLinks()).toHaveLength(0);
    const slip = screen.getByRole("button", { name: "Copy 04-00-04 12345678" });
    expect(slip.className).toBe("paycopy");
    fireEvent.click(slip);
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Copied Ada’s payment details."));
    expect(writeText).toHaveBeenCalledWith("04-00-04 12345678");
    // The slip ticks to say so too, still under the same name.
    await waitFor(() => expect(slip.className).toBe("paycopy done"));
    expect(screen.getByRole("button", { name: "Copy 04-00-04 12345678" })).toBe(slip);
  });

  test("where copying isn't allowed, it says that instead", async () => {
    clipboard(false);
    const notify = vi.fn();
    render(<ToastProvider value={notify}>{moneyFor(owing("PayPal to ada@example.com"))}</ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Copy PayPal to ada@example.com" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Couldn’t copy here."));
    expect(screen.getByRole("button", { name: "Copy PayPal to ada@example.com" }).className).toBe("paycopy");
  });

  test("a note with nothing to paste is just said, as before", () => {
    renderIn(moneyFor(owing("cash is fine")));
    expect(screen.getByText("Pay Ada: cash is fine")).toBeTruthy();
    expect(payLinks()).toHaveLength(0);
    expect(copyTiles()).toHaveLength(0);
  });

  test("several pay links are a button each, side by side, in the order the cook gave them", () => {
    renderIn(moneyFor(owing("paypal.me/adacook, $adacook")));
    const ada = block("You owe Ada");
    const links = within(ada).getAllByRole("link") as HTMLAnchorElement[];
    // Named in full for whoever can't see them side by side: the amount only where that page takes it in pounds.
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Pay £12.50 with PayPal", "https://paypal.me/adacook/12.50GBP"], ["Pay with Cash App", "https://cash.app/$adacook"],
    ]);
    expect(screen.getByRole("link", { name: "Pay £12.50 with PayPal" })).toBe(links[0]);
    expect(screen.getByRole("link", { name: "Pay with Cash App" })).toBe(links[1]);
    for (const a of links) {
      expect(a.className).toBe("btn primary");
      expect([a.target, a.rel.split(" ").sort()]).toEqual(["_blank", ["noopener", "noreferrer"]]);
      // To look at, each is its page's name: what they're for is said once, above them both.
      expect(a.querySelector(".sr")!.textContent).toMatch(/^Pay .*with$/);
      expect(a.parentElement!.className).toBe("payway-ways");
    }
    const lead = ada.querySelector(".payway-lead")!;
    expect([lead.textContent, lead.getAttribute("aria-hidden")]).toEqual(["Pay with", "true"]);
    // The note was its links and nothing more, so it isn't said again; and the buttons come before the line they pay for.
    expect(screen.queryByText(/adacook/)).toBeNull();
    expect(copyTiles()).toHaveLength(0);
    expect(links[1]!.compareDocumentPosition(ada.querySelector(".lrow")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("where every page takes the amount, it's said once above them and filled in on each", () => {
    renderIn(moneyFor(owing("paypal.me/adacook / $adacook", { currency: "USD", name: "Camden Supper Club" })));
    expect(payLinks().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Pay US$12.50 with PayPal", "https://paypal.me/adacook/12.50USD"], ["Pay US$12.50 with Cash App", "https://cash.app/$adacook/12.50"],
    ]);
    expect(document.querySelector(".payway-lead")!.textContent).toBe("Pay US$12.50 with");
  });

  test("three links keep to two columns, and whatever else the note says stays beneath them", () => {
    const note = "PayPal paypal.me/adacook or Monzo monzo.me/adacook; else revolut.me/adacook, ref SUPPER";
    renderIn(moneyFor(owing(note)));
    expect(payLinks().map((a) => a.getAttribute("href"))).toEqual(["https://paypal.me/adacook/12.50GBP", "https://monzo.me/adacook/12.50?d=Supper", "https://revolut.me/adacook"]);
    expect(payLinks().map((a) => a.textContent)).toEqual(["Pay £12.50 with PayPal", "Pay £12.50 with Monzo", "Pay with Revolut"]);
    expect(document.querySelector(".payway-lead")!.textContent).toBe("Pay with");
    expect(screen.getByText(note).className).toBe("tiny");
  });

  test("one link is still one button across the compartment, a Cash App name by itself included", () => {
    renderIn(moneyFor(owing("$adacook", { currency: "USD" })));
    const link = screen.getByRole("link", { name: "Pay US$12.50 with Cash App" });
    expect([link.className, link.getAttribute("href")]).toEqual(["btn primary wide", "https://cash.app/$adacook/12.50"]);
    expect(payLinks()).toHaveLength(1);
    expect(document.querySelector(".payway-lead, .payway-ways")).toBeNull();
    expect(screen.queryByText("$adacook")).toBeNull();
  });

  test("the same page twice is one button, and an amount in the note is never a Cash App name", () => {
    const { unmount } = renderIn(moneyFor(owing("cash.app/$adacook or $adacook", { currency: "USD" })));
    expect(payLinks().map((a) => a.textContent)).toEqual(["Pay US$12.50 with Cash App"]);
    unmount();
    renderIn(moneyFor(owing("$25 a week, paypal.me/adacook", { currency: "USD" })));
    expect(payLinks().map((a) => a.getAttribute("href"))).toEqual(["https://paypal.me/adacook/12.50USD"]);
    expect(screen.getByText("$25 a week, paypal.me/adacook")).toBeTruthy();
  });

  test("a link to anywhere else, or a script, is only ever text", () => {
    for (const note of ["https://evil.example/paypal.me/adacook", "javascript:alert(1) paypal.me/adacook", "https://paypal.me@evil.example/adacook", "paypal.me/../adacook",
      "javascript:alert(1) $adacook", "$adacook@evil.example", "evil.example/$adacook or $25"]) {
      const { container, unmount } = renderIn(moneyFor(owing(note)));
      expect(container.querySelectorAll("a")).toHaveLength(0);
      expect(container.textContent).toContain(note);
      unmount();
    }
  });

  test("only what you still owe is offered: not to the cook who's owed it, nor once you've marked it sent", () => {
    const g = owing("paypal.me/adacook");
    const { unmount } = renderIn(moneyFor(g, "ada"));
    expect(head("Bo owes you")).toBe("Bo owes you£12.50");
    expect(payLinks()).toHaveLength(0);
    unmount();
    const line = { week: addDays(monday(NEXT), -21), toUserId: "ada", cents: 1250 };
    renderIn(moneyFor(run(g, "bo", bo, "payment.sent", { ...line, value: true })));
    expect(head("Ada to confirm")).toBe("Ada to confirm£12.50");
    expect(payLinks()).toHaveLength(0);
  });
});

describe("settling up, a block for each person", () => {
  const WEEK = /^Week of \d{1,2} \w{3}$/;

  test("who owes whom and how much is at its head; its one line leads with its week, and doesn't say the amount again", () => {
    renderIn(moneyFor(owing("paypal.me/adacook")));
    const ada = block("You owe Ada");
    expect(ada.className).toBe("settle-who");
    expect(Array.from(ada.querySelectorAll(".amt")).map((a) => a.textContent)).toEqual(["£12.50"]);
    const line = ada.querySelector(".lrow")!;
    expect(within(ada).getByText(WEEK).tagName).toBe("B");
    expect(line.querySelector(".tiny")!.textContent).toMatch(/^1 night: \w{3} · paid spot share$/);
    // The head has the two of you: no pair of faces on the line. Its state is on the left, the button that marks it on the right.
    expect(line.querySelector(".pair")).toBeNull();
    expect(Array.from(line.querySelector(".acts")!.children).map((c) => c.textContent)).toEqual(["Owed", "I paid Ada"]);
    // The pay button comes before the line it pays for.
    expect(within(ada).getByRole("link", { name: "Pay £12.50 with PayPal" }).compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One line is simply there: nothing to unfold, and no second button for the same thing.
    expect(ada.querySelector(".settle-foot")).toBeNull();
    expect(within(ada).getAllByRole("button").map((b) => b.textContent)).toEqual(["I paid Ada"]);
  });
});

describe("settling up with someone over several weeks", () => {
  const WEEK = /^Week of \d{1,2} \w{3}$/;
  /** What a block's buttons say, in order: the fold, then the one tap each way. */
  const buttons = (who: HTMLElement) => within(who).getAllByRole("button").map((b) => b.textContent);
  /** The two weeks' lines as the one button names them: week, key and the amount shown. */
  const named = WEEKS.map((week) => ({ week, key: `${week}|bo|ada`, cents: 1250 }));

  test("the weeks fold away under how many there are, beside one button for the lot; a tap unfolds them", () => {
    const g = owingTwoWeeks();
    renderIn(moneyFor({ ...g, members: g.members.map((m) => (m.userId === "ada" ? { ...m, payNote: "monzo.me/adacook" } : m)) }));
    const ada = block("You owe Ada");
    expect(head("You owe Ada")).toBe("You owe Ada£25");
    // Their pay page takes the whole of it, and the one button says the same total.
    expect(within(ada).getByRole("link", { name: "Pay £25 with Monzo" })).toBeTruthy();
    expect(ada.querySelectorAll(".lrow")).toHaveLength(0);
    expect(buttons(ada)).toEqual(["2 weeks with Ada", "I paid Ada £25"]);
    const fold = within(ada).getByRole("button", { name: "2 weeks with Ada" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(ada.querySelector(".list")!.id).toBe(fold.getAttribute("aria-controls"));
    // Each week on its own line, with its own amount and its own button, for paying one of them.
    const lines = Array.from(ada.querySelectorAll(".lrow"));
    expect(lines.map((l) => [WEEK.test(l.querySelector("b")!.textContent!), l.querySelector(".amt")!.textContent])).toEqual([[true, "£12.50"], [true, "£12.50"]]);
    for (const l of lines) expect(Array.from(l.querySelector(".acts")!.children).map((c) => c.textContent)).toEqual(["Owed", "I paid Ada"]);
    fireEvent.click(fold);
    expect(ada.querySelectorAll(".lrow")).toHaveLength(0);
  });

  test("one tap marks every week sent, naming each line with the amount shown; another takes them all back", async () => {
    const sent = vi.fn(), notify = vi.fn();
    render(<ToastProvider value={notify}><LiveMoney start={owingTwoWeeks()} userId="bo" sent={sent} /></ToastProvider>);
    fireEvent.click(screen.getByRole("button", { name: "I paid Ada £25" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Marked as sent. Ada can confirm it."));
    expect(sent.mock.calls).toEqual([["payment.settle", { groupId: expect.any(String), mark: "sent", userId: "ada", lines: named, cents: 2500, value: true }]]);
    // The rules took it as sent, in that one change: nothing left to pay, and the same button now takes it back.
    expect(head("Ada to confirm")).toBe("Ada to confirm£25");
    expect(screen.queryByText("You owe Ada")).toBeNull();
    expect(buttons(block("Ada to confirm"))).toEqual(["2 weeks with Ada", "Not sent yet"]);
    fireEvent.click(within(block("Ada to confirm")).getByRole("button", { name: "2 weeks with Ada" }));
    expect(Array.from(block("Ada to confirm").querySelectorAll(".lrow .chip")).map((c) => c.textContent)).toEqual(["Sent", "Sent"]);

    fireEvent.click(screen.getAllByRole("button", { name: "Not sent yet" })[0]!);
    await waitFor(() => expect(head("You owe Ada")).toBe("You owe Ada£25"));
    expect(sent.mock.calls[1]).toEqual(["payment.settle", { groupId: expect.any(String), mark: "sent", userId: "ada", lines: named, cents: 2500, value: false }]);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test("with one week already sent, the button is for the rest, and says so", async () => {
    const sent = vi.fn();
    const one = run(owingTwoWeeks(), "bo", bo, "payment.sent", { week: WEEKS[1], toUserId: "ada", cents: 1250, value: true });
    renderIn(<LiveMoney start={one} userId="bo" sent={sent} />);
    const ada = block("You owe Ada");
    expect(Array.from(ada.querySelector(".settle-sums")!.children).map((r) => r.textContent)).toEqual(["You owe Ada£12.50", "Ada to confirm£12.50"]);
    expect(buttons(ada)).toEqual(["2 weeks with Ada", "I paid Ada £12.50"]);
    fireEvent.click(within(ada).getByRole("button", { name: "I paid Ada £12.50" }));
    await waitFor(() => expect(head("Ada to confirm")).toBe("Ada to confirm£25"));
    expect(sent.mock.calls).toEqual([["payment.settle", { groupId: one.id, mark: "sent", userId: "ada", lines: [named[0]], cents: 1250, value: true }]]);
  });

  test("whoever's owed marks them all paid in one tap, sent or not", async () => {
    const sent = vi.fn(), notify = vi.fn();
    render(<ToastProvider value={notify}><LiveMoney start={owingTwoWeeks()} userId="ada" sent={sent} /></ToastProvider>);
    const theirs = block("Bo owes you");
    expect(head("Bo owes you")).toBe("Bo owes you£25");
    expect(buttons(theirs)).toEqual(["2 weeks with Bo", "Bo paid me £25"]);
    const paid = within(theirs).getByRole("button", { name: "Bo paid me £25" });
    expect(paid.className).toBe("btn primary mini");
    fireEvent.click(paid);
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Marked as paid. All square with Bo."));
    expect(sent.mock.calls).toEqual([["payment.settle", { groupId: expect.any(String), mark: "received", userId: "bo", lines: named, cents: 2500, value: true }]]);
    // Paid, they're no longer due: nothing is left to settle.
    expect(screen.getByText("All square")).toBeTruthy();
    expect(document.querySelector(".settle")).toBeNull();
  });

  test("where money runs both ways there's one button each way, and unfolded each line says which way it runs", async () => {
    const sent = vi.fn(), notify = vi.fn();
    render(<ToastProvider value={notify}><LiveMoney start={owingBothWays()} userId="bo" sent={sent} /></ToastProvider>);
    const ada = block("You owe Ada");
    // One total each way at the head, what's yours to pay first.
    expect(Array.from(ada.querySelector(".settle-sums")!.children).map((r) => r.textContent)).toEqual(["You owe Ada£25", "Ada owes you£12.50"]);
    expect(buttons(ada)).toEqual(["3 weeks with Ada", "I paid Ada £25", "Ada paid me £12.50"]);
    fireEvent.click(within(ada).getByRole("button", { name: "3 weeks with Ada" }));
    const lines = Array.from(ada.querySelectorAll(".lrow"));
    expect(lines.map((l) => [l.querySelector("b")!.textContent, l.querySelector(".amt")!.textContent]).sort()).toEqual([["Ada owes you", "£12.50"], ["You owe Ada", "£12.50"], ["You owe Ada", "£12.50"]]);
    for (const l of lines) expect(l.querySelector(".tiny")!.textContent).toMatch(/^Week of \d{1,2} \w{3} · 1 night: /);
    expect(within(ada.querySelector(".list") as HTMLElement).getAllByRole("button").map((b) => b.textContent).sort()).toEqual(["Ada paid me", "I paid Ada", "I paid Ada"]);

    // What Ada owes is marked paid by itself: Bo's own two weeks are still his to pay, so nobody's all square yet.
    fireEvent.click(within(ada).getByRole("button", { name: "Ada paid me £12.50" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Marked as paid."));
    const third = addDays(monday(NEXT), -21);
    expect(sent.mock.calls).toEqual([["payment.settle", { groupId: expect.any(String), mark: "received", userId: "ada", lines: [{ week: third, key: `${third}|ada|bo`, cents: 1250 }], cents: 1250, value: true }]]);
    expect(buttons(block("You owe Ada")).slice(0, 2)).toEqual(["2 weeks with Ada", "I paid Ada £25"]);
    expect(screen.queryByText("Ada owes you")).toBeNull();
  });

  test("a refusal is said in the block, nothing is claimed, and the button is there to try again", async () => {
    const notify = vi.fn();
    const act = refusing("The balance has changed. Refresh before recording a transfer.");
    render(<ToastProvider value={notify}>{moneyFor(owingTwoWeeks(), "bo", act)}</ToastProvider>);
    const ada = block("You owe Ada");
    fireEvent.click(within(ada).getByRole("button", { name: "I paid Ada £25" }));
    expect((await within(ada).findByRole("alert")).textContent).toBe("The balance has changed. Refresh before recording a transfer.");
    expect(notify).not.toHaveBeenCalled();
    expect((within(ada).getByRole("button", { name: "I paid Ada £25" }) as HTMLButtonElement).disabled).toBe(false);
    expect(act).toHaveBeenCalledTimes(1);
  });
});

describe("how to pay you, in your household", () => {
  const seen = () => screen.getByRole("status").textContent;
  const PROVIDERS = ["PayPal", "Cash App", "Venmo", "Monzo", "Revolut", "Wise"];
  const form = (payNote?: string, save: (fields: Record<string, unknown>) => Promise<void> = async () => {}) =>
    renderIn(<ProfileForm profile={payNote === undefined ? null : { ...ada, payNote }} hasGroups={false} userName="Sam" save={save} />);
  const field = () => screen.getByLabelText("how to pay you (optional)") as HTMLInputElement;
  /** The chips under the field, in order: each a button that starts its link, or, once its link is there, a tick. */
  const picks = () => Array.from(screen.getByRole("group", { name: "Pay links" }).children) as HTMLElement[];
  const ticked = () => picks().filter((c) => c.tagName === "SPAN").map((c) => c.textContent);
  const add = (provider: string) => screen.getByRole("button", { name: `Add ${provider}` }) as HTMLButtonElement;

  test("a pay link is recognised in the field as it's typed, and anything else isn't", () => {
    form();
    expect(seen()).toBe("");
    for (const [typed, said] of [
      ["monzo.me/s", "1-tap Monzo link"], ["monzo.me/sam", "1-tap Monzo link"], ["cash is fine", ""], ["PayPal.Me/Sam.", "1-tap PayPal link"],
      ["“https://venmo.com/u/sam-cook”", "1-tap Venmo link"], ["cash.app/$sam or cash", "1-tap Cash App link"], ["revolut.me/sam", "1-tap Revolut link"],
      ["wise.com/pay/me/sam", "1-tap Wise link"], ["evil-paypal.me/sam", ""], ["04-00-04 12345678", ""], ["", ""],
      // A Cash App name by itself, never an amount; and every link in the note, in its own order.
      ["$sam", "1-tap Cash App link"], ["$25", ""], ["$12.50 a week", ""], ["paypal.me/sam, $sam", "1-tap PayPal and Cash App links"], ["$sam / paypal.me/sam", "1-tap Cash App and PayPal links"],
      ["monzo.me/sam or revolut.me/sam or cash", "1-tap Monzo and Revolut links"], ["cash.app/$sam $sam", "1-tap Cash App link"],
      ["paypal.me/s $s venmo.com/u/sam monzo.me/s revolut.me/s wise.com/pay/me/s", "1-tap PayPal, Venmo, Monzo, Revolut and Wise links"], ["javascript:alert(1) $sam", ""],
    ] as const) {
      fireEvent.change(field(), { target: { value: typed } });
      expect(field().value).toBe(typed);
      expect(seen()).toBe(said);
    }
  });

  test("a chip for each pay page sits under the field, and ticks green once its link is in the note", () => {
    form();
    expect(picks().map((c) => [c.tagName, c.textContent])).toEqual(PROVIDERS.map((p) => ["BUTTON", `Add ${p}`]));
    for (const p of PROVIDERS) expect(add(p).className).toBe("chip sm pay-pick");
    expect(ticked()).toEqual([]);

    fireEvent.change(field(), { target: { value: "monzo.me/sam or $sam" } });
    // Each keeps its place: only what it is changes.
    expect(picks().map((c) => c.textContent)).toEqual(["Add PayPal", "Cash App", "Add Venmo", "Monzo", "Add Revolut", "Add Wise"]);
    expect(ticked()).toEqual(["Cash App", "Monzo"]);
    for (const c of picks().filter((x) => x.tagName === "SPAN")) expect(c.className).toBe("chip static sm like pay-pick");
    expect(screen.queryByRole("button", { name: "Add Monzo" })).toBeNull();

    fireEvent.change(field(), { target: { value: "cash is fine" } });
    expect(ticked()).toEqual([]);
    expect(picks().every((c) => c.tagName === "BUTTON")).toBe(true);
  });

  test("a tap starts that page's link in the field, ready for a name; another adds a second way to pay", async () => {
    const save = vi.fn(async () => {});
    form(undefined, save);
    fireEvent.click(add("PayPal"));
    expect(field().value).toBe("paypal.me/");
    // The field is ready to type in, after what was put there.
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([10, 10]);
    expect(ticked()).toEqual([]);
    fireEvent.change(field(), { target: { value: "paypal.me/sam" } });
    expect(ticked()).toEqual(["PayPal"]);

    fireEvent.click(add("Cash App"));
    expect(field().value).toBe("paypal.me/sam, $");
    expect([document.activeElement, field().selectionStart]).toEqual([field(), 16]);
    expect(ticked()).toEqual(["PayPal"]);
    fireEvent.change(field(), { target: { value: "paypal.me/sam, $sam" } });
    expect(ticked()).toEqual(["PayPal", "Cash App"]);
    expect(seen()).toBe("1-tap PayPal and Cash App links");

    fireEvent.click(screen.getByRole("button", { name: "That’s me" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ payNote: "paypal.me/sam, $sam" })));
  });

  test("a start left unfinished gives way to the next one tapped, and what's already said is kept", () => {
    form("04-00-04 12345678");
    fireEvent.click(add("Venmo"));
    expect(field().value).toBe("04-00-04 12345678, venmo.com/u/");
    fireEvent.click(add("Monzo"));
    expect(field().value).toBe("04-00-04 12345678, monzo.me/");
    fireEvent.click(add("Monzo"));
    expect(field().value).toBe("04-00-04 12345678, monzo.me/");
    fireEvent.click(add("Cash App"));
    expect(field().value).toBe("04-00-04 12345678, $");
    fireEvent.click(add("Wise"));
    expect(field().value).toBe("04-00-04 12345678, wise.com/pay/me/");
    // What joins them is kept as typed: "or", a slash or a comma already there isn't doubled.
    for (const [typed, started] of [["monzo.me/sam or", "monzo.me/sam or $"], ["monzo.me/sam /", "monzo.me/sam / $"], ["monzo.me/sam,  ", "monzo.me/sam, $"], ["cash is fine", "cash is fine, $"], ["   ", "$"]] as const) {
      fireEvent.change(field(), { target: { value: typed } });
      fireEvent.click(add("Cash App"));
      expect(field().value).toBe(started);
    }
  });

  test("a chip is off where its link would no longer fit in the note", () => {
    form("x".repeat(108));
    // Up to 120: a comma, a space and "paypal.me/" still fit, the longer starts don't.
    expect(PROVIDERS.filter((p) => add(p).disabled)).toEqual(["Venmo", "Revolut", "Wise"]);
    fireEvent.click(add("Wise"));
    expect(field().value).toBe("x".repeat(108));
    fireEvent.click(add("PayPal"));
    expect(field().value).toHaveLength(120);
  });

  test("the note is saved as typed, link or not", async () => {
    const save = vi.fn(async () => {});
    renderIn(<ProfileForm profile={null} hasGroups={false} userName="Sam" save={save} />);
    fireEvent.change(screen.getByLabelText("how to pay you (optional)"), { target: { value: "  monzo.me/sam, or cash " } });
    fireEvent.click(screen.getByRole("button", { name: "That’s me" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ payNote: "monzo.me/sam, or cash" })));
  });
});
