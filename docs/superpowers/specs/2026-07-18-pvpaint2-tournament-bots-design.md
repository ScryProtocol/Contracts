# PvPaint 2 — Tournament Bots You Can Play Against

**Date:** 2026-07-18 · **Status:** approved · **Scope:** `pvpaint2/flood.js`, new `pvpaint2/server/doodle.js`, README

## Problem

The flood (`npm run flood`) proves tournaments at scale, but it is a closed
show: a bot hosts its own room, configures it, and starts instantly. A human
can never sit at the wall. There is no way to *try* a Grand Tournament —
host it, paint in it, judge it — without rounding up 3–1,024 friends.

## Goal

One command fills **your** wall with bots so you can play a whole night
yourself: you host from the browser, bots take the remaining seats, you keep
the House Rules clipboard and the bell. Bots paint real little doodles (so
judging them is fun, not blank squares), judge their dealt stacks with
plausible wobble, and see the night through sudden-death to the ceremony.

## Non-goals

- No server or client changes (the WS protocol already supports everything).
- No bot reuse/persistence across runs; each run registers fresh users
  (exactly what the flood does today).
- No MMR concerns — tournaments never touch ratings by design.

## Approaches considered

1. **Join mode in `flood.js`** *(chosen)* — a `--code` flag flips the
   existing driver from "run a bot night" to "fill the human's room".
   Reuses register/connect/play machinery; zero server surface.
2. Server-side bots (a "add bots" button in House Rules) — best UX but
   touches kernel, client, and store, and bakes bots into a "no AI anywhere"
   product. Overkill for a try-it tool.
3. A separate `bots.js` script — duplicates ~150 lines of flood plumbing
   for no behavioural difference.

## Design

### Join mode

```bash
npm run dev                 # you, in the browser: Tape up a wall → code ABC123
npm run flood -- --code ABC123 --painters 7 --judges 2
```

- With `--code`, bots register (fresh users, painterly names), connect, and
  join that room during **gathering**: `--painters` via `tourney:join`,
  `--judges` via `tourney:judge`. Join-mode defaults: 7 painters, 2 judges;
  painters may be 0 (bots as jury only), total bots ≥ 1.
- Bots never send `tourney:create`, `tourney:config`, `tourney:start`, or
  `tourney:next`: the human owns the clipboard, the bell, and the pace
  (autopilot included). Any format × jury × pace works because bots only
  react to `tourney:state` — the existing `play()` loop already covers
  drawing, judging, sudden-death, byes, and walkovers.
- Human pacing means long silences: join-mode state waits allow 60 minutes
  (vs the bot night's 120 s) and a timeout exits with a friendly "bots
  headed home" note rather than FLOOD FAIL.
- If the join is rejected (bad code, night already started) the server's
  own error message is relayed and the run exits non-zero.
- Bot 0 narrates waves to the terminal as they land. On `champion` the
  epilogue prints the champion, fetches the archive, and prints top
  standings when the format has them (format read from the archive — it is
  the host's choice, not a flag). On `cancelled`, a clean exit.
- Running the command again adds more bots to the same wall.

### Doodles — `server/doodle.js`

Blank 1×1 submissions would make judging feel broken, so bots paint:

- `doodleDataUrl(seed) → "data:image/png;base64,..."` — a dependency-free
  PNG encoder (node:zlib deflate + hand-rolled CRC32; IHDR/IDAT/IEND,
  filter 0) over a ~256×192 RGBA raster.
- Seeded PRNG (mulberry32): warm paper tint, 3–6 thick wobbly strokes from
  the candy-gouache palette, a couple of splats with droplets. Same seed →
  same PNG; different seeds → visibly different walls.
- Flood submissions (both modes) use `doodleDataUrl(botIndex * 8191 + wave
  salt)` so every wave hangs new work. Payload ≈ a few KB, far under the
  server's 2.5M-char cap, and `data:image/png;base64,` satisfies `submit()`
  validation, so archives keep real pics.

### Bot names

`f3_x9k2p` looks wrong on a wall you're actually playing on. Bots draw from
a paint-flavoured pool — `Bristle_x9k2p`, `Ochre_x9k2p`, `Scribble_x9k2p` …
— cycling with a numeric tail past the pool (`Bristle2_x9k2p`). All names
fit `[A-Za-z0-9_]{3,20}`. Applies to both modes.

## Testing

- **Unit (`server/doodle.test.js`):** valid PNG signature and IHDR
  dimensions; IDAT inflates to exactly `(W*4+1)*H` bytes; deterministic per
  seed; distinct across seeds; data-url prefix and size satisfy the
  tournament `submit()` rules.
- **Live:** scripted "human host" (drives the same WS protocol from a
  scratch script: create → wait for seats → config → start → submit → rate)
  against `node server.js` while `npm run flood -- --code …` fills the
  room; night runs to a champion and the archive endpoint holds real pics.
  Plus a judges-only join (`--painters 0`), and one classic bot night as a
  regression.
- Existing suite (`npm test`) and `e2e-smoke.js` stay green.
