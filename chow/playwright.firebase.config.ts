import { defineConfig } from "@playwright/test";

// The sign-in sheet in a real browser where Firebase keeps the passwords: Firebase's own SDK, talking to the stand-in
// that scripts/firebase-tests.mjs starts (tests/firebase/stub.mjs), against the Worker it starts on CHOW_PORT. Run
// through `npm run test:firebase`, which sets both; never against the real Firebase.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "firebase.spec.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${process.env.CHOW_PORT || "5175"}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/`,
    trace: "retain-on-failure",
    ...(process.env.CHOW_CHROME ? { launchOptions: { executablePath: process.env.CHOW_CHROME } } : {}),
  },
});
