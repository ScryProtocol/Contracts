import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Component tests for the sheets that carry the most logic (tests/components): React Testing Library in jsdom, the
// rules themselves imported as they are. Separate from vite.config.ts, which builds the Worker; `npm run
// test:components` runs these, `npm test` the rules' own node:test suite.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/components/**/*.test.tsx"],
    setupFiles: ["tests/components/setup.ts"],
    css: false,
  },
});
