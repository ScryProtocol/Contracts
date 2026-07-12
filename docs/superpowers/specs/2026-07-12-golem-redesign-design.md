# golem visual redesign — the glaze studio at noon

2026-07-12 · brief: "make golem look way better, like trello, colorful, fun,
modern. let users see threads on prog. really custom. make it dope."

## Direction

Flip the frontend from "the kiln room at night" (charred umber, dim paper)
to **the glaze studio at noon**: the same kiln-and-clay world, fired bright.
Everything the golem story touches stays — slips, firing, whispers, cooled,
cracked — the light changes.

- **Walls**: each workshop hangs on one of five vivid gradient walls
  (sunset, lagoon, citrus, meadow, berry), hashed from its id, so a board is
  recognizable at a glance and its hall door wears the same band.
- **Lanes**: frosted porcelain panels (backdrop-blur) floating on the wall.
- **Slips**: dipped in five real glazes — butter, coral, celadon, sky, and a
  chalk (ink) slip for contrast — with a gloss sheen, kept per-card tilt,
  and fat rounded corners.
- **Type**: Patrick Hand (vendored woff2, OFL-1.1, no CDN) for anything a
  person or golem "wrote by hand" — slip text, lane titles, taglines,
  whispers, golem prose. Mono stamp caps stay for badges and buttons; the
  wordmark becomes five fridge-magnet letter tiles, one per glaze.
- **Fire**: the golem's ember survives as the single action color
  (#FF5C1F): feed buttons, firing states, focus rings, drop markers.

## Signature: the kiln window ("threads on prog")

A firing slip shows its thread on the board itself:

- a dark glass strip on the card where the golem's streamed tokens tick by
  live (SSE `run.delta`), tool calls and status lines replace the tick
  (`log.entry`), and whispers from the crew flash across;
- a slowly rotating molten conic ring around the card (`@property --spin`,
  painted `border-box` under a transparent border so layout never shifts;
  degrades to a static ring where unsupported; disabled under
  `prefers-reduced-motion`);
- queued slips get the same window in a "waiting" state with a striped ring.

Trello-style badges land on every card: author avatar (initial, glaze-toned
by name hash), 💬 thread size, 📎 artifact count. 💬 updates live as
entries stream in.

## Plumbing

- `lib/api.js`: `slipOut` gains `logCount` (size of the slip's firing log).
- `board.js`: exports `boardLive(name, data)` and keeps a module-level
  registry slipId → {tick el, count el}; rebuilt every render.
- `app.js`: routes `run.delta` / `log.entry` SSE events to both the thread
  panel and `boardLive` (deltas still never trigger re-renders).
- `public/fonts/`: patrick-hand-latin.woff2 + OFL notice, served locally.

## Out of scope

No framework, no build step, no new endpoints, no behavior changes to
drag/drop, permissions, or the runner. Copy and lexicon are untouched.
