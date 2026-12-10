import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";

// What touches the browser (its permission, the service worker, the push service) is stood in for; how far the
// offer has got on this device is the real thing, in jsdom's storage.
vi.mock("../../app/lib/push-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app/lib/push-client")>()),
  readPush: vi.fn(),
  turnOnPush: vi.fn(),
  turnOffPush: vi.fn(),
  testPush: vi.fn(),
}));
import { readPush, testPush, turnOffPush, turnOnPush } from "../../app/lib/push-client";
import type { PushState } from "../../app/lib/push-state";
import { PushOffer, PushSwitch } from "../../app/components/push";
import { ToastProvider } from "../../app/components/ui";

const KEY = "BKey";
const toast = vi.fn();
const renderIn = (ui: ReactElement) => render(<ToastProvider value={toast}>{ui}</ToastProvider>);
const standing = (state: PushState) => vi.mocked(readPush).mockResolvedValue(state);
/** Lets the state read land, for the cases where nothing shows. */
const settle = async () => { await waitFor(() => expect(readPush).toHaveBeenCalled()); await act(async () => {}); };
const asked = () => localStorage.getItem("chow.push.asked");
const switchRow = () => screen.findByRole("switch", { name: /Notifications on this device/ }) as Promise<HTMLInputElement>;

beforeEach(() => {
  vi.mocked(readPush).mockReset();
  vi.mocked(turnOnPush).mockReset();
  vi.mocked(turnOffPush).mockReset();
  vi.mocked(testPush).mockReset();
  toast.mockReset();
  localStorage.clear();
});

describe("the switch in the household sheet", () => {
  test("each state says where this device stands, and only on and off can be switched", async () => {
    const said: [PushState, RegExp | null, boolean, boolean][] = [
      ["on", /On for this device\./, true, false],
      ["off", null, false, false],
      ["blocked", /This browser is blocking chow’s notifications\. Allow them in its site settings\./, false, true],
      ["ios-install", /Notifications need chow on your home screen\. Tap Share, then Add to Home Screen/, false, true],
      ["unsupported", /This browser can’t show notifications\./, false, true],
    ];
    for (const [state, sentence, checked, disabled] of said) {
      standing(state);
      const { unmount } = renderIn(<PushSwitch pushKey={KEY} />);
      const input = await switchRow();
      expect(input.checked, state).toBe(checked);
      expect(input.disabled, state).toBe(disabled);
      expect(screen.getByText(/Bookings, asks, nudges and new messages\./)).toBeTruthy();
      if (sentence) expect(screen.getByText(sentence), state).toBeTruthy();
      expect(!!screen.queryByRole("button", { name: "Send a test" }), state).toBe(state === "on");
      unmount();
    }
  });

  test("not shown at all where the deployment sends no notifications", async () => {
    standing("hidden");
    const { container } = renderIn(<PushSwitch />);
    await settle();
    expect(container.innerHTML).toBe("");
  });

  test("turning it on asks the browser, then says so; and that counts as the offer answered", async () => {
    standing("off");
    let answer: (v: "on") => void = () => {};
    vi.mocked(turnOnPush).mockReturnValue(new Promise((r) => { answer = r; }));
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await switchRow());
    expect(turnOnPush).toHaveBeenCalledWith(KEY);
    expect(await screen.findByText("Turning on…")).toBeTruthy();
    expect((await switchRow()).disabled).toBe(true);
    await act(async () => answer("on"));
    expect(await screen.findByText(/On for this device\./)).toBeTruthy();
    expect((await switchRow()).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Send a test" })).toBeTruthy();
    expect(asked()).toBe("done");
  });

  test("a failure puts the sentence in the row and the switch back", async () => {
    standing("off");
    vi.mocked(turnOnPush).mockRejectedValue(new Error("That browser’s notifications aren’t ones chow can send to."));
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await switchRow());
    expect(await screen.findByText("That browser’s notifications aren’t ones chow can send to.")).toBeTruthy();
    expect((await switchRow()).checked).toBe(false);
    expect((await switchRow()).disabled).toBe(false);
    // A failure of the browser's own (not chow's words) gets chow's.
    vi.mocked(turnOnPush).mockRejectedValue(new DOMException("Registration failed", "AbortError"));
    fireEvent.click(await switchRow());
    expect(await screen.findByText("Couldn’t turn notifications on. Please try again.")).toBeTruthy();
  });

  test("refused in the browser's own question: the row reads the state again, blocked now", async () => {
    standing("off");
    vi.mocked(turnOnPush).mockImplementation(async () => { standing("blocked"); return "refused"; });
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await switchRow());
    expect(await screen.findByText(/This browser is blocking chow’s notifications/)).toBeTruthy();
    expect((await switchRow()).disabled).toBe(true);
  });

  test("turning it off", async () => {
    standing("on");
    vi.mocked(turnOffPush).mockResolvedValue();
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await switchRow());
    expect(await screen.findByText("Off for this device.")).toBeTruthy();
    expect(turnOffPush).toHaveBeenCalledTimes(1);
    expect((await switchRow()).checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Send a test" })).toBeNull();
  });

  test("turning it off when chow couldn't be told: the switch stays on, and says why", async () => {
    standing("on");
    vi.mocked(turnOffPush).mockRejectedValue(new Error("Chow couldn’t change notifications just now. Please try again."));
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await switchRow());
    expect(await screen.findByText("Chow couldn’t change notifications just now. Please try again.")).toBeTruthy();
    expect((await switchRow()).checked).toBe(true);
    expect((await switchRow()).disabled).toBe(false);
    expect(screen.queryByText("Off for this device.")).toBeNull();
    // Where this device stands is read again, not assumed.
    await waitFor(() => expect(readPush).toHaveBeenCalledTimes(2));
    // A failure of the browser's own gets chow's words.
    vi.mocked(turnOffPush).mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(await switchRow());
    expect(await screen.findByText("Couldn’t turn notifications off. Please try again.")).toBeTruthy();
    expect((await switchRow()).checked).toBe(true);
  });

  test("a test: sent, or lapsed, which turns the switch off with the server's sentence", async () => {
    standing("on");
    vi.mocked(testPush).mockResolvedValueOnce();
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText("Test sent.")).toBeTruthy();
    vi.mocked(testPush).mockRejectedValueOnce(Object.assign(new Error("This device’s notifications had lapsed. Turn them on again."), { status: 410, gone: true }));
    fireEvent.click(screen.getByRole("button", { name: "Send a test" }));
    expect(await screen.findByText("This device’s notifications had lapsed. Turn them on again.")).toBeTruthy();
    expect((await switchRow()).checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Send a test" })).toBeNull();
  });

  test("a test that didn't get through keeps the switch on", async () => {
    standing("on");
    vi.mocked(testPush).mockRejectedValueOnce(Object.assign(new Error("That didn’t get through. Please try again."), { status: 502 }));
    renderIn(<PushSwitch pushKey={KEY} />);
    fireEvent.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText("That didn’t get through. Please try again.")).toBeTruthy();
    expect((await switchRow()).checked).toBe(true);
  });
});

