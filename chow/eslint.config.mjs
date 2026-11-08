import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    // eslint-config-next's defaults, repeated because listing any replaces them.
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Build output and tool state.
    "dist/**",
    ".vinext/**",
    ".wrangler/**",
    ".sites-runtime/**",
    // Leaflet, vendored as released (public/vendor/leaflet.LICENSE).
    "public/vendor/**",
    // The v8 reference files and the invite card's build script.
    "reference/**",
  ]),
  {
    rules: {
      // The mascots are small SVGs served as they are; there is no image pipeline to hand them to.
      "@next/next/no-img-element": "off",
    },
  },
]);
