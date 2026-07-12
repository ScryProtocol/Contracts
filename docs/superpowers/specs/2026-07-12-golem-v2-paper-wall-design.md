# golem v2 — the paper wall

2026-07-12 · brief: "make golem v2, look way better, like trello, colorful,
fun, modern, sticky notes. really custom. make it dope."

v1 (glaze studio, `4192ce9`) painted slips as glazed ceramic chips. v2 goes
where the legend points: a slip is **a piece of paper** you feed the golem.
Everything on screen becomes desk-craft real — paper, tape, ink stamps,
scorch — on vivid modern walls. Same bones, same lexicon, zero behavior or
API changes.

## Tokens

- **Papers** (solid fills, not borders): butter `#FFD84D` · coral `#FF8A76`
  · mint `#6FE0AE` · sky `#6EC9FF` · plum `#332B4A` (white ink).
- **Ink**: `#2B2140` warm near-black; **fire** `#FF5C1F→#FFB02E` stays the
  only action/live color.
- **Walls**: the five workshops keep their names (sunset, lagoon, citrus,
  meadow, berry) but flat gradients become **mesh walls** — a base color
  with 3–4 layered radial glows — under a faint white **dot grid** and the
  existing plaster grain.
- **Type**: unchanged families, louder roles. Patrick Hand is everything
  written by hand (note text, tape titles, taglines, golem prose, whispers);
  mono stamp caps are everything stamped (labels, buttons, badges). No new
  fonts.

## The note (every slip)

A true sticky note: solid paper fill, 3px corners, hashed tilt, a lighter
**glue strip** across the top (::before), a **lifted corner curl** shadow at
the bottom right (::after), ink in Patrick Hand. Hover straightens and
lifts; buttons squish on press. Cooled/cracked pills become **rubber
stamps** — rotated, rough outline caps pressed into the paper.

## Signature: paper under fire

The kiln window stays the one bold thing, upgraded:

- a firing note keeps the rotating molten conic ring (`@property --spin`,
  border-box under transparent border; static ring fallback; off under
  reduced motion) **plus an edge-scorch vignette** — the paper visibly
  toasts while the golem works;
- the dark **kiln-glass slot** on the card still ticks the live thread
  (`run.delta` / `log.entry`), queued notes wait behind a striped ring;
- when a run finishes **cooled**, the card pops a ~12-piece **paper
  confetti** burst (the five papers, fixed-position, ~900ms, skipped under
  reduced motion). `run.finished` is routed to `boardLive` before the
  refresh so the burst lands on the live card.

## Custom details, everywhere the eye lands

- **Lanes**: tracing-paper sheets (lighter frost, straight edges) with the
  title on a strip of **masking tape** overlapping the sheet's top edge —
  torn ends, slight rotation, handwritten. "+ slip" becomes a dashed
  **ghost-note slot** (Trello's add-a-card affordance, papered).
- **Drag**: the drop marker becomes a dashed **drop slot** previewing where
  the note lands; the drag ghost keeps its big tilt.
- **Hall doors**: each door's wall band holds a **mini-board** — three tiny
  columns of tiny sticky squares (hues hashed from the workshop id, density
  from its slip count) — so a door literally shows the board behind it.
- **Gate**: the sign-in card is a **stack of notes** — form on a big tilted
  butter note held by tape, coral and sky corners peeking out behind.
- **Topbar**: smoked glass (dark, translucent) over board walls so the wall
  glows through; stays light frost in the hall. Magnet-tile wordmark stays.
- **Thread panel**: the head becomes the note itself (paper fill + tape);
  whispers are **torn paper scraps** (ragged edge, fire-tinted); tool calls
  stay mono chips; the result is a stamped note (cooled/cracked stamp).

## Plumbing (small, no API changes)

- `app.js`: route `run.finished` → `boardLive` (then the usual refresh).
- `board.js`: confetti on `run.finished` + `status === 'cooled'`; tape
  markup in lane heads; drop-slot class; ghost-note add button.
- `hall.js` mini-board doors · `gate.js` note stack · `thread.js` taped
  head. `styles.css` rewritten around the paper system.

## Out of scope

No framework, no build step, no new endpoints or events, no drag/perms/
runner changes, copy and lexicon untouched, `index.html` beyond theme-color
untouched.
