import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { addDays, monday } from "../../app/lib/calculations";
import { changeDemoGroups } from "../../app/lib/demo-groups";
import type { Dinner, GroupState, MealRating, Profile } from "../../app/lib/types";
import type { Act } from "../../app/lib/use-chow";
import { RatingNote, RatingPill, RatingSection, RatingTags, averageText, ratingOf, ratingWords, toRate } from "../../app/components/rating";
import { ToastProvider } from "../../app/components/ui";
import { WeekView } from "../../app/components/week-view";
import { NEXT, TODAY, ada, baseGroup, bo, cook, cy, join, refusing, renderIn, run, saving } from "./fixtures";

// A finished dinner's scores on the screens (app/components/rating.tsx): the meter of ten a household that was booked
// gives its score on in one tap, in the dinner's sheet and on its card in the Week tab; what everyone else in the group
// is shown instead; the star pill and the "Rate" tag on the folded card; and the same in a practice space. The screens
// are only ever sent a count, an average once two households have scored, and this household's own score, so that is
// all these groups carry.

const dee: Profile = { name: "Dee", color: "soda", diners: [{ id: "dee", name: "Dee", diet: "" }] };
/** Two days back: past wherever this runs, and still within the days the To do list asks about. */
const PAST = addDays(TODAY, -2);
/**
 * Ada's dinner, booked ahead through the rules themselves and then two days gone: Bo ate at the table, Cy and Di
 * skipped it, and Dee never answered.
 */
