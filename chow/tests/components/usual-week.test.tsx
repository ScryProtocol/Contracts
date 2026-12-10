import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { addDays, monday } from "../../app/lib/calculations";
import type { GroupState, JoinPlan, Profile } from "../../app/lib/types";
import type { Act } from "../../app/lib/use-chow";
import PlanSheet, { AutoNote, UsualWeekCard } from "../../app/components/usual-week";
import { dayLabel } from "../../app/components/kit";
import { TODAY, ada, baseGroup, bo, cook, cy, join, renderIn, run, saving } from "./fixtures";

// Your usual week, night by night (app/components/usual-week.tsx): how you'll eat on each of the group's dinner nights,
// the night you cook said rather than chosen, what's sent for it, and how it reads on the card and on a night.

/** A weeknight group, Monday to Friday: Ada, who has a kitchen, and Bo and the couple, cooks with none. */
const group = (patch: Record<string, unknown> = {}) => join(join(baseGroup({ nights: [0, 1, 2, 3, 4], ...patch }), "bo", bo), "cy", cy);
const slot = (night: number) => ({ night, time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6 });
const planned = (g: GroupState, who: string, p: Profile, cooking: ReturnType<typeof slot> | null, joining: JoinPlan | null) =>
  run(g, who, p, "plan.save", { cook: cooking, join: joining });
const sheet = (g: GroupState, userId = "bo", act: Act = saving()) => <PlanSheet group={g} userId={userId} act={act} onClose={() => {}} onAddLocation={() => {}} />;
/** Next week's night `n` (0 = Monday): always ahead, and within a usual week's reach. */
const night = (n: number) => addDays(addDays(monday(TODAY), 7), n);

/** One night's row: its three ways. */
const row = (day: string) => screen.getByRole("group", { name: `How you’ll eat on ${day}s` });
const rows = () => screen.queryAllByRole("group", { name: /^How you’ll eat on / });
/** The nights there's a row for, in order. */
const days = () => rows().map((r) => r.getAttribute("aria-label")!.replace("How you’ll eat on ", ""));
const pick = (day: string, way: string) => fireEvent.click(within(row(day)).getByRole("button", { name: way }));
/** What each night's row has chosen, Monday first: null where nothing is yet. */
const chosen = () => rows().map((r) => within(r).queryByRole("button", { pressed: true })?.textContent ?? null);
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** What saving was sent with, the once it was. */
const sent = (act: Act) => {
  const calls = (act as unknown as { mock: { calls: [string, Record<string, unknown>][] } }).mock.calls;
  expect(calls).toHaveLength(1);
  return calls[0]!;
};
/** The lines under "when you save". */
const lines = () => Array.from(document.querySelectorAll(".facts li")).map((li) => li.textContent);

