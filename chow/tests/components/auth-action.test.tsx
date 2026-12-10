import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Firebase is stood in for twice over: the page's own calls to it (app/lib/firebase-client.ts) are spies, so each
// test says what Firebase answers; and under the real firebase-client, tried at the end, the SDK itself is a fake.
vi.mock("../../app/lib/firebase-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/lib/firebase-client")>()),
  fbVerifyPasswordResetCode: vi.fn(),
  fbConfirmPasswordReset: vi.fn(),
  fbCheckActionCode: vi.fn(),
  fbApplyActionCode: vi.fn(),
  fbForgot: vi.fn(),
}));
const sdk = vi.hoisted(() => {
  const auth = { authStateReady: async () => {} };
  return {
    auth,
    initializeAuth: vi.fn(() => auth), getAuth: vi.fn(() => auth), connectAuthEmulator: vi.fn(),
    indexedDBLocalPersistence: {}, browserLocalPersistence: {}, inMemoryPersistence: {},
    signInWithEmailAndPassword: vi.fn(), sendPasswordResetEmail: vi.fn(), verifyBeforeUpdateEmail: vi.fn(),
    verifyPasswordResetCode: vi.fn(), confirmPasswordReset: vi.fn(), checkActionCode: vi.fn(), applyActionCode: vi.fn(),
  };
});
vi.mock("firebase/app", () => ({ initializeApp: vi.fn(() => ({})), getApps: vi.fn(() => []) }));
vi.mock("firebase/auth", () => sdk);

import { fbApplyActionCode, fbCheckActionCode, fbConfirmPasswordReset, fbForgot, fbVerifyPasswordResetCode } from "../../app/lib/firebase-client";
import AuthAction from "../../app/components/auth-action";

const CONFIG = { apiKey: "key", authDomain: "chow.firebaseapp.com", projectId: "chow" };
const CODE = "one-time-code";
/** A failure as firebase-client throws them: a plain Error with words for the person, keeping Firebase's code. */
const coded = (code: string, words: string) => Object.assign(new Error(words), { code });
const EXPIRED = coded("auth/expired-action-code", "That link has expired. Ask for a new one from chow and try again.");
const USED = coded("auth/invalid-action-code", "That link has already been used, or part of it is missing. Ask for a new one from chow and try again.");
const show = (mode: string, code = CODE, firebase: typeof CONFIG | null = CONFIG) => render(<AuthAction firebase={firebase ?? undefined} mode={mode} code={code} />);
/** What a link's code is for, as checking it answers. */
const codeFor = (operation: string, email: string, previousEmail = "") => vi.mocked(fbCheckActionCode).mockResolvedValue({ operation, email, previousEmail });
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const back = () => screen.getByRole("link", { name: "Back to chow" }) as HTMLAnchorElement;
const pw = () => screen.getByLabelText("new password") as HTMLInputElement;
const pw2 = () => screen.getByLabelText("confirm new password") as HTMLInputElement;
const type = (value: string) => fireEvent.change(pw(), { target: { value } });
const typeConfirm = (value: string) => fireEvent.change(pw2(), { target: { value } });
const typeBoth = (value: string) => { type(value); typeConfirm(value); };
const nothingAsked = () => {
  for (const call of [fbVerifyPasswordResetCode, fbConfirmPasswordReset, fbCheckActionCode, fbApplyActionCode, fbForgot]) expect(call).not.toHaveBeenCalled();
};

beforeEach(() => {
  for (const call of [fbVerifyPasswordResetCode, fbConfirmPasswordReset, fbCheckActionCode, fbApplyActionCode, fbForgot]) vi.mocked(call).mockReset();
  for (const call of Object.values(sdk)) if (vi.isMockFunction(call)) call.mockClear();
  localStorage.clear();
  document.documentElement.removeAttribute("data-mode");
});

