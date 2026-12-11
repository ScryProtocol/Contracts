import { afterEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { CookMode, useCookTimers } from "../../app/components/cook-mode";
import { RecipeLibrary } from "../../app/components/saved-recipes";
import type { DinnerRecipe, SavedRecipe } from "../../app/lib/types";
import { renderIn } from "./fixtures";

// A recipe at the stove (app/components/cook-mode.tsx): one step at a time, a timer for every time a step names,
// the ingredients a tap away, and the screen kept on. The timers count against the clock, so they're driven here by a
// clock the test holds; the wake lock and the buzzer are the browser's, stood in for.

const DAL: DinnerRecipe = {
  name: "Red lentil dal", servings: 4, prepMinutes: 10, cookMinutes: 25,
  ingredients: [{ quantity: "200 g", item: "red lentils" }, { quantity: "1 tin", item: "coconut milk" }, { quantity: "", item: "salt, to taste" }],
  steps: ["Rinse the lentils.", "Simmer for 20 minutes, then rest 5 minutes.", "Season and serve."], allergens: [],
};

/** Cook mode as a recipe's page holds it: the step, the ticks and the timers are kept outside, so they outlive it. */
function Stove({ recipe = DAL, onDone = () => {} }: { recipe?: DinnerRecipe; onDone?: () => void }) {
  const [step, setStep] = useState(0);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());
  const timers = useCookTimers();
  const tick = (k: number) => setTicked((had) => { const next = new Set(had); if (!next.delete(k)) next.add(k); return next; });
  return <CookMode recipe={recipe} step={step} onStep={setStep} ticked={ticked} onTick={tick} timers={timers} onDone={onDone} />;
}
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const stepText = () => document.querySelector(".cook-text")!.textContent;
const count = () => document.querySelector(".cook-count")!.textContent;
const tray = () => within(screen.getByRole("list", { name: "Timers" }));
/** Lets `ms` of the test's clock go by, with everything it sets off. */
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
function holdClock() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2031-03-03T18:00:00Z"));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  delete (navigator as { vibrate?: unknown }).vibrate;
});

