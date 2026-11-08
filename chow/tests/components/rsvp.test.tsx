import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { RsvpControl } from "../../app/components/rsvp";
import { NEXT, ada, baseGroup, bo, cook, cy, join, refusing, renderIn, saving } from "./fixtures";

describe("the booking control", () => {
  test("a cook is in for every dinner: the ways to eat, and skipping, save straight away", async () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    const act = saving();
    renderIn(<RsvpControl group={g} meal={g.dinners[0]!} userId="bo" act={act} />);
    expect(screen.getByRole("button", { name: "Eat together" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pick up" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Eat together" }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("rsvp.set", { groupId: g.id, mealId: g.dinners[0]!.id, mode: "table", dinerIds: ["bo"] }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a couple says who's coming, and the server's refusal shows beside the controls", async () => {
    const g = cook(join(baseGroup(), "cy", cy), "ada", ada, NEXT);
    const act = refusing("The table is full for that night.");
    renderIn(<RsvpControl group={g} meal={g.dinners[0]!} userId="cy" act={act} />);
    expect(screen.getByRole("group", { name: /Who’s eating on/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pick up" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The table is full for that night.");
    expect(act).toHaveBeenCalledTimes(1);
  });

  test("a household with no cover this week is told so, and offered a way in, not the booking buttons", () => {
    const g = cook(join(baseGroup(), "bo", bo, null), "ada", ada, NEXT);
    renderIn(<RsvpControl group={g} meal={g.dinners[0]!} userId="bo" act={saving()} onSpots={() => {}} />);
    expect(screen.getByText(/not in this week yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Eat together" })).toBeNull();
    expect(screen.getByRole("button", { name: /Take a paid spot/ })).toBeTruthy();
  });
});