describe("a link that can't be worked with", () => {
  test("a deployment without Firebase says so, and asks Firebase nothing", () => {
    show("resetPassword", CODE, null);
    expect(screen.getByRole("heading", { level: 1, name: "This link can’t be used here" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/This chow doesn’t send links like this one\./);
    expect(back().getAttribute("href")).toBe("/");
    nothingAsked();
  });

  test("no mode, a mode chow doesn't know, or no code: the link isn't complete", () => {
    for (const [mode, code] of [["", CODE], ["signIn", CODE], ["resetPassword", ""], ["verifyEmail", ""], ["", ""]] as const) {
      const { unmount } = show(mode, code);
      expect(screen.getByRole("heading", { level: 1, name: "This link isn’t complete" }), `${mode}/${code}`).toBeTruthy();
      expect(screen.getByRole("alert").textContent).toMatch(/Open it straight from the email, or ask for a new one from chow\./);
      expect(back().getAttribute("href")).toBe("/");
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    }
    nothingAsked();
  });

  test("an expired link, and a used one, each in their own words, with the way back", async () => {
    vi.mocked(fbVerifyPasswordResetCode).mockRejectedValue(EXPIRED);
    const first = show("resetPassword");
    expect(screen.getByRole("status").textContent).toBe("Checking your link…");
    expect(await heading("This link has expired")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(EXPIRED.message);
    expect(back().className).toContain("primary");
    expect(screen.queryByLabelText("new password")).toBeNull();
    first.unmount();

    vi.mocked(fbCheckActionCode).mockRejectedValue(USED);
    show("verifyEmail");
    expect(await heading("This link can’t be used")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(USED.message);
    expect(screen.queryByRole("button")).toBeNull();
    expect(fbApplyActionCode).not.toHaveBeenCalled();
  });

  test("a link whose account has gone says that, not a sign-in screen's words", async () => {
    vi.mocked(fbCheckActionCode).mockRejectedValue(coded("auth/user-not-found", "Email or password isn’t right."));
    show("recoverEmail");
    expect(await heading("This link can’t be used")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("The account this link was for isn’t there any more.");
  });

  test("a code for one job is no good on another's page, and is never applied", async () => {
    codeFor("RECOVER_EMAIL", "ada@example.com", "mallory@example.com");
    show("verifyEmail");
    expect(await heading("This link can’t be used")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(fbApplyActionCode).not.toHaveBeenCalled();
  });

  test("Firebase out of reach: said so, and “Try again” checks once more", async () => {
    vi.mocked(fbVerifyPasswordResetCode).mockRejectedValueOnce(coded("auth/network-request-failed", "Couldn’t reach the sign-in service. Check your connection and try again."));
    show("resetPassword");
    expect(await heading("Couldn’t check your link")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Couldn’t reach the sign-in service. Check your connection and try again.");
    vi.mocked(fbVerifyPasswordResetCode).mockResolvedValue("ada@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await heading("Choose a new password")).toBeTruthy();
    expect(fbVerifyPasswordResetCode).toHaveBeenCalledTimes(2);
  });

  test("a failure with only a browser's words gets chow's", async () => {
    vi.mocked(fbCheckActionCode).mockRejectedValue(new TypeError("Failed to fetch"));
    show("verifyEmail");
    expect(await heading("Couldn’t check your link")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Couldn’t check your link. Please try again.");
  });
});

describe("choosing a new password", () => {
  const ready = async () => {
    vi.mocked(fbVerifyPasswordResetCode).mockResolvedValue("ada@example.com");
    show("resetPassword");
    expect(await heading("Choose a new password")).toBeTruthy();
  };

  test("the code is checked first, and the page says whose password it is", async () => {
    await ready();
    expect(fbVerifyPasswordResetCode).toHaveBeenCalledWith(CONFIG, CODE);
    expect(screen.getByText("For ada@example.com.")).toBeTruthy();
    expect(screen.getByText("At least 8 characters.")).toBeTruthy();
    expect(pw().type).toBe("password");
    expect(pw().autocomplete).toBe("new-password");
    expect(pw2().type).toBe("password");
    expect(pw2().autocomplete).toBe("new-password");
    expect(screen.getByRole("button", { name: "Set new password" })).toBeTruthy();
    expect(fbConfirmPasswordReset).not.toHaveBeenCalled();
    expect(fbCheckActionCode).not.toHaveBeenCalled();
  });

  test("show and hide", async () => {
    await ready();
    typeBoth("correct horse");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(pw().type).toBe("text");
    expect(pw().value).toBe("correct horse");
    expect(pw2().type).toBe("text");
    expect(pw2().value).toBe("correct horse");
    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(hide);
    expect(pw().type).toBe("password");
    expect(pw2().type).toBe("password");
  });

  test("nothing, too short, too long, missing or mismatched confirmation: said beside the field, and Firebase isn't asked", async () => {
    await ready();
    const submit = screen.getByRole("button", { name: "Set new password" });
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Enter a new password.");
    // The field at fault is marked, described by what's wrong with it, and is where the keyboard lands.
    expect(pw().getAttribute("aria-invalid")).toBe("true");
    expect(pw().getAttribute("aria-describedby")?.split(" ")).toContain(screen.getByRole("alert").id);
    expect(pw2().getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(pw());
    type("seven77");
    expect(screen.queryByRole("alert")).toBeNull(); // typing takes the complaint away
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Use at least 8 characters for your password.");
    type("x".repeat(129));
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Passwords can be up to 128 characters.");
    type("eight888");
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Enter your new password again.");
    expect(pw().getAttribute("aria-invalid")).toBeNull();
    expect(pw2().getAttribute("aria-invalid")).toBe("true");
    expect(pw2().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(document.activeElement).toBe(pw2());
    typeConfirm("different8");
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Those passwords don’t match.");
    expect(document.activeElement).toBe(pw2());
    expect(fbConfirmPasswordReset).not.toHaveBeenCalled();
  });

  test("a second password that doesn't match is said as it's typed, not before, and goes once the two agree", async () => {
    await ready();
    type("correct horse");
    typeConfirm("correct");
    expect(screen.queryByRole("alert")).toBeNull(); // part-way through typing the same thing
    typeConfirm("correct hoarse");
    expect(screen.getByRole("alert").textContent).toBe("Those passwords don’t match.");
    expect(pw2().getAttribute("aria-invalid")).toBe("true");
    expect(pw2().getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    typeConfirm("correct horse");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pw2().getAttribute("aria-invalid")).toBeNull();

    typeConfirm("correct");
    fireEvent.blur(pw2()); // left short of the first: now it's a mismatch
    expect(screen.getByRole("alert").textContent).toBe("Those passwords don’t match.");
    type("correct"); // changing the first to match counts too
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fbConfirmPasswordReset).not.toHaveBeenCalled();
  });

  test("eight characters is enough: set once, then a clear end and the way back to chow", async () => {
    await ready();
    let finish: () => void = () => {};
    vi.mocked(fbConfirmPasswordReset).mockReturnValue(new Promise((r) => { finish = r; }));
    typeBoth("eight888");
    const submit = screen.getByRole("button", { name: "Set new password" });
    fireEvent.click(submit);
    fireEvent.click(submit); // a second press while the first is on its way does nothing
    expect((await screen.findByRole("button", { name: "One sec…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    expect(await heading("Password changed")).toBeTruthy();
    expect(fbConfirmPasswordReset).toHaveBeenCalledTimes(1);
    expect(fbConfirmPasswordReset).toHaveBeenCalledWith(CONFIG, CODE, "eight888");
    expect(screen.getByRole("status").textContent).toBe("Head back to chow and sign in with your new password.");
    expect(back().getAttribute("href")).toBe("/");
    expect(back().className).toContain("primary");
    expect(screen.queryByLabelText("new password")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("a password Firebase turns down stays on the form, to try another", async () => {
    await ready();
    vi.mocked(fbConfirmPasswordReset).mockRejectedValueOnce(coded("auth/password-does-not-meet-requirements", "That password isn’t strong enough. Try a longer one."));
    typeBoth("password1");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That password isn’t strong enough. Try a longer one.");
    expect(pw().value).toBe("password1");
    vi.mocked(fbConfirmPasswordReset).mockResolvedValue();
    typeBoth("a much longer password");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await heading("Password changed")).toBeTruthy();
  });

  test("a link that ran out while the form was open ends there", async () => {
    await ready();
    vi.mocked(fbConfirmPasswordReset).mockRejectedValue(EXPIRED);
    typeBoth("correct horse");
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await heading("This link has expired")).toBeTruthy();
    expect(screen.queryByLabelText("new password")).toBeNull();
    expect(back()).toBeTruthy();
  });
});

describe("links that act on an email: nothing is done until the button is pressed", () => {
  const LINKS = [
    { mode: "verifyEmail", operation: "VERIFY_EMAIL", title: "Confirm your email", lead: /Is ada@example\.com yours\?/, button: "Confirm my email", done: "Email confirmed", after: "Thanks. We know ada@example.com is yours now." },
    { mode: "verifyAndChangeEmail", operation: "VERIFY_AND_CHANGE_EMAIL", title: "Change your email", lead: /Sign in to chow with ada@example\.com from now on\?/, button: "Change my email", done: "Email changed", after: "You sign in with ada@example.com from now on." },
    { mode: "recoverEmail", operation: "RECOVER_EMAIL", title: "Undo the email change", lead: /Put your chow sign-in back to ada@example\.com\?/, button: "Put my email back", done: "Your email is back", after: /^You sign in with ada@example\.com again\. If the change wasn’t yours, choose a new password\.$/ },
  ] as const;

  for (const link of LINKS) {
    test(`${link.mode}: opening the page only reads the code; the press uses it`, async () => {
      codeFor(link.operation, "ada@example.com", "old@example.com");
      vi.mocked(fbApplyActionCode).mockResolvedValue();
      show(link.mode);
      expect(await heading(link.title)).toBeTruthy();
      expect(screen.getByText(link.lead)).toBeTruthy();
      expect(fbCheckActionCode).toHaveBeenCalledWith(CONFIG, CODE);
      // Left open as long as you like: a scanner that loads the page spends nothing.
      await act(async () => {});
      expect(fbApplyActionCode).not.toHaveBeenCalled();
      expect(fbVerifyPasswordResetCode).not.toHaveBeenCalled();
      expect(screen.queryByLabelText("new password")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: link.button }));
      expect(await heading(link.done)).toBeTruthy();
      expect(fbApplyActionCode).toHaveBeenCalledTimes(1);
      expect(fbApplyActionCode).toHaveBeenCalledWith(CONFIG, CODE);
      const said = screen.getAllByRole("status")[0]!.textContent ?? "";
      if (typeof link.after === "string") expect(said).toBe(link.after); else expect(said).toMatch(link.after);
      expect(back().getAttribute("href")).toBe("/");
      expect(back().className).toContain("primary");
    });
  }

  test("two presses apply once", async () => {
    codeFor("VERIFY_EMAIL", "ada@example.com");
    let finish: () => void = () => {};
    vi.mocked(fbApplyActionCode).mockReturnValue(new Promise((r) => { finish = r; }));
    show("verifyEmail");
    const button = await screen.findByRole("button", { name: "Confirm my email" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect((await screen.findByRole("button", { name: "One sec…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    expect(await heading("Email confirmed")).toBeTruthy();
    expect(fbApplyActionCode).toHaveBeenCalledTimes(1);
  });

  test("a failure on the way keeps the button, to press again; a spent code ends there", async () => {
    codeFor("VERIFY_AND_CHANGE_EMAIL", "ada@example.com", "old@example.com");
    vi.mocked(fbApplyActionCode).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    show("verifyAndChangeEmail");
    fireEvent.click(await screen.findByRole("button", { name: "Change my email" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong. Please try again.");
    vi.mocked(fbApplyActionCode).mockRejectedValueOnce(USED);
    fireEvent.click(screen.getByRole("button", { name: "Change my email" }));
    expect(await heading("This link can’t be used")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(USED.message);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("an email put back: a new password is offered, by a link to the address that's theirs again", async () => {
    codeFor("RECOVER_EMAIL", "ada@example.com", "mallory@example.com");
    vi.mocked(fbApplyActionCode).mockResolvedValue();
    show("recoverEmail");
    fireEvent.click(await screen.findByRole("button", { name: "Put my email back" }));
    expect(await heading("Your email is back")).toBeTruthy();
    expect(fbForgot).not.toHaveBeenCalled();

    vi.mocked(fbForgot).mockRejectedValueOnce(coded("auth/too-many-requests", "Too many attempts. Wait a few minutes and try again, or reset your password."));
    fireEvent.click(screen.getByRole("button", { name: "Email me a link to change my password" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Too many attempts\./);
    vi.mocked(fbForgot).mockResolvedValue();
    fireEvent.click(screen.getByRole("button", { name: "Email me a link to change my password" }));
    expect(await screen.findByText(/A link to choose a new password is on its way to ada@example\.com\./)).toBeTruthy();
    expect(fbForgot).toHaveBeenLastCalledWith(CONFIG, "ada@example.com");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Email me a link to change my password" })).toBeNull();
    expect(back()).toBeTruthy();
  });

  test("the other links end without that offer", async () => {
    codeFor("VERIFY_EMAIL", "ada@example.com");
    vi.mocked(fbApplyActionCode).mockResolvedValue();
    show("verifyEmail");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm my email" }));
    expect(await heading("Email confirmed")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the page itself", () => {
  test("chow's own frame, Simmer, and the device's light-or-dark choice", async () => {
    localStorage.setItem("chow.mode", "dark");
    codeFor("VERIFY_EMAIL", "ada@example.com");
    const { container } = show("verifyEmail");
    expect(await heading("Confirm your email")).toBeTruthy();
    expect(container.querySelector("#chow-root .stage .phone main.scr.noTab section.hello")).toBeTruthy();
    expect(container.querySelector(".mascot .simmer img")?.getAttribute("src")).toBe("/mascots/simmer.svg");
    expect(screen.getByText("your chow account").className).toBe("kicker");
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
  });
});

describe("firebase-client, with the SDK stood in for", () => {
  const real = () => vi.importActual<typeof import("../../app/lib/firebase-client")>("../../app/lib/firebase-client");
  const HERE = { url: window.location.origin };

  test("the reset email and the change-of-email one say where to come back to: this site", async () => {
    const fb = await real();
    await fb.fbForgot(CONFIG, "ada@example.com");
    expect(sdk.sendPasswordResetEmail).toHaveBeenCalledWith(sdk.auth, "ada@example.com", HERE);
    const user = { uid: "u1" };
    sdk.signInWithEmailAndPassword.mockResolvedValue({ user });
    await fb.fbChangeEmail(CONFIG, "ada@example.com", "correct horse", "new@example.com");
    expect(sdk.verifyBeforeUpdateEmail).toHaveBeenCalledWith(user, "new@example.com", HERE);
  });

  test("the four helpers for a link's code pass it on, and answer plainly", async () => {
    const fb = await real();
    sdk.verifyPasswordResetCode.mockResolvedValue("ada@example.com");
    expect(await fb.fbVerifyPasswordResetCode(CONFIG, CODE)).toBe("ada@example.com");
    expect(sdk.verifyPasswordResetCode).toHaveBeenCalledWith(sdk.auth, CODE);

    await fb.fbConfirmPasswordReset(CONFIG, CODE, "correct horse");
    expect(sdk.confirmPasswordReset).toHaveBeenCalledWith(sdk.auth, CODE, "correct horse");

    sdk.checkActionCode.mockResolvedValue({ operation: "RECOVER_EMAIL", data: { email: "ada@example.com", previousEmail: "mallory@example.com", multiFactorInfo: null } });
    expect(await fb.fbCheckActionCode(CONFIG, CODE)).toEqual({ operation: "RECOVER_EMAIL", email: "ada@example.com", previousEmail: "mallory@example.com" });
    sdk.checkActionCode.mockResolvedValue({ operation: "VERIFY_EMAIL", data: { email: "ada@example.com" } });
    expect(await fb.fbCheckActionCode(CONFIG, CODE)).toEqual({ operation: "VERIFY_EMAIL", email: "ada@example.com", previousEmail: "" });
    expect(sdk.checkActionCode).toHaveBeenCalledWith(sdk.auth, CODE);

    await fb.fbApplyActionCode(CONFIG, CODE);
    expect(sdk.applyActionCode).toHaveBeenCalledWith(sdk.auth, CODE);
    expect(sdk.applyActionCode).toHaveBeenCalledTimes(1);
  });

  test("an expired or used code comes back in words for the person, keeping Firebase's code", async () => {
    const fb = await real();
    sdk.verifyPasswordResetCode.mockRejectedValue({ code: "auth/expired-action-code", message: "Firebase: Error (auth/expired-action-code)." });
    await expect(fb.fbVerifyPasswordResetCode(CONFIG, CODE)).rejects.toMatchObject({ name: "Error", code: "auth/expired-action-code", message: EXPIRED.message });
    sdk.applyActionCode.mockRejectedValue({ code: "auth/invalid-action-code", message: "Firebase: Error (auth/invalid-action-code)." });
    await expect(fb.fbApplyActionCode(CONFIG, CODE)).rejects.toMatchObject({ name: "Error", code: "auth/invalid-action-code", message: USED.message });
    await waitFor(() => expect(sdk.applyActionCode).toHaveBeenCalledTimes(1));
  });
});
