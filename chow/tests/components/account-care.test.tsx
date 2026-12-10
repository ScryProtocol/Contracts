import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// What leaves the page is stood in for: chow's own /api/auth, and Firebase where it keeps the password.
vi.mock("../../app/lib/auth-client", () => ({
  authRequest: vi.fn(),
  firebaseChangePassword: vi.fn(),
  deleteAccount: vi.fn(),
  exportUrl: () => "/api/export",
}));
vi.mock("../../app/lib/firebase-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/lib/firebase-client")>()),
  fbChangeEmail: vi.fn(),
}));

import { authRequest, firebaseChangePassword } from "../../app/lib/auth-client";
import { fbChangeEmail } from "../../app/lib/firebase-client";
import { AccountCare } from "../../app/components/account-care";
import { ToastProvider } from "../../app/components/ui";

const CONFIG = { apiKey: "key", authDomain: "chow.firebaseapp.com", projectId: "chow" };
const EMAIL = "ada@example.com";
const MISMATCH = "Those passwords don’t match.";
const toast = vi.fn();
/** A failure as firebase-client throws them: a plain Error with words for the person, keeping Firebase's code. */
const coded = (code: string, words: string) => Object.assign(new Error(words), { code });
const show = (firebase?: typeof CONFIG) => render(
  <ToastProvider value={toast}>
    <AccountCare ownsGroups={false} email={EMAIL} firebase={firebase} onDeleted={() => {}} />
  </ToastProvider>,
);
const opener = (name: "Change password" | "Change email") => screen.getAllByRole("button", { name })[0]!;
const submit = (name: "Change password" | "Change email" = "Change password") => screen.getAllByRole("button", { name }).at(-1) as HTMLButtonElement;
const cur = () => screen.getByLabelText("Your password now") as HTMLInputElement;
const pw = () => screen.getByLabelText("New password") as HTMLInputElement;
const pw2 = () => screen.getByLabelText("Confirm new password") as HTMLInputElement;
const typeCur = (value: string) => fireEvent.change(cur(), { target: { value } });
const type = (value: string) => fireEvent.change(pw(), { target: { value } });
const typeConfirm = (value: string) => fireEvent.change(pw2(), { target: { value } });
const fill = (current: string, fresh: string, again = fresh) => { typeCur(current); type(fresh); typeConfirm(again); };
const alertText = () => screen.getByRole("alert").textContent;
const openPassword = (firebase?: typeof CONFIG) => { show(firebase); fireEvent.click(opener("Change password")); };

beforeEach(() => {
  vi.mocked(authRequest).mockReset();
  vi.mocked(firebaseChangePassword).mockReset();
  vi.mocked(fbChangeEmail).mockReset();
  toast.mockReset();
});

