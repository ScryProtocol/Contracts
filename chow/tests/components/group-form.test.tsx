import { describe, expect, test, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import GroupForm from "../../app/components/group-form";
import { baseGroup, renderIn } from "./fixtures";

describe("the group form", () => {
  test("a new group has no 'who can find it' choice (that's asked after), and needs a name first", async () => {
    const save = vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => {});
    renderIn(<GroupForm partySize={1} save={save} onCancel={() => {}} />);
    expect(screen.getByRole("button", { name: "Next · Your kitchen" })).toBeTruthy();
    expect(screen.queryByText("who can find it")).toBeNull();
    expect(screen.queryByLabelText("full address (private)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next · Your kitchen" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Give the group a name.");
    expect(save).not.toHaveBeenCalled();
  });

  test("settings keep the map choice, send only what changed, and show the server's refusal by the button", async () => {
    const g = baseGroup();
    const save = vi.fn<(fields: Record<string, unknown>) => Promise<void>>(async () => { throw new Error("Only hosts can change the group."); });
    renderIn(<GroupForm group={g} partySize={1} save={save} onCancel={() => {}} />);
    expect(screen.getByText("who can find it")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("group name"), { target: { value: "Supper club" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toEqual({ name: "Supper club" });
    expect((await screen.findByRole("alert")).textContent).toContain("Only hosts can change the group.");
  });
});
