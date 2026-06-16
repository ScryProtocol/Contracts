# betterrr 🍬

A thoughtful companion for being a better partner. Same proven engine as
v1/v2 (scoring, 4-week scheduler, streaks, specials, 1,350 ideas, AI month
planner), wrapped in the **Strawberry Milk** design.

## The design

One milky background for the whole app; cards are white clouds on a soft
candy lip. Each tab keeps a pastel accent set (tile beds, dots, blob tints),
and everything bold — the hero card, primary buttons, the active dock pill,
the selected calendar day — paints in one **bright accent** the user picks on
the You tab (6 inks). A **candy set** picker re-flavors the whole app (6
palettes: gumdrop, cotton candy, sunset, lagoon, matcha, taffy, moonmilk).
Buddy, a blinking cream blob, hosts onboarding, loading, and empty states.

The modern layer:

- **Hand-drawn SVG icon set** (`src/icons.jsx`) for all chrome — dock tabs,
  back buttons, chips, actions. Emoji is reserved for content (idea icons,
  specials, palette jars).
- **Screen transitions** via the View Transitions API — pushes rise in, pops
  settle back, tab hops fade through; instant fallback when unsupported or
  reduced-motion.
- **Glass dock** (backdrop blur + a sliding ink pill), milk fade under it,
  safe-area aware.
- **Sliding-thumb segmented controls**, snap-scrolling strips, toast
  notifications with undo for completions, installable PWA manifest.

Type: **Lilita One** (display) + **M PLUS Rounded 1c** (body).

## Run

```bash
npm install
npm run dev     # → http://localhost:5190
```

State lives in localStorage under `bbf:state:v3` (auto-imports `v2`/`v1`
state if present). Routing keeps the `__betterBfRoute` popstate contract, so
scripted navigation works:

```js
history.pushState({ __betterBfRoute: { screen: 'streaks', args: {}, depth: 1 } }, '', location.href);
dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
```

`_shot.mjs` is a playwright-core harness that seeds a demo profile and
screenshots every screen into `/tmp/v3shots` (`npm i -D --no-save
playwright-core` first; pass `CHROME=` if your chromium lives elsewhere).
