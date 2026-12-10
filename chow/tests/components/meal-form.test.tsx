import { describe, expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ALLERGENS, allergenList } from "../../app/components/kit";
import { MealForm } from "../../app/components/meal-form";
import { NEXT, ada, baseGroup, bo, cook, join, renderIn } from "./fixtures";

describe("the dinner form", () => {
  test("a new dinner needs a menu first, then claims the night with the fields as typed", async () => {
    const g = join(baseGroup(), "bo", bo);
    const save = vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => {});
    renderIn(<MealForm group={g} date={NEXT} userId="ada" save={save} onCancel={() => {}} />);
    const claim = screen.getByRole("button", { name: /^Claim / });
    fireEvent.click(claim);
    expect((await screen.findByRole("alert")).textContent).toContain("Add what you’re making");
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("what’s for dinner"), { target: { value: "Dal" } });
    fireEvent.click(claim);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({ date: NEXT, menu: "Dal", venueId: g.venues[0]!.id });
  });

  test("the allergens are the UK's 14, each a chip that adds its name to the dinner, with room for anything else", async () => {
    const g = join(baseGroup(), "bo", bo);
    const save = vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => {});
    renderIn(<MealForm group={g} date={NEXT} userId="ada" save={save} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("what’s for dinner"), { target: { value: "Paella" } });
    fireEvent.click(screen.getByRole("button", { name: /Ingredients, allergens and a note/ }));
    const chips = within(screen.getByRole("group", { name: "allergens" })).getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["Gluten", "Dairy", "Eggs", "Tree nuts", "Peanuts", "Soy", "Fish", "Crustaceans", "Molluscs", "Sesame", "Celery", "Mustard", "Lupin", "Sulphites"]);
    expect(ALLERGENS).toHaveLength(14);
    const text = screen.getByLabelText("Allergens, as text") as HTMLInputElement;
    expect(text.placeholder).toBe("Anything else, like kiwi or coconut");

    for (const name of ["Crustaceans", "Molluscs", "Sulphites", "Celery"]) fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(screen.getByRole("button", { name: "Celery" }));
    expect(text.value).toBe("crustaceans, molluscs, sulphites");
    expect(chips.filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent)).toEqual(["Crustaceans", "Molluscs", "Sulphites"]);
    // Typed by hand, a name lights its chip; anything else just stays.
    fireEvent.change(text, { target: { value: "crustaceans, molluscs, sulphites, Lupin, kiwi" } });
    expect(screen.getByRole("button", { name: "Lupin" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Claim / }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toMatchObject({ menu: "Paella", allergens: "crustaceans, molluscs, sulphites, Lupin, kiwi" });
  });

  test("a dinner saved under an older name keeps it: “shellfish” stays as its cook wrote it", () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT, { allergens: "Shellfish, soy" });
    renderIn(<MealForm group={g} date={NEXT} meal={g.dinners[0]} userId="ada" save={vi.fn(async () => {})} onCancel={() => {}} />);
    expect((screen.getByLabelText("Allergens, as text") as HTMLInputElement).value).toBe("Shellfish, soy");
    expect(screen.queryByRole("button", { name: "Shellfish" })).toBeNull();
    expect(screen.getByRole("button", { name: "Soy" }).getAttribute("aria-pressed")).toBe("true");
    expect(allergenList("Shellfish, soy")).toEqual(["Shellfish", "soy"]);
  });

  test("a dinner lists up to 14 allergens, one for every chip", () => {
    const sixteen = [...ALLERGENS, "kiwi", "coconut"];
    expect(allergenList(sixteen.join(", "))).toEqual(ALLERGENS);
    expect(allergenList(ALLERGENS.join("; "))).toHaveLength(14);
    expect(allergenList("gluten and dairy\nsoy")).toEqual(["gluten", "dairy", "soy"]);
  });

  test("the server's refusal shows by the button, with the draft kept", async () => {
    const g = join(baseGroup(), "bo", bo);
    const save = vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => { throw new Error("Someone has already claimed this night."); });
    renderIn(<MealForm group={g} date={NEXT} userId="ada" save={save} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("what’s for dinner"), { target: { value: "Soup" } });
    fireEvent.click(screen.getByRole("button", { name: /^Claim / }));
    expect((await screen.findByRole("alert")).textContent).toContain("Someone has already claimed this night.");
    expect((screen.getByLabelText("what’s for dinner") as HTMLInputElement).value).toBe("Soup");
  });
});
