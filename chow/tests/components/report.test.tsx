import { afterEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import GroupForm from "../../app/components/group-form";
import { householdOf, nameOf } from "../../app/components/kit";
import PeopleView from "../../app/components/people-view";
import { REPORT_THANKS, ReportForm, ReportGroup } from "../../app/components/report";
import { ChatView } from "../../app/components/social-views";
import { ToastProvider } from "../../app/components/ui";
import { OPERATOR } from "../../app/lib/domain";
import type { GroupState, Message } from "../../app/lib/types";
import { baseGroup, bo, cy, join, renderIn, saving } from "./fixtures";

// Reporting on the screens (app/components/report.tsx): the one short form, and where it's reached from: the flag by
// someone else's message in Chat, the flag by another household in People, and the line under a group in People and on
// its public page. A report is sent only by its own press, as what the form holds and nothing else; nobody is shown
// it afterwards but a word that it went. And what the screens say once whoever runs chow has acted: a group held off
// the map, and chow's name where a household's would be.

/** Every request the screens make, answered as the routes would: `reports` says how POST /api/reports answers. */
function answering(reports: (body: Record<string, unknown>) => Response = () => Response.json({ ok: true })) {
  const sent: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) === "/api/reports") {
      expect(init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push(body);
      return reports(body);
    }
    // The recipe book, which the People tab loads for itself.
    return Response.json({ recipes: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  return sent;
}
const refusal = (status: number, error: string) => () => Response.json({ error }, { status });
const G = "00000000-0000-4000-8000-0000000000aa";
const form = () => screen.getByRole("group", { name: /^Report / });
const reason = (label: string) => within(form()).getByRole("button", { name: label }) as HTMLButtonElement;
const send = () => within(form()).getByRole("button", { name: "Send report" }) as HTMLButtonElement;
const note = () => within(form()).getByLabelText("Anything to add (optional)") as HTMLInputElement;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the report form", () => {
  test("says what it reports, offers four plain reasons, and sends nothing until Send is pressed", async () => {
    const sent = answering();
    const onSent = vi.fn(), onClose = vi.fn();
    render(<ReportForm what={{ kind: "message", groupId: G, targetId: "m1" }} about="this message" onSent={onSent} onClose={onClose} />);
    expect(form().getAttribute("aria-label")).toBe("Report this message");
    expect(within(within(form()).getByRole("group", { name: "What’s wrong" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Spam or a scam", "Harassment or hate", "Unsafe or illegal", "Something else"]);
    expect(screen.getByText("Goes to whoever runs chow. Nobody in the group is told.")).toBeTruthy();
    expect(note().maxLength).toBe(500);

    // Choosing a reason is only choosing: it can be changed, and nothing has gone.
    fireEvent.click(reason("Spam or a scam"));
    fireEvent.click(reason("Harassment or hate"));
    expect([reason("Spam or a scam"), reason("Harassment or hate")].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    fireEvent.change(note(), { target: { value: "  Second time this week  " } });
    expect(sent).toEqual([]);

    // Pressed twice in a hurry, it goes once.
    const button = send();
    fireEvent.click(button);
    fireEvent.click(button);
    expect([button.textContent, button.disabled]).toEqual(["Sending…", true]);
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([{ kind: "message", groupId: G, targetId: "m1", reason: "abuse", note: "Second time this week" }]);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("needs a reason first, takes no words as none, and Enter in the note sends it", async () => {
    const sent = answering();
    const onSent = vi.fn();
    render(<ReportForm what={{ kind: "member", groupId: G, targetId: "bo" }} about="Bo" onSent={onSent} onClose={() => {}} />);
    fireEvent.click(send());
    expect(screen.getByRole("alert").textContent).toBe("Choose what’s wrong first.");
    expect(sent).toEqual([]);
    fireEvent.click(reason("Something else"));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(note(), { target: { value: "   " } });
    fireEvent.keyDown(note(), { key: "Enter" });
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(sent).toEqual([{ kind: "member", groupId: G, targetId: "bo", reason: "other" }]);
  });

  test("a refusal shows in the form with everything as it was typed, ready to send again", async () => {
    const sent = answering(refusal(429, "That’s a lot of reports at once. Give it a few minutes, then try again."));
    const onSent = vi.fn();
    render(<ReportForm what={{ kind: "group", groupId: G }} about="this group" onSent={onSent} onClose={() => {}} />);
    fireEvent.click(reason("Unsafe or illegal"));
    fireEvent.change(note(), { target: { value: "Raw chicken, twice" } });
    fireEvent.click(send());
    expect((await screen.findByRole("alert")).textContent).toBe("That’s a lot of reports at once. Give it a few minutes, then try again.");
    expect(onSent).not.toHaveBeenCalled();
    expect([note().value, reason("Unsafe or illegal").getAttribute("aria-pressed"), send().disabled]).toEqual(["Raw chicken, twice", "true", false]);
    expect(sent).toHaveLength(1);
    const again = answering();
    fireEvent.click(send());
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(again).toEqual([{ kind: "group", groupId: G, reason: "unsafe", note: "Raw chicken, twice" }]);
  });

  test("signed out, it says to sign in; and a failure with only a browser's words gets chow's", async () => {
    answering(refusal(401, "Sign in to continue."));
    render(<ReportForm what={{ kind: "group", groupId: G }} about="this group" onSent={() => {}} onClose={() => {}} />);
    fireEvent.click(reason("Spam or a scam"));
    fireEvent.click(send());
    expect((await screen.findByRole("alert")).textContent).toBe("Sign in to chow first, then report it from here.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    fireEvent.click(send());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Your report didn’t go. Please try again."));
  });

  test("focus starts at its heading, and goes back to whatever opened it when it's put away", () => {
    answering();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = render(<ReportForm what={{ kind: "group", groupId: G }} about="this group" onSent={() => {}} onClose={onClose} />);
    expect(document.activeElement?.textContent).toBe("report this group");
    fireEvent.click(within(form()).getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe("reporting a group, from People and from its public page", () => {
  test("one quiet line opens the form under it, and says the report went in its place", async () => {
    const sent = answering();
    render(<ReportGroup groupId={G} invite="the-code" />);
    const link = screen.getByRole("button", { name: "Report this group" });
    expect(link.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "Report this group" })).toBeNull();
    fireEvent.click(link);
    expect(link.getAttribute("aria-expanded")).toBe("true");
    // Pressed again, or cancelled, it folds away with nothing sent.
    fireEvent.click(link);
    expect(screen.queryByRole("group", { name: "Report this group" })).toBeNull();
    fireEvent.click(link);
    fireEvent.click(within(form()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Report this group" })).toBeNull();
    expect(sent).toEqual([]);

    fireEvent.click(link);
    fireEvent.click(reason("Spam or a scam"));
    fireEvent.click(send());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(REPORT_THANKS));
    expect(sent).toEqual([{ kind: "group", groupId: G, invite: "the-code", reason: "spam" }]);
    expect(screen.queryByRole("button")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
  });

  test("a group on the map is reported with no invite at all", async () => {
    const sent = answering();
    render(<ReportGroup groupId={G} />);
    fireEvent.click(screen.getByRole("button", { name: "Report this group" }));
    fireEvent.click(reason("Something else"));
    fireEvent.click(send());
    await screen.findByText(REPORT_THANKS);
    expect(sent).toEqual([{ kind: "group", groupId: G, reason: "other" }]);
  });
});

const said = (id: string, userId: string, name: string, text: string, minutesAgo: number): Message => ({ id, userId, name, text, at: Date.now() - minutesAgo * 60_000 });
/** Ada's group with Bo and Cy in it, and a little chat: Bo twice, then Ada, then someone who has since left. */
function chatting(): GroupState {
  const g = join(join(baseGroup(), "bo", bo), "cy", cy);
  return { ...g, chat: [said("m1", "bo", "Bo", "You’ll regret this", 30), said("m2", "bo", "Bo", "All of you", 29), said("m3", "ada", "Ada", "Steady on", 20), said("m4", "gone", "Dee", "Bye then", 10)] };
}
const flags = () => screen.queryAllByRole("button", { name: /^Report this message from / });

describe("reporting a message, in Chat", () => {
  test("everyone else's messages carry a quiet flag, your own never do, and a practice group's have none", () => {
    answering();
    const { unmount } = renderIn(<ChatView group={chatting()} userId="ada" />);
    expect(flags().map((f) => f.getAttribute("aria-label"))).toEqual(["Report this message from Bo", "Report this message from Bo", "Report this message from Dee"]);
    expect(flags().every((f) => f.getAttribute("aria-expanded") === "false")).toBe(true);
    unmount();
    const asBo = renderIn(<ChatView group={chatting()} userId="bo" />);
    expect(flags().map((f) => f.getAttribute("aria-label"))).toEqual(["Report this message from Ada", "Report this message from Dee"]);
    asBo.unmount();
    renderIn(<ChatView group={{ ...chatting(), id: "sample:supper" }} userId="ada" />);
    expect(screen.getByText("You’ll regret this")).toBeTruthy();
    expect(flags()).toEqual([]);
  });

  test("a flag opens the form right under its message, one at a time, and a report that went leaves a word in its place", async () => {
    const sent = answering();
    const notify = vi.fn();
    const g = chatting();
    render(<ToastProvider value={notify}><ChatView group={g} userId="ada" /></ToastProvider>);
    fireEvent.click(flags()[0]!);
    expect(flags()[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(form().getAttribute("aria-label")).toBe("Report this message");
    // Right after the message it is about, before the next one.
    const rows = Array.from(screen.getByRole("log").children).filter((el) => !el.classList.contains("chat-day"));
    expect(rows.slice(0, 3).map((el) => el.getAttribute("aria-label") ?? el.querySelector("p")?.textContent)).toEqual(["You’ll regret this", "Report this message", "All of you"]);
    // Another flag moves the form to its own message; the same flag again puts it away.
    fireEvent.click(flags()[1]!);
    expect(screen.getAllByRole("group", { name: /^Report / })).toHaveLength(1);
    expect(flags().map((f) => f.getAttribute("aria-expanded"))).toEqual(["false", "true", "false"]);
    fireEvent.click(flags()[1]!);
    expect(screen.queryByRole("group", { name: /^Report / })).toBeNull();
    expect(sent).toEqual([]);

    fireEvent.click(flags()[0]!);
    fireEvent.click(reason("Harassment or hate"));
    fireEvent.click(send());
    await waitFor(() => expect(notify).toHaveBeenCalledWith(REPORT_THANKS));
    expect(sent).toEqual([{ kind: "message", groupId: g.id, targetId: "m1", reason: "abuse" }]);
    expect(screen.queryByRole("group", { name: /^Report / })).toBeNull();
    expect(flags().map((f) => f.getAttribute("aria-label"))).toEqual(["Report this message from Bo", "Report this message from Dee"]);
    // The word stands where the flag was, and has the focus the flag would have had back.
    expect(screen.getByText("Reported").closest(".bubble")!.querySelector("p")!.textContent).toBe("You’ll regret this");
    expect(document.activeElement).toBe(screen.getByText("Reported"));
    // The message itself is as it was: reporting takes nothing away.
    expect(screen.getByText("You’ll regret this")).toBeTruthy();
  });
});

const people = (g: GroupState, userId: string) => (
  <PeopleView group={g} userId={userId} act={saving()} onSettings={() => {}} onProfile={() => {}} onRecipes={() => {}} onNewRecipe={() => {}} onAddLocation={() => {}} onLeft={() => {}} />
);
const settle = () => act(async () => { await Promise.resolve(); });

describe("reporting a household or the group, in People", () => {
  test("every household but your own carries the flag, and its form opens in its own row", async () => {
    const sent = answering();
    const notify = vi.fn();
    const g = join(join(baseGroup(), "bo", bo), "cy", cy);
    render(<ToastProvider value={notify}>{people(g, "bo")}</ToastProvider>);
    await settle();
    const flagFor = (name: string) => screen.getByRole("button", { name: `Report ${name}` });
    expect(screen.queryByRole("button", { name: "Report Bo" })).toBeNull();
    expect([flagFor("Ada"), flagFor("Cy & Di")].map((f) => f.getAttribute("aria-expanded"))).toEqual(["false", "false"]);

    fireEvent.click(flagFor("Cy & Di"));
    const row = flagFor("Cy & Di").closest("li")!;
    expect(within(row).getByRole("group", { name: "Report Cy & Di" })).toBeTruthy();
    fireEvent.click(reason("Unsafe or illegal"));
    fireEvent.change(note(), { target: { value: "Serves food left out all day" } });
    fireEvent.click(send());
    await waitFor(() => expect(notify).toHaveBeenCalledWith(REPORT_THANKS));
    expect(sent).toEqual([{ kind: "member", groupId: g.id, targetId: "cy", reason: "unsafe", note: "Serves food left out all day" }]);
    expect(screen.queryByRole("button", { name: "Report Cy & Di" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(within(row).getByText("Reported")));
    expect(within(row).queryByRole("group", { name: "Report Cy & Di" })).toBeNull();
    expect(flagFor("Ada")).toBeTruthy();
  });

  test("the group itself is reported from one line at the very end, by anyone in it", async () => {
    const sent = answering();
    const g = join(baseGroup(), "bo", bo);
    renderIn(people(g, "bo"));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Report this group" }));
    fireEvent.click(reason("Spam or a scam"));
    fireEvent.click(send());
    expect(await screen.findByText(REPORT_THANKS)).toBeTruthy();
    expect(sent).toEqual([{ kind: "group", groupId: g.id, reason: "spam" }]);
  });

  test("a practice group, which lives on this device alone, has nothing to report", async () => {
    answering();
    renderIn(people({ ...join(baseGroup(), "bo", bo), id: "sample:supper" }, "ada"));
    await settle();
    expect(screen.queryByRole("button", { name: /^Report / })).toBeNull();
  });
});

describe("once whoever runs chow has acted", () => {
  test("a group held off the map says so in People and in its settings, where putting it back is not on offer", async () => {
    answering();
    const held: GroupState = { ...join(baseGroup({ listed: false }), "bo", bo), mapHold: { at: 1 } };
    const { unmount } = renderIn(people(held, "ada"));
    await settle();
    expect(screen.getByText("Taken off the map by chow. It still works by invite link.")).toBeTruthy();
    expect(screen.queryByText("Invite only. Not shown on the map.")).toBeNull();
    unmount();
    renderIn(<GroupForm group={held} partySize={1} save={vi.fn(async () => {})} onCancel={() => {}} />);
    expect((screen.getByRole("radio", { name: /On the map/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("radio", { name: /Invite only/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/^chow has taken this group off the map, so it can’t go back on for now\./)).toBeTruthy();
  });

  test("a group nobody holds keeps its own words and its choice", async () => {
    answering();
    const g = join(baseGroup({ listed: false }), "bo", bo);
    const { unmount } = renderIn(people(g, "ada"));
    await settle();
    expect(screen.getByText("Invite only. Not shown on the map.")).toBeTruthy();
    unmount();
    renderIn(<GroupForm group={g} partySize={1} save={vi.fn(async () => {})} onCancel={() => {}} />);
    expect((screen.getByRole("radio", { name: /On the map/ }) as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByText(/^chow has taken this group off the map/)).toBeNull();
  });

  test("what chow wrote off or marked reads as chow’s, never as a former member’s", () => {
    const g = join(baseGroup(), "bo", bo);
    expect([nameOf(g, OPERATOR), householdOf(g, OPERATOR)]).toEqual(["chow", "chow"]);
    expect([nameOf(g, "bo"), householdOf(g, "bo")]).toEqual(["Bo", "Bo"]);
    expect([nameOf(g, "someone-gone"), householdOf(g, "someone-gone")]).toEqual(["A former member", "a former member"]);
  });
});
