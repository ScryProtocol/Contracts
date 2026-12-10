import { defineConfig } from "@playwright/test";

// One smoke flow through the real app in a real browser (tests/e2e), against the built Worker on the test port
// (npm run start:test), as CI runs it after the HTTP integration suite. CHOW_CHROME points at a Chromium of your own
// where Playwright's can't be downloaded; CHOW_PORT picks the port, as tests/local-http.mjs does.
export default defineConfig({
  testDir: "tests/e2e",
  // Sign-in by Firebase needs its stand-in and a Worker set up for it: npm run test:firebase (playwright.firebase.config.ts).
  testIgnore: "firebase.spec.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${process.env.CHOW_PORT || "5174"}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/`,
    trace: "retain-on-failure",
    ...(process.env.CHOW_CHROME ? { launchOptions: { executablePath: process.env.CHOW_CHROME } } : {}),
  },
});
