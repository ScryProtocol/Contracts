import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// The map stands in for itself: Leaflet has no place in jsdom, and nothing here is about it.
vi.mock("../../app/components/hotspot-map", () => ({ default: () => <div data-testid="map" /> }));
import Discovery from "../../app/components/discovery";
import { Landing } from "../../app/components/landing";
import { deviceStorage, readPlace, savePlace } from "../../app/lib/discover";
import type { Bootstrap } from "../../app/lib/types";

// A browser that refuses this site's storage (site data blocked, some private windows) throws as soon as
// `localStorage` is so much as read. The welcome page and the map still open, on London, and remember nothing.

const data: Bootstrap = { user: null, auth: {}, profile: null, listings: [], groups: [], inviteGroup: null };
const original = Object.getOwnPropertyDescriptor(window, "localStorage")!;
const block = () => Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });

beforeEach(() => localStorage.clear());
afterEach(() => Object.defineProperty(window, "localStorage", original));

describe("with this site's storage refused", () => {
  test("there is none to use, and the place the map was taken to is neither read nor kept, without a throw", () => {
    block();
    expect(() => localStorage).toThrow();
    expect(deviceStorage()).toBeUndefined();
    expect(readPlace(deviceStorage())).toBeNull();
    expect(() => savePlace(deviceStorage(), { label: "Peckham", lat: 51.47, lng: -0.07 })).not.toThrow();
  });

  test("the welcome page opens", () => {
    block();
    render(<Landing data={data} onFind={vi.fn()} onSignIn={vi.fn()} onCreate={vi.fn()} onOpenListing={vi.fn()} onInviteCode={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Cook one night. Eat all week." })).toBeTruthy();
  });

  test("the map opens", () => {
    block();
    render(<Discovery data={data} selectedId={null} onOpen={vi.fn()} onCreate={vi.fn()} onProfile={vi.fn()} onSignIn={vi.fn()} onInviteCode={vi.fn()} />);
    expect(screen.getByTestId("map")).toBeTruthy();
  });
});

test("with storage to use, the place the map was taken to is kept and read back", () => {
  expect(deviceStorage()).toBe(localStorage);
  savePlace(deviceStorage(), { label: "Peckham", lat: 51.47, lng: -0.07 });
  expect(readPlace(deviceStorage())).toEqual({ label: "Peckham", lat: 51.47, lng: -0.07 });
});
