# Build a "dojo vs no dojo" benchmark website

You are an autonomous coding agent. Build a self-contained website that **demonstrates and benchmarks
the value of the `dojo` knowledge graph** using one concrete task: building real glassmorphism UI.
Work non-interactively; do not ask questions; make sensible decisions and proceed.

## Context: what dojo is
`dojo` is a local agent knowledge+skill graph, on PATH as `dojo` (fallback `node /workspaces/Contracts/dojo/bin/dojo.js`).
A node `frontend/glassmorphism` was just authored. Explore it before building:
- `dojo learn frontend/glassmorphism`        # the knowledge: the 5-ingredient recipe, materials, fallback, a11y
- `dojo run frontend/glassmorphism -- --demo` # generates a full standalone glass demo page (real glass CSS)
- `dojo run frontend/glassmorphism -- --help` # all flags (--components, --aurora, --scheme, --tint, --json)
- `dojo bench show frontend-glassmorphism/build-real-glass`  # the A/B benchmark task + its scoring rubric

The rubric's nine criteria (these are the benchmark dimensions): backdrop blur; **saturate()** (the
filter everyone forgets — without it glass goes dead grey); a translucent tinted fill; a **specular edge**
(masked gradient rim + inset highlight); a **backdrop worth refracting** (aurora/gradient/image behind);
**material tiers** (ultra-thin→thick); an **@supports fallback** to opaque surfaces; **prefers-reduced-transparency**
+ contrast; and the **-webkit-backdrop-filter** prefix.

## What to build
Create everything under a NEW directory: `/workspaces/Contracts/dojo-vs-nodojo/`. Do not modify anything
outside it. Do not run git or commit.

Build the SAME brief two ways — a glassmorphism surface for a media app: a floating glass navbar + a row
of 3 frosted content cards + one hero/now-playing panel, over a colorful backdrop.

1. `dojo-vs-nodojo/nodojo/index.html` — the **No-Dojo baseline**: build it the way a model does from memory
   WITHOUT consulting the dojo node. Be honest and realistic — this is the typical first attempt: a
   translucent white panel with `backdrop-filter: blur(...)` but **no `saturate()`**, **no `@supports`
   fallback**, **no `prefers-reduced-transparency`**, probably a default indigo/violet gradient, uniform
   radii. It should look plausible at a glance but flat and a little grey. Do NOT secretly fix it with
   dojo knowledge — the contrast is the whole point.
2. `dojo-vs-nodojo/withdojo/index.html` — the **With-Dojo version**: actually run
   `dojo run frontend/glassmorphism -- --demo` (and/or `--components --aurora`) and follow
   `dojo learn frontend/glassmorphism`. Use the generated CSS: blur **and** saturate, the masked specular
   edge, the animated aurora ground, the material tiers, the `@supports` fallback, and the
   `prefers-reduced-transparency` pass. Make it genuinely beautiful and polished.
3. `dojo-vs-nodojo/index.html` — the **bench site** itself. It must:
   - Have a strong hero explaining the experiment: same brief, with vs without the dojo node.
   - Show both versions **side by side in `<iframe>`s** (responsive: stack on mobile), each labeled.
   - Include a **scorecard table**: the 9 rubric dimensions as rows; two columns (No Dojo / With Dojo)
     with ✓/✗ per dimension based on what each implementation actually does; a weighted total score for
     each (use the rubric weights from `dojo bench show ...`) and the resulting **lift**. The scores must
     honestly reflect the two builds you produced.
   - Dogfood the dojo glass: style the bench site itself with the generated glass system so the page is
     itself an example of the With-Dojo result.
   - Be self-contained and open correctly via `file://` (no external network deps; self-host or inline CSS;
     web fonts via a `<link>` are fine but it must look right offline too).

## Quality bar + verification
- Responsive to mobile, visible keyboard focus, honors reduced-motion/reduced-transparency.
- After building, **verify visually**: render each page with the headless chromium already on disk and
  screenshot it, then inspect and fix anything that looks wrong. Use:
  `CHROME=/home/codespace/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome`
  `"$CHROME" --headless --no-sandbox --disable-gpu --hide-scrollbars --window-size=1440,900 --screenshot=OUT.png "file://PATH"`
  Take shots of all three pages (nodojo, withdojo, the bench index) and iterate until the With-Dojo side
  and the bench site look polished and the No-Dojo side looks visibly flatter/greyer.
- Run `dojo run frontend/design-review -- dojo-vs-nodojo/withdojo/index.html` and
  `dojo run frontend/design-review -- dojo-vs-nodojo/nodojo/index.html`; the no-dojo page should trip the
  glass tells (flat-glass / glass-no-fallback / no-reduced-transparency) and the with-dojo page should not.
  Mention the results on the bench site.
- Leave a short `dojo-vs-nodojo/README.md` describing what the benchmark shows and how it was generated.

Finish by printing a summary: the files created, the two screenshots' paths, the scorecard totals, and the
design-review results for each side.
