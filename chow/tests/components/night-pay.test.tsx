import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { NightPayAsk } from "../../app/components/night-pay";
import { NEXT, ada, baseGroup, bo, cook, join, refusing, renderIn, saving } from "./fixtures";

describe("offering a night to someone else to cook", () => {
  test("nothing is sent until someone is chosen; an offer to anyone carries the group's price", async () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    const act = saving();
    renderIn(<NightPayAsk group={g} userId="ada" act={act} meal={g.dinners[0]!} onClose={() => {}} />);
    const button = screen.getByRole("button", { name: "Choose who can take it" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("who can take it"), { target: { value: "anyone" } });
    fireEvent.click(screen.getByRole("button", { name: "Offer £25 to anyone" }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("night.ask", { groupId: g.id, mealId: g.dinners[0]!.id, toUserId: null, cents: 2500 }));
  });

  test("asking one person for a night owed names them, and the server's refusal shows by the button", async () => {
    const g = cook(join(baseGroup(), "bo", bo), "ada", ada, NEXT);
    const act = refusing("Bo can’t take that night.");
    renderIn(<NightPayAsk group={g} userId="ada" act={act} meal={g.dinners[0]!} owe onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("who can take it"), { target: { value: "bo" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask Bo, owing a night" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Bo can’t take that night.");
    expect(act).toHaveBeenCalledWith("night.ask", { groupId: g.id, mealId: g.dinners[0]!.id, toUserId: "bo", owe: true });
  });
});