describe("cooking a recipe step by step", () => {
  test("shows one step at a time, with where the cook has got to, and Next and Back turn them", () => {
    const onDone = vi.fn();
    render(<Stove onDone={onDone} />);
    expect(screen.getByRole("region", { name: "Cooking Red lentil dal" })).toBeTruthy();
    expect(screen.getByText("cooking for 4")).toBeTruthy();
    expect([count(), stepText()]).toEqual(["Step 1 of 3", "Rinse the lentils."]);
    // Each step takes focus at its count as it opens, so a screen reader reads the step just turned to.
    expect(document.activeElement).toBe(document.querySelector(".cook-count"));
    expect(button("Back").disabled).toBe(true);
    expect([...document.querySelectorAll(".cook-beads li")].map((li) => li.className)).toEqual(["now", "", ""]);

    fireEvent.click(button("Next step"));
    expect([count(), stepText()]).toEqual(["Step 2 of 3", "Simmer for 20 minutes, then rest 5 minutes."]);
    expect([...document.querySelectorAll(".cook-beads li")].map((li) => li.className)).toEqual(["done", "now", ""]);
    expect(document.activeElement).toBe(document.querySelector(".cook-count"));
    fireEvent.click(button("Back"));
    expect(count()).toBe("Step 1 of 3");

    // The last step has no next: Finished goes back to the recipe.
    fireEvent.click(button("Next step"));
    fireEvent.click(button("Next step"));
    expect(count()).toBe("Step 3 of 3");
    expect(screen.queryByRole("button", { name: "Next step" })).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(button("Finished"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test("the arrow keys turn the steps, and stop at either end", () => {
    render(<Stove />);
    const stove = screen.getByRole("region", { name: "Cooking Red lentil dal" });
    fireEvent.keyDown(stove, { key: "ArrowLeft" });
    expect(count()).toBe("Step 1 of 3");
    fireEvent.keyDown(stove, { key: "ArrowRight" });
    fireEvent.keyDown(stove, { key: "ArrowRight" });
    fireEvent.keyDown(stove, { key: "ArrowRight" });
    expect(count()).toBe("Step 3 of 3");
    fireEvent.keyDown(stove, { key: "ArrowLeft" });
    expect(count()).toBe("Step 2 of 3");
    // Inside a checkbox they're the checkbox's own, and with a modifier they're the browser's.
    fireEvent.keyDown(screen.getByRole("checkbox", { name: "200 g red lentils", hidden: true }), { key: "ArrowRight" });
    fireEvent.keyDown(stove, { key: "ArrowRight", altKey: true });
    expect(count()).toBe("Step 2 of 3");
  });

  test("the ingredients are a tap away, and tick off as they go in", () => {
    render(<Stove />);
    expect(screen.getByText("0 of 3 items ticked")).toBeTruthy();
    fireEvent.click(screen.getByText("Ingredients"));
    fireEvent.click(screen.getByRole("checkbox", { name: "1 tin coconut milk" }));
    expect(screen.getByText("1 of 3 items ticked")).toBeTruthy();
    // They stay ticked from step to step.
    fireEvent.click(button("Next step"));
    expect((screen.getByRole("checkbox", { name: "1 tin coconut milk" }) as HTMLInputElement).checked).toBe(true);
  });
});

describe("timers", () => {
  test("a step offers a timer for each time it names, and no step without one offers any", () => {
    render(<Stove />);
    expect(screen.queryByRole("button", { name: /timer/ })).toBeNull();
    fireEvent.click(button("Next step"));
    expect(screen.getAllByRole("button", { name: /^Start .* timer$/ }).map((b) => b.textContent!.trim())).toEqual(["Start 20 min timer", "Start 5 min timer"]);
    fireEvent.click(button("Next step"));
    expect(screen.queryByRole("button", { name: /timer/ })).toBeNull();
    expect(screen.queryByRole("list", { name: "Timers" })).toBeNull();
  });

  test("a started timer counts down against the clock, rings when it ends, and is put away with a tap", () => {
    holdClock();
    const vibrate = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    render(<Stove />);
    fireEvent.click(button("Next step"));
    fireEvent.click(button("Start 20 min timer"));
    // Its offer is gone from the step, and it's running in the tray; the other is still on offer.
    expect(screen.queryByRole("button", { name: "Start 20 min timer" })).toBeNull();
    expect(button("Start 5 min timer")).toBeTruthy();
    expect(tray().getByText("20:00")).toBeTruthy();
    expect(tray().getByText("Step 2, 20 min")).toBeTruthy();

    pass(1000);
    expect(tray().getByText("19:59")).toBeTruthy();
    pass(18 * 60 * 1000 + 59 * 1000);
    expect(tray().getByText("1:00")).toBeTruthy();
    expect(vibrate).not.toHaveBeenCalled();

    pass(60 * 1000);
    expect(tray().getByText("20 min is up")).toBeTruthy();
    expect(vibrate).toHaveBeenCalledTimes(1);
    // Said aloud, once, for whoever isn't looking at the screen.
    expect(screen.getByText("The 20 min timer for step 2 is done.").getAttribute("role")).toBe("status");
    // It stays rung, however long it's left, and rings no more.
    pass(5 * 60 * 1000);
    expect(tray().getByText("20 min is up")).toBeTruthy();
    expect(vibrate).toHaveBeenCalledTimes(1);

    fireEvent.click(button("Put away the 20 min timer for step 2"));
    expect(screen.queryByRole("list", { name: "Timers" })).toBeNull();
    // Put away, the step offers it again.
    expect(button("Start 20 min timer")).toBeTruthy();
  });

  test("timers keep running wherever the cook goes next, each under the step that asked for it", () => {
    holdClock();
    render(<Stove />);
    fireEvent.click(button("Next step"));
    fireEvent.click(button("Start 20 min timer"));
    fireEvent.click(button("Start 5 min timer"));
    fireEvent.click(button("Next step"));
    expect(count()).toBe("Step 3 of 3");
    pass(5 * 60 * 1000);
    expect(tray().getByText("15:00")).toBeTruthy();
    expect(tray().getByText("5 min is up")).toBeTruthy();
    expect(tray().getAllByText(/^Step 2/)).toHaveLength(2);
    // One stopped early leaves the other running.
    fireEvent.click(button("Stop the 20 min timer for step 2"));
    expect(tray().queryByText("15:00")).toBeNull();
    expect(tray().getByText("5 min is up")).toBeTruthy();
  });

  test("a timer that ran while the phone slept is right when it wakes", () => {
    holdClock();
    render(<Stove />);
    fireEvent.click(button("Next step"));
    fireEvent.click(button("Start 5 min timer"));
    // No ticks at all while it was away: only the clock moved.
    vi.setSystemTime(new Date("2031-03-03T18:07:00Z"));
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(tray().getByText("5 min is up")).toBeTruthy();
  });
});

describe("keeping the screen on", () => {
  test("the screen is kept awake while cooking, and let go on leaving", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release, addEventListener: () => {} }));
    Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
    const { unmount } = render(<Stove />);
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("screen");
    expect(screen.getByText("The screen stays on while you cook.")).toBeTruthy();
    unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  test("where the browser can’t, or won’t, cooking carries on and says to keep it open", async () => {
    render(<Stove />);
    expect(screen.getByText("Keep this open while you cook. Timers ring here.")).toBeTruthy();
    Object.defineProperty(navigator, "wakeLock", { value: { request: vi.fn(async () => { throw new Error("NotAllowedError"); }) }, configurable: true });
    render(<Stove recipe={{ ...DAL, name: "Second pot" }} />);
    await act(async () => {});
    expect(screen.getAllByText("Keep this open while you cook. Timers ring here.")).toHaveLength(2);
  });
});

describe("from a recipe’s page in the book", () => {
  test("Cook it opens the recipe for the plates showing, and Back to recipe returns with the cook’s place and ticks kept", async () => {
    const saved: SavedRecipe = { id: "00000000-0000-4000-8000-000000000005", savedAt: 5000, starred: false, chapter: "", note: "", recipe: DAL };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://chow.test");
      if (url.searchParams.get("id")) return Response.json(saved);
      return Response.json({ recipes: [{ id: saved.id, name: DAL.name, servings: 4, prepMinutes: 10, cookMinutes: 25, savedAt: 5000, starred: false, chapter: "", items: DAL.ingredients.map((i) => i.item) }] });
    }));
    renderIn(<RecipeLibrary owner={{ names: "Ada" }} />);
    fireEvent.click(await screen.findByRole("button", { name: /Red lentil dal/ }));
    fireEvent.change(await screen.findByLabelText("cook it for"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "400 g red lentils" }));
    fireEvent.click(button("Cook it"));

    expect(screen.getByText("cooking for 8")).toBeTruthy();
    expect(screen.getByText("1 of 3 items ticked")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "400 g red lentils", hidden: true }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button("Next step"));
    fireEvent.click(button("Back to recipe"));

    // The page again, as it was left: scaled, ticked, and offering the step the cook had reached.
    expect((screen.getByLabelText("cook it for") as HTMLInputElement).value).toBe("8");
    expect((screen.getByRole("checkbox", { name: "400 g red lentils" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button("Back to step 2"));
    expect(count()).toBe("Step 2 of 3");
  });
});