function eaten(): GroupState {
  let g = cook(join(join(join(baseGroup(), "bo", bo), "cy", cy), "dee", dee), "ada", ada, NEXT);
  const mealId = g.dinners[0]!.id;
  g = run(g, "bo", bo, "rsvp.set", { mealId, mode: "table", dinerIds: ["bo"] });
  g = run(g, "cy", cy, "rsvp.set", { mealId, mode: "skip", dinerIds: [] });
  return { ...g, dinners: g.dinners.map((d) => ({ ...d, date: PAST })) };
}
/** `g` as the screens are sent it once its dinner's scores stand at `rating`. */
const scored = (g: GroupState, rating: MealRating): GroupState => ({ ...g, ratings: { [g.dinners[0]!.id]: rating } });
const meal = (g: GroupState): Dinner => g.dinners[0]!;
const meter = () => screen.getByRole("group", { name: /^Rate .*’s dinner from 1 to 10$/ });
const pips = () => screen.queryAllByRole("button", { name: /^\d+ out of 10$/ }) as HTMLButtonElement[];
const pip = (n: number) => screen.getByRole("button", { name: `${n} out of 10` }) as HTMLButtonElement;
const pressed = (p: HTMLButtonElement) => p.getAttribute("aria-pressed") === "true";
/** How far the meter's bar has filled, as its style says it: 0 with no score. */
const filled = () => meter().style.getPropertyValue("--n");
const pill = () => screen.queryByRole("img", { name: /^Rated / });
/** The sheet's section with a group that moves on as the server's answer would: `after` says what a score makes of it. */
function Live({ start, userId, after }: { start: GroupState; userId: string; after: (g: GroupState, fields: Record<string, unknown>) => GroupState }) {
  const [group, setGroup] = useState(start);
  const act: Act = async (_action, fields) => { setGroup((g) => after(g, fields)); return { ok: true }; };
  return <RatingSection group={group} meal={meal(group)} userId={userId} act={act} />;
}
/** An `act` that holds every score it's sent until `land` lets them through. */
function holding() {
  const waiting: (() => void)[] = [];
  const act = vi.fn(() => new Promise<{ ok: true }>((resolve) => { waiting.push(() => resolve({ ok: true })); }));
  return { act, land: () => waiting.splice(0).forEach((go) => go()) };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("a finished dinner's score, in its sheet", () => {
  test("a household that was booked gives its score in one tap: there is nothing else to press", async () => {
    const g = eaten();
    const act = saving();
    const notify = vi.fn();
    render(<ToastProvider value={notify}><RatingSection group={g} meal={meal(g)} userId="bo" act={act} /></ToastProvider>);
    expect(screen.getByText("how was it?")).toBeTruthy();
    expect(screen.getByText("Anonymous · tap a score")).toBeTruthy();
    expect(pips().map((p) => p.getAttribute("aria-label"))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `${n} out of 10`));
    expect(pips().some(pressed)).toBe(false);
    expect(filled()).toBe("0");
    // The ten pips are every button there is: no second one to give the score with.
    expect(screen.getAllByRole("button")).toHaveLength(10);

    fireEvent.click(pip(7));
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith("meal.rate", { groupId: g.id, mealId: meal(g).id, score: 7 });
    await waitFor(() => expect(notify).toHaveBeenCalledWith("Rated 7 out of 10. Thanks!"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("the pips are ten buttons in one group, and the meter fills up to the score given", () => {
    const g = scored(eaten(), { count: 2, average: 8, mine: 7 });
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={saving()} />);
    expect(pips()).toHaveLength(10);
    expect(pips().every((p) => p.tagName === "BUTTON" && p.type === "button" && !p.disabled && meter().contains(p))).toBe(true);
    expect(pips().map(pressed)).toEqual([false, false, false, false, false, false, true, false, false, false]);
    expect(filled()).toBe("7");
    expect(pips().map((p) => p.className)).toEqual([...Array(6).fill("rate-pip under"), "rate-pip on", ...Array(3).fill("rate-pip")]);
  });

  test("once given the score stands, and tapping another changes it", async () => {
    const after = (g: GroupState, fields: Record<string, unknown>) => scored(g, { count: 1, average: null, mine: fields.score as number });
    renderIn(<Live start={eaten()} userId="bo" after={after} />);
    fireEvent.click(pip(9));
    expect(await screen.findByText("Anonymous · 1 rating · average shows at 2")).toBeTruthy();
    expect(pressed(pip(9))).toBe(true);
    expect(filled()).toBe("9");
    // Its own score never reads as the dinner's: one score in, and there is no average to show.
    expect(pill()).toBeNull();

    fireEvent.click(pip(6));
    await waitFor(() => expect(pressed(pip(6))).toBe(true));
    expect(pressed(pip(9))).toBe(false);
    expect(filled()).toBe("6");
  });

  test("tapping the score already given sends nothing", () => {
    const g = scored(eaten(), { count: 1, average: null, mine: 8 });
    const act = saving();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    fireEvent.click(pip(8));
    expect(act).not.toHaveBeenCalled();
  });

  test("with one score in, nobody is shown what it was: only that there is one", () => {
    const g = scored(eaten(), { count: 1, average: null, mine: null });
    for (const userId of ["bo", "ada", "cy", "dee"]) {
      const { container, unmount } = renderIn(<RatingSection group={g} meal={meal(g)} userId={userId} act={saving()} />);
      expect(screen.getByText("Anonymous · 1 rating · average shows at 2"), userId).toBeTruthy();
      expect(pill(), userId).toBeNull();
      expect(container.querySelector(".rated"), userId).toBeNull();
      unmount();
    }
  });

  test("once two households have scored, everyone sees the average to one decimal place, and how many it's from", () => {
    const g = scored(eaten(), { count: 3, average: 8, mine: 9 });
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={saving()} />);
    expect(screen.getByRole("img", { name: "Rated 8.0 out of 10 by 3 households" }).textContent).toBe("8.0");
    expect(screen.getByText("Anonymous · 3 ratings")).toBeTruthy();
    expect(pressed(pip(9))).toBe(true);
  });

  test("the cook, a household that skipped and one that never answered see where it stands, with nothing to press", () => {
    const g = scored(eaten(), { count: 2, average: 7.5, mine: null });
    for (const userId of ["ada", "cy", "dee"]) {
      const { unmount } = renderIn(<RatingSection group={g} meal={meal(g)} userId={userId} act={saving()} />);
      expect(screen.getByText("rating"), userId).toBeTruthy();
      expect(screen.getByRole("img", { name: "Rated 7.5 out of 10 by 2 households" }).textContent, userId).toBe("7.5");
      expect(screen.getByText("Anonymous · 2 ratings"), userId).toBeTruthy();
      expect(screen.queryByRole("group"), userId).toBeNull();
      expect(screen.queryByRole("button"), userId).toBeNull();
      unmount();
    }
    const none = eaten();
    renderIn(<RatingSection group={none} meal={meal(none)} userId="ada" act={saving()} />);
    expect(screen.getByText("Anonymous · no ratings yet")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("a dinner still to come has nothing to score or show", () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    const booked = run(g, "bo", bo, "rsvp.set", { mealId: meal(g).id, mode: "table", dinerIds: ["bo"] });
    const { container } = renderIn(<RatingSection group={booked} meal={meal(booked)} userId="bo" act={saving()} />);
    expect(container.innerHTML).toBe("");
    const card = renderIn(<><RatingTags group={booked} meal={meal(booked)} userId="bo" /><RatingNote group={booked} meal={meal(booked)} userId="bo" act={saving()} /></>);
    expect(card.container.innerHTML).toBe("");
    expect(toRate(booked, meal(booked), "bo")).toBe(false);
  });

  test("a refusal is said aloud, the meter goes back to where it stood, and another tap tries again", async () => {
    const g = scored(eaten(), { count: 1, average: null, mine: 6 });
    const act = refusing("Give it a moment, then try again.");
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    fireEvent.click(pip(4));
    expect(filled()).toBe("4");
    expect((await screen.findByRole("alert")).textContent).toBe("Give it a moment, then try again.");
    expect(pressed(pip(6))).toBe(true);
    expect(filled()).toBe("6");
    fireEvent.click(pip(5));
    await waitFor(() => expect(act).toHaveBeenLastCalledWith("meal.rate", { groupId: g.id, mealId: meal(g).id, score: 5 }));
    expect(act).toHaveBeenCalledTimes(2);
  });

  test("while a score is on its way the meter shows it, keeps the focus, and takes no other", async () => {
    const g = eaten();
    const { act, land } = holding();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    pip(8).focus();
    fireEvent.click(pip(8));
    expect(pressed(pip(8))).toBe(true);
    expect(filled()).toBe("8");
    expect(meter().getAttribute("aria-busy")).toBe("true");
    // Not disabled, which would drop the focus from the pip just pressed: a second press is simply not taken.
    expect(pips().every((p) => !p.disabled)).toBe(true);
    expect(document.activeElement).toBe(pip(8));
    fireEvent.click(pip(9));
    expect(act).toHaveBeenCalledTimes(1);
    expect(filled()).toBe("8");
    land();
    await waitFor(() => expect(meter().getAttribute("aria-busy")).toBe("false"));
    expect(act).toHaveBeenCalledTimes(1);
  });

  test("one pip takes Tab and the arrow keys move along the rest, giving nothing until one is pressed", () => {
    const g = scored(eaten(), { count: 1, average: null, mine: 6 });
    const act = saving();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    // The score given is the one Tab lands on, which is where a sheet puts its first focus (see Sheet).
    expect(pips().filter((p) => p.tabIndex === 0)).toEqual([pip(6)]);
    pip(6).focus();
    fireEvent.keyDown(pip(6), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pip(7));
    fireEvent.keyDown(pip(7), { key: "ArrowUp" });
    fireEvent.keyDown(pip(8), { key: "ArrowLeft" });
    fireEvent.keyDown(pip(7), { key: "ArrowDown" });
    expect(document.activeElement).toBe(pip(6));
    fireEvent.keyDown(pip(6), { key: "End" });
    expect(document.activeElement).toBe(pip(10));
    fireEvent.keyDown(pip(10), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pip(10));
    fireEvent.keyDown(pip(10), { key: "Home" });
    fireEvent.keyDown(pip(1), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(pip(1));
    expect(act).not.toHaveBeenCalled();
    expect(pressed(pip(6))).toBe(true);
  });

  test("with no score yet Tab lands on 1, and Enter held down from whatever opened the sheet gives nothing", () => {
    const g = eaten();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={saving()} />);
    expect(pips().filter((p) => p.tabIndex === 0)).toEqual([pip(1)]);
    // A browser turns Enter on a button into a click unless the key press is cancelled: a repeat of it is, a first press isn't.
    expect(fireEvent.keyDown(pip(1), { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(pip(1), { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(pip(1), { key: " ", repeat: true })).toBe(true);
  });
});

describe("sliding along the meter", () => {
  /** jsdom lays nothing out: the ten pips side by side, 30px each from 10px in, 44px tall. */
  function laidOut() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const i = this.classList.contains("rate-pip") ? Array.from(this.parentElement!.children).indexOf(this) : -1;
      const left = i < 0 ? 0 : 10 + i * 30;
      const width = i < 0 ? 0 : 30;
      return { x: left, y: 0, left, top: 0, right: left + width, bottom: 44, width, height: i < 0 ? 0 : 44, toJSON: () => ({}) };
    });
  }
  /** The middle of pip `n`, as laid out. */
  const at = (n: number) => 10 + (n - 1) * 30 + 15;
  const touch = (clientX: number, clientY = 20) => ({ pointerId: 1, pointerType: "touch", button: 0, buttons: 1, clientX, clientY });

  test("the bar follows the finger, and the score it's let go on is given, once", async () => {
    const g = scored(eaten(), { count: 1, average: null, mine: 3 });
    const act = saving();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    laidOut();
    fireEvent.pointerDown(pip(3), touch(at(3)));
    fireEvent.pointerMove(pip(3), touch(at(3) + 4));
    expect(meter().className).toBe("rate-scale");
    fireEvent.pointerMove(pip(3), touch(at(6), 26));
    expect(meter().className).toBe("rate-scale sliding");
    expect(filled()).toBe("6");
    expect(pip(6).className).toBe("rate-pip on");
    // Only shown so far: the score given is still the one that was.
    expect(pressed(pip(3))).toBe(true);
    expect(act).not.toHaveBeenCalled();
    // Past the end of the meter, and well below it: the last score, as far as it goes.
    fireEvent.pointerMove(pip(3), touch(at(10) + 200, 300));
    expect(filled()).toBe("10");
    fireEvent.pointerMove(pip(3), touch(at(9), 120));
    fireEvent.pointerUp(pip(3), touch(at(9), 120));
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith("meal.rate", { groupId: g.id, mealId: meal(g).id, score: 9 });
    await waitFor(() => expect(meter().getAttribute("aria-busy")).toBe("false"));
    expect(meter().className).toBe("rate-scale");
  });

  test("a press that hardly moves is a tap, and one that goes up or down is the page scrolling", () => {
    const g = eaten();
    const act = saving();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    laidOut();
    fireEvent.pointerDown(pip(4), touch(at(4)));
    fireEvent.pointerMove(pip(4), touch(at(4) + 3, 22));
    fireEvent.pointerUp(pip(4), touch(at(4) + 3, 22));
    expect(act).not.toHaveBeenCalled();
    expect(filled()).toBe("0");

    fireEvent.pointerDown(pip(4), touch(at(4)));
    fireEvent.pointerMove(pip(4), touch(at(4) + 8, 60));
    expect(meter().className).toBe("rate-scale");
    fireEvent.pointerCancel(pip(4), touch(at(4) + 8, 90));
    expect(act).not.toHaveBeenCalled();
    expect(filled()).toBe("0");
  });

  test("a slide the browser takes away gives nothing, and the meter goes back to the score given", () => {
    const g = scored(eaten(), { count: 1, average: null, mine: 5 });
    const act = saving();
    renderIn(<RatingSection group={g} meal={meal(g)} userId="bo" act={act} />);
    laidOut();
    fireEvent.pointerDown(pip(5), touch(at(5)));
    fireEvent.pointerMove(pip(5), touch(at(8)));
    expect(filled()).toBe("8");
    fireEvent.pointerCancel(pip(5), touch(at(8)));
    expect(filled()).toBe("5");
    expect(meter().className).toBe("rate-scale");
    fireEvent.pointerUp(pip(5), touch(at(8)));
    expect(act).not.toHaveBeenCalled();
  });
});

describe("what a dinner's scores say", () => {
  test("in words, for none, one and two or more", () => {
    expect(ratingWords({ count: 0, average: null, mine: null })).toBe("no ratings yet");
    expect(ratingWords({ count: 1, average: null, mine: null })).toBe("1 rating · average shows at 2");
    expect(ratingWords({ count: 1, average: null, mine: 3 })).toBe("1 rating · average shows at 2");
    expect(ratingWords({ count: 2, average: 9.5, mine: null })).toBe("2 ratings");
    expect(ratingWords({ count: 5, average: 6, mine: 10 })).toBe("5 ratings");
    expect([10, 8, 7.7, 1].map(averageText)).toEqual(["10.0", "8.0", "7.7", "1.0"]);
    expect(ratingOf({}, "any")).toEqual({ count: 0, average: null, mine: null });
  });

  test("the pill is there only with an average", () => {
    const none = renderIn(<><RatingPill rating={{ count: 0, average: null, mine: null }} /><RatingPill rating={{ count: 1, average: null, mine: 10 }} /></>);
    expect(none.container.innerHTML).toBe("");
    none.unmount();
    renderIn(<RatingPill rating={{ count: 4, average: 6.3, mine: null }} />);
    expect(screen.getByRole("img", { name: "Rated 6.3 out of 10 by 4 households" }).textContent).toBe("6.3");
  });
});

describe("finished dinners in the Week tab", () => {
  const week = (g: GroupState, userId: string) => {
    const onMeal = vi.fn();
    const act = saving();
    const { unmount } = renderIn(<WeekView group={g} userId={userId} week={monday(PAST)} onWeek={() => {}} onMeal={onMeal} onCook={() => {}} onCant={() => {}} act={act} />);
    return { onMeal, act, unmount, card: within(document.getElementById("night-" + PAST)!) };
  };
  const unfold = (card: ReturnType<typeof week>["card"]) => fireEvent.click(card.getByRole("button", { expanded: false }));

  test("a household still to score is asked in To do and on the folded card, and gives it on the card in one tap", () => {
    const g = eaten();
    const { onMeal, act, card } = week(g, "bo");
    expect(toRate(g, meal(g), "bo")).toBe(true);
    expect(card.getByText("Rate")).toBeTruthy();
    expect(card.queryByRole("img", { name: /^Rated / })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /to do/ }));
    fireEvent.click(screen.getByRole("button", { name: /^How was .*’s dinner\?/ }));
    expect(onMeal).toHaveBeenCalledTimes(1);
    expect(onMeal).toHaveBeenLastCalledWith(meal(g));

    // Folded, the card has no meter; unfolded, it's the same one as the sheet's, with no sheet to open first.
    expect(card.queryByRole("group", { name: /^Rate / })).toBeNull();
    unfold(card);
    expect(card.getByText("Anonymous · tap a score")).toBeTruthy();
    fireEvent.click(card.getByRole("button", { name: "8 out of 10" }));
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledWith("meal.rate", { groupId: g.id, mealId: meal(g).id, score: 8 });
    expect(onMeal).toHaveBeenCalledTimes(1);
  });

  test("the card wears its average once two households have scored, and never before", () => {
    const one = week(scored(eaten(), { count: 1, average: null, mine: null }), "ada");
    expect(one.card.queryByRole("img", { name: /^Rated / })).toBeNull();
    expect(one.card.queryByText("Rate")).toBeNull();
    unfold(one.card);
    expect(one.card.getByText("Anonymous · 1 rating · average shows at 2")).toBeTruthy();
    expect(one.card.queryByRole("img", { name: /^Rated / })).toBeNull();
    one.unmount();

    const g = scored(eaten(), { count: 3, average: 8.3, mine: 9 });
    const many = week(g, "bo");
    expect(many.card.getByRole("img", { name: "Rated 8.3 out of 10 by 3 households" }).textContent).toBe("8.3");
    expect(many.card.queryByText("Rate")).toBeNull();
    expect(screen.queryByRole("button", { name: /^How was / })).toBeNull();
    unfold(many.card);
    expect(many.card.getByText("Anonymous · 3 ratings")).toBeTruthy();
    expect(many.card.getByRole("button", { name: "9 out of 10" }).getAttribute("aria-pressed")).toBe("true");
    // Its own score is changed right there, the same way it was given.
    fireEvent.click(many.card.getByRole("button", { name: "10 out of 10" }));
    expect(many.act).toHaveBeenCalledWith("meal.rate", { groupId: g.id, mealId: meal(g).id, score: 10 });
  });

  test("the cook's own card shows how it went; a household that skipped is never asked", () => {
    const g = scored(eaten(), { count: 2, average: 6.5, mine: null });
    const cooks = week(g, "ada");
    expect(cooks.card.getByRole("img", { name: "Rated 6.5 out of 10 by 2 households" })).toBeTruthy();
    expect(cooks.card.queryByText("Rate")).toBeNull();
    unfold(cooks.card);
    expect(cooks.card.getByText("Anonymous · 2 ratings")).toBeTruthy();
    expect(cooks.card.getAllByRole("img", { name: "Rated 6.5 out of 10 by 2 households" })).toHaveLength(1);
    expect(cooks.card.queryByRole("button", { name: /out of 10$/ })).toBeNull();
    cooks.unmount();

    // Nobody has scored it and this household can't: the card says nothing of scores at all.
    const plain = eaten();
    const skipped = week(plain, "cy");
    expect(skipped.card.queryByText("Rate")).toBeNull();
    expect(screen.queryByRole("button", { name: /^How was / })).toBeNull();
    unfold(skipped.card);
    expect(skipped.card.queryByText(/Anonymous/)).toBeNull();
    expect(skipped.card.queryByRole("button", { name: /out of 10$/ })).toBeNull();
    expect(["cy", "dee", "ada"].map((userId) => toRate(plain, meal(plain), userId))).toEqual([false, false, false]);
  });
});

describe("in a practice space", () => {
  const PRACTICE = "sample:peckham-potluck";
  /** A practice space as the app keeps it for Bo's household, with a dinner its sample host cooked two days ago that Bo was booked for. */
  function space(): GroupState {
    let groups = changeDemoGroups([], "bo", bo, "group.request", { groupId: PRACTICE, joiningRole: "cook" });
    groups = changeDemoGroups(groups, "bo", bo, "demo.approve", { groupId: PRACTICE });
    const g = groups[0]!;
    return { ...g, dinners: [{ id: "practice-dinner", date: PAST, menu: "Curry", ingredients: "", allergens: "", note: "", cookId: "demo:host", venueId: g.venues[0]!.id,
      time: "19:00", pickupTime: "18:30", allowTable: true, allowPickup: true, seats: 6, swapRequested: false, rsvps: { bo: { mode: "table", dinerIds: ["bo"] } } }] };
  }

  test("a score is given in one tap, changed in another, and never becomes an average", async () => {
    const after = (g: GroupState, fields: Record<string, unknown>) => changeDemoGroups([g], "bo", bo, "meal.rate", { groupId: PRACTICE, ...fields })[0]!;
    renderIn(<Live start={space()} userId="bo" after={after} />);
    expect(pips()).toHaveLength(10);
    fireEvent.click(pip(8));
    await waitFor(() => expect(pressed(pip(8))).toBe(true));
    expect(await screen.findByText("Anonymous · 1 rating · average shows at 2")).toBeTruthy();
    expect(pill()).toBeNull();
    fireEvent.click(pip(3));
    await waitFor(() => expect(pressed(pip(3))).toBe(true));
    expect(pressed(pip(8))).toBe(false);
    expect(pill()).toBeNull();
  });

  test("a dinner you cooked there yourself has no scores, and none to give", () => {
    const g = space();
    const own = { ...g, dinners: g.dinners.map((d) => ({ ...d, cookId: "bo" })) };
    renderIn(<RatingSection group={own} meal={meal(own)} userId="bo" act={saving()} />);
    expect(screen.getByText("Anonymous · no ratings yet")).toBeTruthy();
    expect(pips()).toHaveLength(0);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