describe("how you’ll eat, night by night", () => {
  test("each dinner night has its three ways; the first way chosen fills the week, and each night is then its own", async () => {
    const g = group(), act = saving();
    renderIn(sheet(g, "bo", act));
    expect(days()).toEqual(["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays"]);
    for (const r of rows()) expect(within(r).getAllByRole("button").map((b) => b.textContent)).toEqual(["Eat together", "Pick up", "Skip"]);
    expect(chosen()).toEqual([null, null, null, null, null]);
    fireEvent.click(button("No usual night"));
    expect(screen.getByText("Choose how you’ll eat.")).toBeTruthy();

    // Skipping a night is that night's alone: it doesn't answer for the others.
    pick("Friday", "Skip");
    expect(chosen()).toEqual([null, null, null, null, "Skip"]);
    expect(screen.getByText("Choose how you’ll eat.")).toBeTruthy();
    expect(button("Save your usual week").disabled).toBe(true);

    // A way of eating does, for every night with none yet.
    pick("Monday", "Eat together");
    expect(chosen()).toEqual(["Eat together", "Eat together", "Eat together", "Eat together", "Skip"]);
    expect(screen.queryByText("Choose how you’ll eat.")).toBeNull();
    pick("Wednesday", "Pick up");
    expect(chosen()).toEqual(["Eat together", "Eat together", "Pick up", "Eat together", "Skip"]);
    // Each row wears its state: a plate that night, or an empty compartment.
    expect(rows().map((r) => r.closest("li")!.className)).toEqual(["uw-eat on", "uw-eat on", "uw-eat on", "uw-eat on", "uw-eat skip"]);

    fireEvent.click(button("Save your usual week"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    // The usual way is how most nights eat; only the nights that differ are named.
    expect(sent(act)).toStrictEqual(["plan.save", { groupId: g.id, cook: null, join: { dinerIds: ["bo"], mode: "table", byDay: { 2: "pickup", 4: "skip" } } }]);
  });

  test("one way every night is sent as it always was: no night named", async () => {
    const g = group(), act = saving();
    renderIn(sheet(g, "bo", act));
    fireEvent.click(button("No usual night"));
    pick("Tuesday", "Pick up");
    expect(chosen()).toEqual(Array(5).fill("Pick up"));
    fireEvent.click(button("Save your usual week"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(sent(act)).toStrictEqual(["plan.save", { groupId: g.id, cook: null, join: { dinerIds: ["bo"], mode: "pickup" } }]);
  });

  test("the night you cook is said, not chosen, and the row moves with it", async () => {
    const g = group(), act = saving();
    renderIn(sheet(g, "ada", act));
    fireEvent.click(button("Wed"));
    expect(screen.queryByRole("group", { name: "How you’ll eat on Wednesdays" })).toBeNull();
    expect(rows()).toHaveLength(4);
    const cooking = () => screen.getByText("You cook").closest("li")!;
    expect([cooking().className, cooking().textContent]).toEqual(["uw-eat cook", "WedYou cook"]);
    expect(within(cooking()).queryAllByRole("button")).toHaveLength(0);
    // It keeps its place in the week: Monday, Tuesday, the cooking night, then the rest.
    expect(Array.from(cooking().parentElement!.children).map((li) => li.firstElementChild!.textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri"]);

    pick("Monday", "Eat together");
    pick("Thursday", "Skip");
    fireEvent.click(button("Fri"));
    expect(cooking().textContent).toBe("FriYou cook");
    // Wednesday is a night to eat again, the way the first tap gave every night.
    expect(chosen()).toEqual(["Eat together", "Eat together", "Eat together", "Skip"]);
    expect(days()).toEqual(["Mondays", "Tuesdays", "Wednesdays", "Thursdays"]);

    fireEvent.click(button("Save your usual week"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    const [action, fields] = sent(act);
    expect([action, (fields.cook as { night: number }).night]).toEqual(["plan.save", 4]);
    expect(fields.join).toStrictEqual({ dinerIds: ["ada"], mode: "table", byDay: { 3: "skip" } });
  });

  test("a usual week saved before nights could differ opens with its one way on every night, and nothing to save", async () => {
    const g = planned(group(), "bo", bo, null, { dinerIds: ["bo"], mode: "pickup" });
    expect(g.members.find((m) => m.userId === "bo")!.plan!.join).toStrictEqual({ dinerIds: ["bo"], mode: "pickup" });
    const act = saving();
    renderIn(sheet(g, "bo", act));
    expect(chosen()).toEqual(Array(5).fill("Pick up"));
    expect(button("That’s your usual week").disabled).toBe(true);
    // A night changed is something to save; changed back, it's what's kept again.
    pick("Thursday", "Skip");
    expect(button("Save changes").disabled).toBe(false);
    pick("Thursday", "Pick up");
    expect(button("That’s your usual week").disabled).toBe(true);
    pick("Thursday", "Skip");
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(sent(act)).toStrictEqual(["plan.save", { groupId: g.id, cook: null, join: { dinerIds: ["bo"], mode: "pickup", byDay: { 3: "skip" } } }]);
  });

  test("nights saved each their own way open as saved; who comes changing keeps the usual way it was saved with", async () => {
    // Two nights, one each way: neither is how most nights eat, so the usual way stays as saved.
    const g = planned(group({ nights: [0, 1] }), "cy", cy, null, { dinerIds: ["cy", "di"], mode: "pickup", byDay: { 0: "table" } });
    const act = saving();
    renderIn(sheet(g, "cy", act));
    expect(chosen()).toEqual(["Eat together", "Pick up"]);
    expect(button("That’s your usual week").disabled).toBe(true);
    fireEvent.click(within(screen.getByRole("group", { name: "Who’s booked in automatically" })).getByRole("button", { name: "Di" }));
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(sent(act)).toStrictEqual(["plan.save", { groupId: g.id, cook: null, join: { dinerIds: ["di"], mode: "pickup", byDay: { 0: "table" } } }]);
  });

  test("skipping every night is no way to join: it says so, and there's nothing to save until a night is picked or joining is off", async () => {
    const g = planned(group(), "bo", bo, null, { dinerIds: ["bo"], mode: "table" });
    const act = saving();
    renderIn(sheet(g, "bo", act));
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) pick(day, "Skip");
    const hint = "Pick a night to eat, or turn joining off.";
    expect(screen.getByText(hint)).toBeTruthy();
    expect(button("Save changes").disabled).toBe(true);
    fireEvent.click(button("Save changes"));
    expect(act).not.toHaveBeenCalled();

    // Joining off is one way out: with no cooking night either, that stops the usual week.
    const joining = screen.getByRole("switch", { name: "Join other dinners automatically" });
    fireEvent.click(joining);
    expect(screen.queryByText(hint)).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(button("Stop your usual week").disabled).toBe(false);

    // A night to eat is the other: what was chosen is still there, and one night is enough.
    fireEvent.click(joining);
    expect(screen.getByText(hint)).toBeTruthy();
    pick("Tuesday", "Pick up");
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(sent(act)).toStrictEqual(["plan.save", { groupId: g.id, cook: null, join: { dinerIds: ["bo"], mode: "pickup", byDay: { 0: "skip", 2: "skip", 3: "skip", 4: "skip" } } }]);
  });

  test("what saving would do has a line for each way of eating, and names the plates a skipped night lets go", () => {
    const [mon, wed, fri] = [night(0), night(2), night(4)];
    const g = [mon, wed, fri].reduce((all, day) => cook(all, "ada", ada, day), group());
    const { unmount } = renderIn(sheet(g));
    fireEvent.click(button("No usual night"));
    pick("Monday", "Eat together");
    pick("Wednesday", "Pick up");
    pick("Friday", "Skip");
    expect(lines()).toEqual([`You’re booked into ${dayLabel(mon)} at the table.`, `You’re booked into ${dayLabel(wed)} for pickup.`]);
    unmount();

    // Already booked into all three at the table: skipping Fridays takes that plate back, and leaves the others be.
    renderIn(sheet(planned(g, "bo", bo, null, { dinerIds: ["bo"], mode: "table" })));
    pick("Friday", "Skip");
    expect(lines()).toEqual([`You’re booked into ${dayLabel(mon)} and ${dayLabel(wed)} at the table.`, `Plates let go: ${dayLabel(fri)}.`]);
  });

  test("a group whose only dinner night is the one you cook has just the two ways, for whatever else turns up", async () => {
    const g = baseGroup({ nights: [2] }), act = saving();
    renderIn(sheet(g, "ada", act));
    fireEvent.click(button("Wed"));
    expect(rows()).toHaveLength(0);
    expect(screen.queryByText("You cook")).toBeNull();
    const ways = screen.getByRole("group", { name: "How you’ll eat at other dinners" });
    expect(within(ways).getAllByRole("button").map((b) => b.textContent)).toEqual(["Eat together", "Pick up"]);
    expect(screen.getByText("Choose how you’ll eat.")).toBeTruthy();
    fireEvent.click(within(ways).getByRole("button", { name: "Pick up" }));
    expect(within(ways).getByRole("button", { pressed: true }).textContent).toBe("Pick up");
    fireEvent.click(button("Save your usual week"));
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(sent(act)[1].join).toStrictEqual({ dinerIds: ["ada"], mode: "pickup" });
  });
});

describe("your usual week, on its card", () => {
  const line = (g: GroupState, userId: string) => {
    const { container, unmount } = renderIn(<UsualWeekCard group={g} userId={userId} act={saving()} onPlan={() => {}} onCook={() => {}} />);
    const said = container.querySelector(".sub")?.textContent ?? null;
    unmount();
    return said;
  };

  test("one way every night reads as it always did", () => {
    expect(line(planned(group(), "bo", bo, null, { dinerIds: ["bo"], mode: "table" }), "bo")).toBe("Booked into other dinners at the table.");
    expect(line(planned(group(), "cy", cy, null, { dinerIds: ["cy", "di"], mode: "pickup" }), "cy")).toBe("Booked into other dinners for pickup, both of you.");
    expect(line(planned(group(), "cy", cy, null, { dinerIds: ["di"], mode: "table" }), "cy")).toBe("Booked into other dinners at the table, Di only.");
    // The usual way differing from every night's own is still one way: the nights say it.
    expect(line(planned(group({ nights: [0, 1] }), "bo", bo, null, { dinerIds: ["bo"], mode: "pickup", byDay: { 0: "table", 1: "table" } }), "bo")).toBe("Booked into other dinners at the table.");
  });

  test("nights that differ are each named, never the night you cook", () => {
    expect(line(planned(group(), "bo", bo, null, { dinerIds: ["bo"], mode: "table", byDay: { 2: "pickup", 4: "skip" } }), "bo"))
      .toBe("At the table Mon, Tue and Thu, for pickup Wed, skipping Fri.");
    expect(line(planned(group(), "bo", bo, null, { dinerIds: ["bo"], mode: "table", byDay: { 4: "skip" } }), "bo")).toBe("At the table Mon, Tue, Wed and Thu, skipping Fri.");
    expect(line(planned(group(), "cy", cy, null, { dinerIds: ["cy"], mode: "pickup", byDay: { 0: "table" } }), "cy")).toBe("Cy only: at the table Mon, for pickup Tue, Wed, Thu and Fri.");
    expect(line(planned(group(), "cy", cy, null, { dinerIds: ["cy", "di"], mode: "pickup", byDay: { 0: "skip" } }), "cy")).toBe("Both of you: for pickup Tue, Wed, Thu and Fri, skipping Mon.");
    // Ada cooks Wednesdays: it isn't a night she eats at someone else's.
    expect(line(planned(group(), "ada", ada, slot(2), { dinerIds: ["ada"], mode: "table", byDay: { 3: "pickup" } }), "ada")).toBe("At the table Mon, Tue and Fri, for pickup Thu.");
  });
});

describe("your usual week, on a night", () => {
  const eats: JoinPlan = { dinerIds: ["bo"], mode: "table", byDay: { 2: "pickup", 4: "skip" } };
  const note = (g: GroupState, day: string) => renderIn(<AutoNote group={g} userId="bo" day={day} act={saving()} />);

  test("an open night says how you'll be booked in that night of the week, or that it's one you skip", () => {
    const g = planned(group(), "bo", bo, null, eats);
    const table = note(g, night(0));
    expect(table.container.textContent).toBe("You’ll be booked in at the table.Not this one");
    table.unmount();
    const pickup = note(g, night(2));
    expect(pickup.container.textContent).toBe("You’ll be booked in for pickup.Not this one");
    pickup.unmount();
    // A night of the week you skip has nothing to switch here: it's changed in the usual week itself.
    const skipped = note(g, night(4));
    expect(skipped.container.textContent).toBe("You skip Fridays in your usual week.");
    expect(skipped.container.querySelector("button")).toBeNull();
  });

  test("“Not this one” still takes a single night out, whatever its way", async () => {
    const g = planned(group(), "bo", bo, null, eats), act = saving();
    renderIn(<AutoNote group={g} userId="bo" day={night(2)} act={act} />);
    fireEvent.click(button("Not this one"));
    await waitFor(() => expect(act).toHaveBeenCalledWith("plan.skipDay", { groupId: g.id, date: night(2), skip: true }));
  });

  test("a dinner says it booked you that night's way, skipped you, or why it couldn't", () => {
    const cooked = [night(0), night(2), night(4)].reduce((all, day) => cook(all, "ada", ada, day), planned(group(), "bo", bo, null, eats));
    expect(cooked.dinners.map((d) => d.rsvps.bo?.mode).sort()).toEqual(["pickup", "skip", "table"]);
    for (const [n, said] of [[0, "Booked automatically from your usual week."], [2, "Booked automatically from your usual week."], [4, "Skipped, as your usual week says."]] as const) {
      const shown = note(cooked, night(n));
      expect(shown.container.textContent).toBe(said);
      shown.unmount();
    }
    // What a dinner offers is held against that night's own way: Wednesday is to go, Monday at the table.
    const noPickup = cook(planned(group(), "bo", bo, null, eats), "ada", ada, night(2), { allowPickup: false });
    const missed = note(noPickup, night(2));
    expect(missed.container.textContent).toBe("Not booked automatically: there’s no pickup.");
    missed.unmount();
    const noTable = cook(planned(group(), "bo", bo, null, eats), "ada", ada, night(0), { allowTable: false });
    expect(note(noTable, night(0)).container.textContent).toBe("Not booked automatically: it’s pickup only.");
  });
});