describe("the offer above the group screen", () => {
  const offer = (more: { onCalendar?: () => void; onClose?: () => void } = {}) => {
    const onCalendar = more.onCalendar ?? vi.fn(), onClose = more.onClose ?? vi.fn();
    renderIn(<PushOffer pushKey={KEY} onCalendar={onCalendar} onClose={onClose} />);
    return { onCalendar, onClose };
  };

  test("off: the card, both buttons and the calendar link", async () => {
    standing("off");
    const { onCalendar, onClose } = offer();
    expect(await screen.findByText("Want to hear when dinner needs you?")).toBeTruthy();
    expect(screen.getByText(/Bookings, asks, nudges and new messages\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Every dinner in your calendar" }));
    expect(onCalendar).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(turnOnPush).not.toHaveBeenCalled();
  });

  test("“Not now” puts it away for good", async () => {
    standing("off");
    const { onClose } = offer();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(asked()).toBe("done");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(turnOnPush).not.toHaveBeenCalled();
  });

  test("turned on: a toast, and the card goes", async () => {
    standing("off");
    vi.mocked(turnOnPush).mockResolvedValue("on");
    const { onClose } = offer();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(turnOnPush).toHaveBeenCalledWith(KEY);
    expect(toast).toHaveBeenCalledWith("Notifications are on for this device.");
    expect(asked()).toBe("done");
  });

  test("refused in the browser's question: the card goes and nothing more is said", async () => {
    standing("off");
    vi.mocked(turnOnPush).mockResolvedValue("refused");
    const { onClose } = offer();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(toast).not.toHaveBeenCalled();
    expect(asked()).toBe("done");
  });

  test("a failure says so beside the button, and the card stays", async () => {
    standing("off");
    vi.mocked(turnOnPush).mockRejectedValue(new TypeError("Failed to fetch"));
    const { onClose } = offer();
    fireEvent.click(await screen.findByRole("button", { name: "Turn on notifications" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn’t turn notifications on. Please try again.");
    expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(asked()).toBe(null);
  });

  test("an iPhone outside the home screen is told to go there first, once", async () => {
    standing("ios-install");
    const { onClose } = offer();
    expect(await screen.findByText("Notifications need chow on your home screen.")).toBeTruthy();
    expect(screen.getByText(/Tap Share, then Add to Home Screen, and open chow from there\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on notifications" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(asked()).toBe("install");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("told already, Safari shows nothing more; opened from the home screen, the offer comes, once", async () => {
    localStorage.setItem("chow.push.asked", "install");
    standing("ios-install");
    const first = render(<PushOffer pushKey={KEY} onCalendar={vi.fn()} onClose={vi.fn()} />);
    await settle();
    expect(first.container.innerHTML).toBe("");
    first.unmount();
    standing("off");
    offer();
    expect(await screen.findByText("Want to hear when dinner needs you?")).toBeTruthy();
    expect(asked()).toBe("done");
  });

  test("nothing for blocked, unsupported, hidden or on", async () => {
    for (const state of ["blocked", "unsupported", "hidden", "on"] as const) {
      vi.mocked(readPush).mockReset();
      standing(state);
      const { container, unmount } = render(<PushOffer pushKey={KEY} onCalendar={vi.fn()} onClose={vi.fn()} />);
      await settle();
      expect(container.innerHTML, state).toBe("");
      unmount();
    }
  });
});
