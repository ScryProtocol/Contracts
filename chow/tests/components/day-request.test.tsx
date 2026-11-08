import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { DayRequest } from "../../app/components/day-request";
import { addDays } from "../../app/lib/calculations";
import { NEXT, TODAY, baseGroup, bo, join, refusing, renderIn, saving } from "./fixtures";

describe("asking for dinner on a night nobody's cooking", () => {
  test("a cook says how they'd eat and asks for a cook, with nothing to owe", async () => {
    const g = join(baseGroup(), "bo", bo);
    const act = saving();
    renderIn(<DayRequest group={g} userId="bo" date={NEXT} act={act} onClose={() => {}} />);
    expect(screen.getByText(/Nobody’s cooking/)).toBeTruthy();
    const ask = screen.getByRole("button", { name: "Ask for a cook" });
    expect(ask).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Eat together" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask for a cook" }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("day.request", { groupId: g.id, date: NEXT, mode: "table", dinerIds: ["bo"], owedTo: null }));
  });

  test("the server's refusal shows above the buttons", async () => {
    const g = join(baseGroup(), "bo", bo);
    renderIn(<DayRequest group={g} userId="bo" date={NEXT} act={refusing("That day has just been claimed.")} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Pick up" }));
    fireEvent.click(screen.getByRole("button", { name: "Ask for a cook" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That day has just been claimed.");
  });

  test("a day that has passed can't be asked for", () => {
    const g = join(baseGroup(), "bo", bo);
    renderIn(<DayRequest group={g} userId="bo" date={addDays(TODAY, -8)} act={saving()} onClose={() => {}} />);
    expect(screen.getByText(/That day has passed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask for a cook" })).toBeNull();
  });
});
