import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

// What leaves the page is stood in for: nothing here signs anyone in or deletes anything.
vi.mock("../../app/lib/auth-client", () => ({
  authRequest: vi.fn(),
  firebaseSignIn: vi.fn(),
  firebaseSignUp: vi.fn(),
  firebaseChangePassword: vi.fn(),
  deleteAccount: vi.fn(),
  exportUrl: () => "/api/export",
}));

import { AccountCare } from "../../app/components/account-care";
import EmailAuth from "../../app/components/email-auth";
import { Landing } from "../../app/components/landing";
import { ToastProvider } from "../../app/components/ui";
import { KEPT, LEGAL_COMPANY, LEGAL_EMAIL, LEGAL_UPDATED } from "../../app/lib/legal";
import Privacy from "../../app/privacy/page";
import Terms from "../../app/terms/page";

// chow's terms of service and privacy policy on the screens (app/terms, app/privacy): each page says what it has to
// with nobody signed in, and the three places that lead to them do: the landing page, the sign-up form (which says
// that making an account agrees to them, beside the button that makes it) and the household sheet's account section.

const link = (name: string | RegExp) => screen.getByRole("link", { name }) as HTMLAnchorElement;
const links = (name: string | RegExp) => screen.getAllByRole("link", { name }) as HTMLAnchorElement[];
const page = () => document.body.textContent ?? "";
/** The section under `heading`, as its own text. */
const section = (heading: string | RegExp) => screen.getByRole("region", { name: heading }).textContent ?? "";

