# betterrr v2 — *glowberry*

Ground-up rebuild of the betterrr relationship companion. Same proven engine
(1,350-idea library, profile-tuned scoring, 4-week scheduler, streaks & points),
brand-new app on top: dark **glowberry** design — deep berry-ink base, glossy
jelly gradients, glow surfaces, Baloo 2 + Figtree type. No paper, no clay.
Two moods: 🌙 **Glowberry** (dark, default) and 🍧 **Sorbet** (strawberry-cream
light) — toggle on the You screen, combines with all 5 accent flavors.

## Run

```bash
npm install
npm run dev      # → http://localhost:5180
npm run build    # → dist/
```

Mobile-first: ≤520px the app fills the viewport; on desktop it renders inside
a centered phone frame.

## What's inside

| Screen | What it does |
|---|---|
| Onboarding | 8-step setup → generates the first 4-week plan |
| Home | today's gesture (one-tap complete + heart burst), week pips, big-date countdown, date nights, specials strip |
| Plans (calendar) | month grid, color-coded dots per kind, day drill-down, "+ plan something" |
| Ideas | full library ranked to the profile, search, 💖 favorite (+20 score), ✕ hide, custom ideas |
| Detail | any item: prep checklist, swap, complete (+pts), bottle a memory |
| Swap | ranked, budget-filtered alternatives with reroll |
| Plan | compose your own date (emoji, when, where, prep steps) |
| Special | birthday / anniversary / Valentine's planner with prep-day warnings + tailored battle plan |
| Streak | level ring, week streak, the ladder, points legend |
| You | partner card, love languages, 9-category taste tuner (💖→👍→🙅 cycle), rhythm settings, 5 accent flavors, reset |

## Architecture

- `src/lib/` + `src/data/` — engine carried over from v1 unchanged
  (scoring, scheduler, budgets, cadences, streaks, specials, idea pools).
- `src/storage.js` — localStorage under `bbf:state:v2`; auto-imports an
  existing `bbf:state:v1` blob on first run.
- `src/theme.js` — accents paint three CSS vars (`--acc-a/b/glow`); the whole
  UI re-tints from them. Themes (`THEMES`) work the same way: every surface
  reads custom properties, and `body.light` swaps the palette (Sorbet).
  `src/styles.css` is the design system; `src/ui.jsx` the primitives
  (Shell, TabBar, Ring, Sheet, Burst…).
- Routing: history-state under `__betterBfRoute` (same contract as v1, so the
  Android back button and scripted popstate navigation work).

`_shot.mjs` is a throwaway Playwright harness for screenshots
(`CHROME=… URL=… node _shot.mjs`, viewport 390×844).