describe("changing the password", () => {
  test("the form opens on three hidden passwords, each named for a password manager, and closes again", () => {
    show();
    expect(screen.queryByLabelText("Your password now")).toBeNull();
    fireEvent.click(opener("Change password"));
    expect(cur().type).toBe("password");
    expect(cur().autocomplete).toBe("current-password");
    expect(pw().type).toBe("password");
    expect(pw().autocomplete).toBe("new-password");
    expect(pw2().type).toBe("password");
    expect(pw2().autocomplete).toBe("new-password");
    const hint = screen.getByText("At least 8 characters.");
    expect(pw().getAttribute("aria-describedby")).toBe(hint.id);
    expect(screen.queryByLabelText("New email")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submit().disabled).toBe(false);
    fireEvent.click(opener("Change password")); // the same button closes it
    expect(screen.queryByLabelText("Your password now")).toBeNull();
  });

  test("show and hide: all three passwords at once", () => {
    openPassword();
    fill("old password", "correct horse");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    for (const field of [cur(), pw(), pw2()]) expect(field.type).toBe("text");
    expect(cur().value).toBe("old password");
    expect(pw().value).toBe("correct horse");
    expect(pw2().value).toBe("correct horse");
    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(hide);
    for (const field of [cur(), pw(), pw2()]) expect(field.type).toBe("password");
    expect(screen.getByRole("button", { name: "Show password" }).getAttribute("aria-pressed")).toBe("false");
  });

  test("nothing, too short, too long, missing or mismatched confirmation: said beside the field, and nothing is sent", () => {
    openPassword();
    fireEvent.click(submit());
    expect(alertText()).toBe("Enter your password.");
    // The field at fault is marked, described by what's wrong with it, and is where the keyboard lands.
    expect(cur().getAttribute("aria-invalid")).toBe("true");
    expect(cur().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    expect(pw2().getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(cur());
    typeCur("old password");
    expect(screen.queryByRole("alert")).toBeNull(); // typing takes the complaint away
    expect(cur().getAttribute("aria-invalid")).toBeNull();
    expect(cur().getAttribute("aria-describedby")).toBeNull();

    fireEvent.click(submit());
    expect(alertText()).toBe("Enter a new password.");
    expect(pw().getAttribute("aria-invalid")).toBe("true");
    expect(pw().getAttribute("aria-describedby")?.split(" ")).toEqual([screen.getByText("At least 8 characters.").id, screen.getByRole("alert").id]);
    expect(cur().getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(pw());
    type("seven77");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(submit());
    expect(alertText()).toBe("Use at least 8 characters for your new password.");
    expect(document.activeElement).toBe(pw());
    type("x".repeat(129));
    fireEvent.click(submit());
    expect(alertText()).toBe("Passwords can be up to 128 characters.");

    type("eight888");
    fireEvent.click(submit());
    expect(alertText()).toBe("Enter your new password again.");
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    expect(pw2().getAttribute("aria-invalid")).toBe("true");
    expect(pw2().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(document.activeElement).toBe(pw2());
    typeConfirm("eight88"); // the button has been pressed, so even a beginning of the first is compared now
    expect(alertText()).toBe(MISMATCH);
    fireEvent.click(submit());
    expect(alertText()).toBe(MISMATCH);
    expect(pw2().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(pw2());
    typeConfirm("different8");
    fireEvent.click(submit());
    expect(alertText()).toBe(MISMATCH);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(authRequest).not.toHaveBeenCalled();
    expect(firebaseChangePassword).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  test("a second password that doesn't match is said as it's typed, not before, and goes once the two agree", () => {
    openPassword();
    type("correct horse");
    typeConfirm("correct");
    expect(screen.queryByRole("alert")).toBeNull(); // part-way through typing the same thing
    typeConfirm("correct hoarse");
    expect(alertText()).toBe(MISMATCH);
    expect(pw2().getAttribute("aria-invalid")).toBe("true");
    expect(pw2().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    typeConfirm("correct horse");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pw2().getAttribute("aria-invalid")).toBeNull();

    typeConfirm("correct");
    fireEvent.blur(pw2()); // left short of the first: now it's a mismatch
    expect(alertText()).toBe(MISMATCH);
    type("correct"); // changing the first to match counts too
    expect(screen.queryByRole("alert")).toBeNull();
    typeConfirm("");
    fireEvent.blur(pw2()); // left empty: nothing to compare yet
    expect(screen.queryByRole("alert")).toBeNull();
    expect(authRequest).not.toHaveBeenCalled();
  });

  test("leaving the second field empty doesn't start the comparing early", () => {
    openPassword();
    type("correct horse");
    fireEvent.blur(pw2());
    typeConfirm("corr");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("chow's own account: sent once with both passwords, then the form goes and the change is said", async () => {
    openPassword();
    let finish: (answer: { ok: true }) => void = () => {};
    vi.mocked(authRequest).mockReturnValue(new Promise((r) => { finish = r as typeof finish; }));
    fill("old password", "eight888");
    fireEvent.click(submit());
    const saving = await screen.findByRole("button", { name: "Saving…" }) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    for (const field of [cur(), pw(), pw2()]) expect(field.disabled).toBe(true);
    fireEvent.submit(saving.closest("form")!); // a second go while the first is on its way does nothing
    await act(async () => finish({ ok: true }));
    await waitFor(() => expect(screen.queryByLabelText("Your password now")).toBeNull());
    expect(authRequest).toHaveBeenCalledTimes(1);
    expect(authRequest).toHaveBeenCalledWith("password", { current: "old password", password: "eight888" });
    expect(firebaseChangePassword).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Password changed. Other devices are signed out.");

    fireEvent.click(opener("Change password")); // opened again, it starts clean
    expect(cur().value).toBe("");
    expect(pw().value).toBe("");
    expect(pw2().value).toBe("");
  });

  test("a Firebase account: the old password is proven to Firebase, and the new one set there", async () => {
    openPassword(CONFIG);
    vi.mocked(firebaseChangePassword).mockResolvedValue();
    fill("old password", "a brand new password");
    fireEvent.click(submit());
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Password changed. Other devices are signed out."));
    expect(firebaseChangePassword).toHaveBeenCalledTimes(1);
    expect(firebaseChangePassword).toHaveBeenCalledWith(CONFIG, EMAIL, "old password", "a brand new password");
    expect(authRequest).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your password now")).toBeNull();
  });

  test("a wrong password now: said under that field, the keyboard put back in it, and what was typed kept", async () => {
    openPassword(CONFIG);
    vi.mocked(firebaseChangePassword).mockRejectedValueOnce(coded("auth/invalid-credential", "Email or password isn’t right."));
    fill("not my password", "a brand new password");
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toBe("That password isn’t right."); // not a sign-in screen's words
    expect(cur().getAttribute("aria-invalid")).toBe("true");
    expect(cur().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    await waitFor(() => expect(document.activeElement).toBe(cur()));
    expect(cur().disabled).toBe(false);
    expect(cur().value).toBe("not my password");
    expect(pw().value).toBe("a brand new password");
    expect(pw2().value).toBe("a brand new password");
    expect(toast).not.toHaveBeenCalled();

    typeCur("old password"); // typing takes the complaint away
    expect(screen.queryByRole("alert")).toBeNull();
    expect(cur().getAttribute("aria-invalid")).toBeNull();
    vi.mocked(firebaseChangePassword).mockResolvedValue();
    fireEvent.click(submit());
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(firebaseChangePassword).toHaveBeenLastCalledWith(CONFIG, EMAIL, "old password", "a brand new password");
  });

  test("anything else that goes wrong is said for the whole form, and goes when a field is edited", async () => {
    openPassword();
    vi.mocked(authRequest).mockRejectedValueOnce(new Error("Too many attempts. Wait a few minutes and try again."));
    fill("old password", "a brand new password");
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toBe("Too many attempts. Wait a few minutes and try again.");
    for (const field of [cur(), pw(), pw2()]) expect(field.getAttribute("aria-invalid")).toBeNull();
    await waitFor(() => expect(submit().disabled).toBe(false));
    typeConfirm("a brand new passwor");
    expect(screen.queryByRole("alert")).toBeNull();

    typeConfirm("a brand new password");
    vi.mocked(authRequest).mockRejectedValueOnce(new TypeError("Failed to fetch")); // a browser's words get chow's
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toBe("That didn’t save. Please try again.");
    // A complaint about a field takes the form's own away.
    await waitFor(() => expect(submit().disabled).toBe(false));
    typeConfirm("something else");
    fireEvent.click(submit());
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(alertText()).toBe(MISMATCH);
    expect(authRequest).toHaveBeenCalledTimes(2);
  });

  test("Cancel, and opening the form again, leave nothing behind: no passwords, no complaints, hidden again", () => {
    openPassword();
    fill("old password", "correct horse", "correct hoarse");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(alertText()).toBe(MISMATCH);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Your password now")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(opener("Change password"));
    expect(screen.queryByRole("alert")).toBeNull();
    for (const field of [cur(), pw(), pw2()]) { expect(field.value).toBe(""); expect(field.type).toBe("password"); }
    // The comparing starts over too: a beginning of the first is only part-way there again.
    type("correct horse");
    typeConfirm("correct");
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(submit()); // a complaint under a field goes with the form as well
    expect(alertText()).toBe("Enter your password.");
    fireEvent.click(opener("Change email"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(cur().value).toBe("");
  });
});

describe("changing the email, on the same form", () => {
  const newEmail = () => screen.getByLabelText("New email") as HTMLInputElement;

  test("one password and the new address: no second password, and the button waits for both", async () => {
    show();
    fireEvent.click(opener("Change email"));
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(screen.queryByLabelText("Confirm new password")).toBeNull();
    expect(newEmail().type).toBe("email");
    expect(submit("Change email").disabled).toBe(true);
    typeCur("old password");
    expect(submit("Change email").disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(cur().type).toBe("text");
    expect(newEmail().type).toBe("email");
    fireEvent.change(newEmail(), { target: { value: " new@example.com " } });
    vi.mocked(authRequest).mockResolvedValue({ ok: true, email: "new@example.com" } as Awaited<ReturnType<typeof authRequest>>);
    fireEvent.click(submit("Change email"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Your email is new@example.com now. The old address was told."));
    expect(authRequest).toHaveBeenCalledWith("email", { password: "old password", email: "new@example.com" });
    expect(screen.queryByLabelText("New email")).toBeNull();
  });

  test("a wrong password is said under the password here too", async () => {
    show(CONFIG);
    fireEvent.click(opener("Change email"));
    vi.mocked(fbChangeEmail).mockRejectedValueOnce(coded("auth/wrong-password", "Email or password isn’t right."));
    typeCur("not my password");
    fireEvent.change(newEmail(), { target: { value: "new@example.com" } });
    fireEvent.click(submit("Change email"));
    expect((await screen.findByRole("alert")).textContent).toBe("That password isn’t right.");
    expect(cur().getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(cur()));
    expect(fbChangeEmail).toHaveBeenCalledWith(CONFIG, EMAIL, "not my password", "new@example.com");
    expect(newEmail().value).toBe("new@example.com");
  });
});