describe("the terms of service", () => {
  test("say who the agreement is with, when they last changed, and how to reach the company", () => {
    render(<Terms />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Terms of service");
    expect(page()).toContain(`last updated ${LEGAL_UPDATED}`);
    expect(page()).toContain(`the agreement between you and ${LEGAL_COMPANY}`);
    expect(page()).toContain("By making an account or using chow you agree to them.");
    expect(links(LEGAL_EMAIL).at(-1)!.getAttribute("href")).toBe(`mailto:${LEGAL_EMAIL}`);
  });

  test("say what chow is not, whose the food and the money are, and that AI gets things wrong", () => {
    render(<Terms />);
    expect(section(/what chow is, and isn’t/)).toContain("Betterrr is not a party to those arrangements.");
    expect(section(/cooking and eating/)).toContain("chow does not check them");
    expect(section(/money between members/)).toContain("chow never holds, moves or guarantees that money, and takes no cut of it.");
    expect(section(/recipes planned with AI/)).toContain("AI gets things wrong");
  });

  test("say plainly that a subscription renews until cancelled, how to cancel, and what deleting the account does to it", () => {
    render(<Terms />);
    const paid = section(/chow\+ and chow host/);
    for (const said of [
      "billed monthly in advance and renews automatically every month, at the price then current, until you cancel",
      "open Your household in chow and press Manage",
      "you keep the subscription until the end of the month you have paid for",
      "Deleting your chow account ends your subscription at once, with no refund",
      "at least 30 days before it applies to you",
      "Members and diners pay chow nothing",
    ]) expect(paid, said).toContain(said);
  });

  test("limit what Betterrr is liable for, and never what the law won’t let anyone limit", () => {
    render(<Terms />);
    expect(section(/what we don’t promise/)).toContain("merchantability, fitness for a particular purpose and non-infringement");
    const limits = section(/limits on what we are liable for/);
    expect(limits).toContain("in the 12 months before the claim arose, or US$100");
    expect(limits).toContain("death or personal injury caused by our negligence");
    expect(section(/the law, and disputes/)).toContain("laws of the State of California");
    expect(section(/the law, and disputes/)).toContain("you keep the protection of the consumer laws of the country you live in");
  });

  test("lead to the privacy policy, California’s page and back", () => {
    render(<Terms />);
    expect(link("Privacy policy").getAttribute("href")).toBe("/privacy");
    expect(link("California home kitchens").getAttribute("href")).toBe("/california-home-kitchens");
    expect(link("home kitchens on chow").getAttribute("href")).toBe("/california-home-kitchens");
    expect(link("Back to chow").getAttribute("href")).toBe("/");
  });
});

describe("the privacy policy", () => {
  test("says who is responsible, and what chow never does with what it holds", () => {
    render(<Privacy />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy policy");
    expect(page()).toContain(`last updated ${LEGAL_UPDATED}`);
    expect(page()).toContain(`chow is run by ${LEGAL_COMPANY} (“we”), which is responsible for your information.`);
    expect(page()).toContain("We don’t sell your information, we don’t share it for advertising, and we don’t use it to train AI.");
    expect(links(LEGAL_EMAIL).at(-1)!.getAttribute("href")).toBe(`mailto:${LEGAL_EMAIL}`);
  });

  test("says who sees what: a listing never an address, hosts a request, members the rest, nobody an email or a score", () => {
    render(<Privacy />);
    const sees = section(/who sees what/);
    for (const said of [
      "a soft patch on the map covering its rough area (never an address)",
      "Your household’s name, your diners’ names and food notes, and the message you send.",
      "Members see each cook location’s address.",
      "Your email address is never shown to other members.",
      "A score you give a dinner is never shown as yours",
      "Nobody in the group is told that one was made, or by whom.",
    ]) expect(sees, said).toContain(said);
  });

  test("names every company chow sends anything to, and what each is sent", () => {
    render(<Privacy />);
    const others = within(screen.getByRole("region", { name: /the companies that help run chow/ })).getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(others.map((li) => li.split(",")[0])).toEqual([
      "Google (Firebase Authentication)", "Resend", "Stripe", "Anthropic", "OpenStreetMap", "Your browser’s notification service (Apple", "Our hosting provider",
    ]);
    expect(others[3]).toContain("its members’ food notes with names taken out");
    expect(others[3]).toContain("Never your name, email or address.");
    expect(others[4]).toContain("OpenStreetMap sees the words but not who typed them");
  });

  test("says how long things are kept, in the code’s own numbers, and what stays when an account goes", () => {
    render(<Privacy />);
    expect(section(/what chow keeps/)).toContain(`for ${KEPT.signInMinutes} minutes`);
    expect(section(/what chow keeps/)).toContain(`the last ${KEPT.aiPlanNames} recipes planned with AI`);
    expect(section(/cookies/)).toContain(`signed in for up to ${KEPT.sessionDays} days`);
    const kept = section(/how long things are kept/);
    for (const said of [
      "What stays is the group’s own history.", "“a former member”", `goes ${KEPT.reportDays} days after that`, "its latest 2,000 messages",
      `kept for ${KEPT.backupNights} nights`, "If you already had one from another Betterrr app, it stays",
    ]) expect(kept, said).toContain(said);
  });

  test("says how to download and delete, by the names the household sheet gives them, and the rights law adds", () => {
    render(<Privacy />);
    const choices = section(/your choices/);
    expect(choices).toContain("“Download your data”");
    expect(choices).toContain("“Delete account”");
    expect(choices).toContain("Every email about a group carries a link that stops them.");
    expect(section(/if you live in the UK or Europe/)).toContain("Information Commissioner’s Office");
    expect(section(/if you live in California/)).toContain("We don’t sell your personal information or share it for advertising");
    expect(section(/children/)).toContain("someone 18 or older");
  });

  test("leads to the terms, California’s page and back", () => {
    render(<Privacy />);
    expect(link("Terms of service").getAttribute("href")).toBe("/terms");
    expect(link("California home kitchens").getAttribute("href")).toBe("/california-home-kitchens");
    expect(link("Back to chow").getAttribute("href")).toBe("/");
  });
});

describe("the ways to them", () => {
  test("the landing page links to both, beside California’s page", () => {
    render(<Landing data={{ user: null, auth: {}, profile: null, listings: [], groups: [], inviteGroup: null }} onFind={vi.fn()} onSignIn={vi.fn()} onCreate={vi.fn()} onOpenListing={vi.fn()} onInviteCode={vi.fn()} />);
    expect(link("Terms").getAttribute("href")).toBe("/terms");
    expect(link("Privacy").getAttribute("href")).toBe("/privacy");
    expect(link("California home kitchens").getAttribute("href")).toBe("/california-home-kitchens");
  });

  test("making an account says what it agrees to, beside the button, and signing in says nothing", () => {
    render(<EmailAuth onDone={() => {}} invite="" />);
    expect(screen.queryByText(/By creating an account you agree/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create account", pressed: false }));
    const said = screen.getByText(/By creating an account you agree to chow’s/);
    expect(said.textContent).toBe("By creating an account you agree to chow’s Terms and Privacy policy.");
    // Each opens in a tab of its own, so what was typed stays.
    expect([link("Terms"), link("Privacy policy")].map((a) => [a.getAttribute("href"), a.target])).toEqual([["/terms", "_blank"], ["/privacy", "_blank"]]);
    // It comes before the button that makes the account, not after it.
    const make = screen.getAllByRole("button", { name: "Create account" }).at(-1)!;
    expect(said.compareDocumentPosition(make) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("the household sheet’s account section links to both, apart from the sheet", () => {
    render(<ToastProvider value={() => {}}><AccountCare ownsGroups={false} email="ada@example.com" onDeleted={() => {}} /></ToastProvider>);
    expect([link("Terms"), link("Privacy")].map((a) => [a.getAttribute("href"), a.target])).toEqual([["/terms", "_blank"], ["/privacy", "_blank"]]);
  });
});
