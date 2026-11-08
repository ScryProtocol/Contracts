import type { MetadataRoute } from "next";
import { withBase } from "./lib/base-path";

// Served at /chow/manifest.webmanifest and linked from every page, so phones offer "Add to home screen" and open the
// app in its own window. The icons come from scripts/make-icons.mjs; the colours are the app's light background.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "chow · Dinner together",
    short_name: "chow",
    description: "A little dinner group. Cook, share, and eat together.",
    start_url: withBase("/"),
    scope: withBase("/"),
    display: "standalone",
    orientation: "portrait",
    background_color: "#EEF2F5",
    theme_color: "#EEF2F5",
    icons: [
      { src: withBase("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      { src: withBase("/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
      { src: withBase("/icons/maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
