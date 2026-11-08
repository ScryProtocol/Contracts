import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// jsdom has no media queries or size observers; the screens only ask, never depend on the answer.
if (typeof window !== "undefined") {
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}
afterEach(cleanup);
