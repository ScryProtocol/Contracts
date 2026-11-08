import { describe, expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MealForm } from "../../app/components/meal-form";
import { NEXT, baseGroup, bo, join, renderIn } from "./fixtures";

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
