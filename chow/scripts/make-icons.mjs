// Renders the home-screen icons from public/favicon.svg (Simmer's face) with rsvg-convert (librsvg), which the
// manifest (app/manifest.ts) and layout (app/layout.tsx) point at. Run once after changing the icon:
//   node scripts/make-icons.mjs
// Each is Simmer on the app's light background, since iOS paints transparency black and the maskable icon must fill
// its square; the maskable one keeps Simmer inside the inner 80% that every launcher shape shows.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const face = readFileSync(path.join(root, "public/favicon.svg"), "utf8");
const viewBox = /viewBox="([^"]+)"/.exec(face)?.[1];
if (!viewBox) throw new Error("public/favicon.svg has no viewBox");
const inner = face.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const BACKGROUND = "#EEF2F5";

/** An SVG of `size` px: the background, with Simmer's face scaled to `fill` of it, centred. */
function compose(size, fill) {
  const side = Math.round(size * fill), offset = Math.round((size - side) / 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="${size}" height="${size}" fill="${BACKGROUND}"/>
<svg x="${offset}" y="${offset}" width="${side}" height="${side}" viewBox="${viewBox}">${inner}</svg>
</svg>`;
}

const out = path.join(root, "public/icons");
mkdirSync(out, { recursive: true });
const icons = [
  ["icon-192.png", 192, 0.84],
  ["icon-512.png", 512, 0.84],
  ["maskable-512.png", 512, 0.62],
  ["apple-touch-icon.png", 180, 0.8],
];
for (const [name, size, fill] of icons) {
  const svg = path.join(out, name.replace(/\.png$/, ".svg"));
  writeFileSync(svg, compose(size, fill));
  execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", path.join(out, name), svg]);
  execFileSync("rm", [svg]);
  console.log(`${name} ${size}×${size}`);
}
