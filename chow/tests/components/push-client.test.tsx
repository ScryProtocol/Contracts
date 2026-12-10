import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { forgetPush, keepPushing, turnOffPush } from "../../app/lib/push-client";
import { b64url } from "../../app/lib/web-push";

// The browser's side of notifications (app/lib/push-client.ts), with the service worker's registration, the push
// subscription and chow's /api/push stood in for: turning them off says so only once chow has let go; signing out
// lets go here whatever chow says; and the quiet repair as the app loads tries again, after a failure, when the app
// comes back into view, into focus or online.

const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i));
const KEY = b64url(KEY_BYTES);
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/this-device";
const WISH = "chow.push";

const fetchMock = vi.fn<typeof fetch>();
const answer = (status: number, body: unknown = { ok: true }) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let sub: { endpoint: string; options: { applicationServerKey: ArrayBuffer }; unsubscribe: ReturnType<typeof vi.fn>; toJSON: () => unknown } | null;
let visible = true;
/** What chow was asked, in order: each POST /api/push's action. */
const asked = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).action as string);

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  visible = true;
  sub = {
    endpoint: ENDPOINT, options: { applicationServerKey: KEY_BYTES.buffer }, unsubscribe: vi.fn(async () => true),
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: KEY, auth: "AAAAAAAAAAAAAAAAAAAAAA" } }),
  };
  const registration = { active: {}, pushManager: { getSubscription: vi.fn(async () => sub), subscribe: vi.fn(async () => sub) } };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: vi.fn(async () => registration), register: vi.fn(async () => registration), ready: Promise.resolve(registration) },
  });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (visible ? "visible" : "hidden") });
  vi.stubGlobal("Notification", { permission: "granted", requestPermission: vi.fn(async () => "granted") });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(document, "visibilityState");
});

describe("turning them off, from the switch", () => {
  test("chow couldn't be told: it fails with chow's words, and this device still wants them (they'd still come)", async () => {
    localStorage.setItem(WISH, "on");
    fetchMock.mockResolvedValue(answer(503, { error: "Chow couldn’t change notifications just now. Please try again." }));
    await expect(turnOffPush()).rejects.toThrow("Chow couldn’t change notifications just now. Please try again.");
    expect(localStorage.getItem(WISH)).toBe("on");
    expect(sub!.unsubscribe).not.toHaveBeenCalled();
    // Not answering at all, the same.
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(turnOffPush()).rejects.toThrow("Failed to fetch");
    expect(localStorage.getItem(WISH)).toBe("on");
  });

  test("chow let go: it's off, even when the browser then fails to let go of its subscription", async () => {
    localStorage.setItem(WISH, "on");
    fetchMock.mockResolvedValue(answer(200));
    sub!.unsubscribe.mockRejectedValue(new DOMException("nope", "InvalidStateError"));
    await turnOffPush();
    expect(asked()).toEqual(["unsubscribe"]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).endpoint).toBe(ENDPOINT);
    expect(sub!.unsubscribe).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(WISH)).toBe("off");
  });

  test("with no subscription to let go of, it's simply off", async () => {
    localStorage.setItem(WISH, "on");
    sub = null;
    await turnOffPush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(WISH)).toBe("off");
  });
});

test("signing out lets go on this device whatever chow says, and never fails the sign-out", async () => {
  localStorage.setItem(WISH, "on");
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  await forgetPush();
  expect(localStorage.getItem(WISH)).toBe("off");
  expect(sub!.unsubscribe).toHaveBeenCalledTimes(1);
});

describe("keeping them going as the app shows", () => {
  test("a repair that failed is tried again on coming back into view, into focus or online, until one works", async () => {
    localStorage.setItem(WISH, "on");
    // chow holds none for this sign-in (`here` false), so the device subscribes afresh; chow isn't answering at first.
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const stop = keepPushing(KEY, false);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    // Hidden, nothing is tried.
    visible = false;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Back into view: again, and failing again.
    visible = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 0));
    // Online, and chow answers now: repaired.
    fetchMock.mockResolvedValue(answer(200));
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 0));
    expect(asked()).toEqual(["subscribe", "subscribe", "subscribe"]);
    expect(localStorage.getItem(WISH)).toBe("on");
    // Working now, focus asks nothing more.
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    stop();
  });

  test("once stopped (signed out, or the key changed), nothing more is tried", async () => {
    localStorage.setItem(WISH, "on");
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const stop = keepPushing(KEY, false);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    stop();
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a device that doesn't want them is left alone, and that isn't a failure to try again", async () => {
    const stop = keepPushing(KEY, false);
    await new Promise((r) => setTimeout(r, 0));
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
  });
});
