import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { CantMakeIt } from "../../app/components/cant-make-it";
import { NEXT, ada, baseGroup, bo, cook, join, refusing, renderIn, saving } from "./fixtures";

describe("the can't-make-it sheet", () => {
  test("the cook of a coming night is offered a swap or a release; releasing sends meal.remove", async () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    const act = saving();
    renderIn(<CantMakeIt group={g} meal={g.dinners[0]!} userId="ada" act={act} onClose={() => {}} />);
    expect(screen.getByRole("radio", { name: /Swap with someone/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Release the night/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Release/ }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("meal.remove", expect.objectContaining({ groupId: g.id, mealId: g.dinners[0]!.id })));
  });

  test("the server's refusal shows beside the release button, and the sheet stays open", async () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    let closed = false;
    renderIn(<CantMakeIt group={g} meal={g.dinners[0]!} userId="ada" act={refusing("Someone else just updated the group. Please try again.")} onClose={() => { closed = true; }} />);
    fireEvent.click(screen.getByRole("radio", { name: /Release the night/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Release/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Someone else just updated the group.");
    expect(closed).toBe(false);
  });

  test("someone who isn't the cook is told so, with nothing to choose", () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    renderIn(<CantMakeIt group={g} meal={g.dinners[0]!} userId="bo" act={saving()} onClose={() => {}} />);
    expect(screen.getByText(/not cooking .* any more/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });
});
