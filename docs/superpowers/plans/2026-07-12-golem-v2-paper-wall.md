# golem v2 — paper wall Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reskin golem's frontend as "the paper wall" — true sticky notes on mesh-gradient walls with tape, stamps, scorch, and confetti — per `docs/superpowers/specs/2026-07-12-golem-v2-paper-wall-design.md`.

**Architecture:** Pure visual pass on the no-build ES-module frontend (`golem/public/`). One CSS rewrite carries the system; small structural JS edits add tape/mini-board/note-stack markup and route `run.finished` to the board for the confetti burst. Server, API, events, copy: untouched.

**Tech Stack:** Vanilla ES modules, hand-rolled `h()` DOM builder, CSS custom properties, `@property --spin`, vendored Patrick Hand woff2. Tests: `node --test` (behavior) + seeded demo server driven over raw CDP (visuals) per `golem/.claude/skills/verify`.

## Global Constraints

- Zero dependencies, no build step, no CDN requests (spec: "no framework, no build step").
- No new endpoints or SSE events; no drag/perms/runner changes; copy and lexicon untouched.
- Papers: butter `#FFD84D` · coral `#FF8A76` · mint `#6FE0AE` · sky `#6EC9FF` · plum `#332B4A`; ink `#2B2140`; fire `#FF5C1F→#FFB02E` is the only action/live color.
- Reduced motion: molten ring static, confetti skipped, squish/lifts off.
- Keyboard focus stays visible (3px fire ring); ink-on-paper contrast ≥ 4.5:1.

---

### Task 1: Board plumbing — confetti on cooled, tape lane heads, drop slots

**Files:**
- Modify: `golem/public/app.js:106-115` (startFeed routing)
- Modify: `golem/public/board.js` (boardLive, slipCard, laneColumn, attachPointer marker, composer add affordance)
- Test: `cd golem && npm test` (guards no behavior regressions; visuals verified in Task 6)

**Interfaces:**
- Consumes: `run.finished` SSE payload `{slipId, status: 'cooled'|'cracked'}` (from `runner/runner.js:38`), `live` registry `Map<slipId, {n, count, tick, buf}>`.
- Produces: `boardLive(name, data)` now also handles `'run.finished'`; registry entries gain `el` (the card element); `hash(str)` exported from board.js (Task 2 imports it). CSS classes consumed by Task 5: `.confetti`, `.tape`, `.drop-slot`, `.add-slot`.

- [ ] **Step 1: Route `run.finished` through boardLive in app.js**

Replace the body of the `openFeed` callback in `startFeed` so the finish event reaches the board before the 140ms refresh repaints it:

```js
state.feed = openFeed((name, data) => {
  if (name === 'hello') return;
  if (name === 'run.delta') { thread.delta(data); boardLive(name, data); return; }
  if (name === 'log.entry') { thread.entry(data); boardLive(name, data); return; }
  if (name === 'run.finished') boardLive(name, data); // confetti before the refresh repaints the card
  // structural change somewhere visible to me — refetch the current view
  scheduleRefresh();
});
```

- [ ] **Step 2: Confetti + finish handling in board.js**

Export `hash` (change `function hash` to `export function hash`). Above `boardLive`, add:

```js
const PAPERS = ['#ffd84d', '#ff8a76', '#6fe0ae', '#6ec9ff', '#332b4a'];

// a dozen paper squares pop off a card when its run cools
function confetti(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = el.getBoundingClientRect();
  for (let i = 0; i < 12; i++) {
    const piece = h('span.confetti', {
      style: `left:${rect.left + rect.width / 2}px;top:${rect.top + rect.height / 3}px;` +
        `background:${PAPERS[i % PAPERS.length]};` +
        `--fx:${(Math.random() - .5) * 260}px;--fy:${-50 - Math.random() * 170}px;` +
        `--fr:${(Math.random() - .5) * 640}deg;animation-delay:${i * 16}ms`,
    });
    document.body.append(piece);
    setTimeout(() => piece.remove(), 1200);
  }
}
```

In `boardLive`, first lines become:

```js
const reg = live.get(data.slipId);
if (!reg) return;
if (name === 'run.finished') {
  if (data.status === 'cooled' && reg.el) confetti(reg.el);
  return;
}
```

In `slipCard`, after `const card = h('article', …)` add `reg.el = card;` (and initialize `el: null` in the `reg` literal).

- [ ] **Step 3: Tape lane heads, ghost add slot, drop slot**

In `laneColumn`, wrap the title in tape and reclass the add button; the title keeps its behavior (dblclick rename) — only markup around it changes:

```js
h('div.lane-head', {},
  h('span.tape', {}, title),
  h('span.lane-count', {}, String(lane.slips.length)),
  isForeman() && h('button.lane-x', { /* unchanged */ }, '✕'),
),
```

Add affordance (same handler, new class, same copy):

```js
: (canWork() ? h('button.add-slot', {
    onclick: () => { state.composerLane = lane.id; render(); },
  }, '+ slip') : null),
```

In `attachPointer`, the marker becomes a slot preview: `const marker = h('div.drop-slot');` (identity checks in `indexAt` are unaffected).

- [ ] **Step 4: Run the behavior tests**

Run: `cd golem && npm test`
Expected: all pass (frontend edits can't break them; this catches accidental lib/ touches).

- [ ] **Step 5: Commit**

```bash
git add golem/public/app.js golem/public/board.js
git commit -m "feat(golem): v2 board plumbing — run.finished confetti, tape heads, drop slots"
```

### Task 2: Hall doors become mini-boards

**Files:**
- Modify: `golem/public/hall.js` (door band markup)

**Interfaces:**
- Consumes: `hash` from `./board.js` (Task 1); hall card shape `{id, name, members, slips, open, role}` from `GET /api/workshops`.
- Produces: `.mini-board > .mini-lane > .mini-slip.hue-N` markup consumed by Task 5 CSS.

- [ ] **Step 1: Add the mini-board and mount it in the band**

```js
import { wallOf, hash } from './board.js';

// three tiny lanes of tiny slips — the board, seen through its door
function miniBoard(card) {
  const seed = hash(card.id);
  return h('span.mini-board', { 'aria-hidden': 'true' },
    ...[0, 1, 2].map(c => {
      const n = Math.max(1, Math.min(4, Math.ceil(card.slips / 3) + (seed >> c) % 2));
      return h('span.mini-lane', {},
        ...Array.from({ length: n }, (_, i) =>
          h('span', { className: `mini-slip hue-${(seed + c * 7 + i * 3) % 5}` })));
    }));
}
```

Band becomes:

```js
h('div.door-band', {}, miniBoard(card), h('span.door-name', {}, card.name)),
```

- [ ] **Step 2: Commit**

```bash
git add golem/public/hall.js
git commit -m "feat(golem): v2 hall — doors carry a mini-board of the workshop"
```

### Task 3: Gate becomes a stack of notes

**Files:**
- Modify: `golem/public/gate.js` (wrapper markup only; form logic untouched)

**Interfaces:**
- Produces: `.gate-stack > (.gate-note.peek-a | .gate-note.peek-b | .gate-card > .gate-tape + …)` consumed by Task 5 CSS.

- [ ] **Step 1: Wrap the card in the stack**

```js
root.replaceChildren(h('div.gate', {},
  h('div.gate-stack', {},
    h('div.gate-note.peek-a', { 'aria-hidden': 'true' }),
    h('div.gate-note.peek-b', { 'aria-hidden': 'true' }),
    h('div.gate-card', {},
      h('span.gate-tape', { 'aria-hidden': 'true' }),
      wordmark(),
      h('p.gate-tagline', {}, 'write it a note. it does the work.'),
      form,
      flip,
    ),
  ),
));
```

- [ ] **Step 2: Commit**

```bash
git add golem/public/gate.js
git commit -m "feat(golem): v2 gate — sign-in on a taped stack of notes"
```

### Task 4: Thread head gets its tape; smoked topbar on boards

**Files:**
- Modify: `golem/public/thread.js` (buildHead)
- Modify: `golem/public/app.js` (topbar variant), `golem/public/board.js` (pass variant)

**Interfaces:**
- Produces: `topbar(middle, right, klass)` third optional param (string appended to header class); `.thread-tape` element consumed by Task 5 CSS.

- [ ] **Step 1: Tape on the thread head**

First child of the returned element in `buildHead`:

```js
return h('div', { className: `thread-head hue-${slip.hue}` },
  h('span.thread-tape', { 'aria-hidden': 'true' }),
  h('div.thread-head-row', { /* unchanged */ }),
  …
```

- [ ] **Step 2: Topbar variant**

`app.js`:

```js
export function topbar(middle = [], right = [], klass = '') {
  return h('header', { className: `topbar${klass ? ' ' + klass : ''}` }, …unchanged children…);
}
```

`board.js` `renderBoard`: `topbar([…], […], 'smoke')`.

- [ ] **Step 3: Commit**

```bash
git add golem/public/thread.js golem/public/app.js golem/public/board.js
git commit -m "feat(golem): v2 thread tape + smoked topbar over the wall"
```

### Task 5: The paper system — styles.css rewrite

**Files:**
- Modify: `golem/public/styles.css` (full rewrite, keep `@font-face` + `@property --spin`)

**Interfaces:**
- Consumes: every class the JS renders today plus Task 1–4 additions (`.confetti .tape .drop-slot .add-slot .mini-board .mini-lane .mini-slip .gate-stack .gate-note .gate-tape .thread-tape .topbar.smoke`).
- Produces: the entire v2 look. Key recipes (exact values in the spec's token table):

Mesh wall (one of five; each = base + 3–4 radial glows, then shared dot grid):

```css
.wall-0 { --wall:
  radial-gradient(58% 72% at 12% 8%, #ffd23f 0%, transparent 62%),
  radial-gradient(66% 80% at 88% 18%, #ff5c8a 0%, transparent 64%),
  radial-gradient(80% 90% at 50% 108%, #8b5cf6 0%, transparent 66%),
  linear-gradient(160deg, #ff7a59, #ff5c7a); }
.board::before { /* dot grid overlay */
  background-image: radial-gradient(rgba(255,255,255,.16) 1px, transparent 1.5px);
  background-size: 24px 24px;
}
```

The note (solid paper, glue strip, corner curl):

```css
.slip { background: var(--paper); border-radius: 3px; box-shadow: var(--shadow-card); }
.slip::before { /* glue strip */ content:""; position:absolute; inset:0 0 auto;
  height:22px; background:linear-gradient(rgba(255,255,255,.5), rgba(255,255,255,0)); }
.slip::after { /* corner curl */ content:""; position:absolute; right:2px; bottom:2px;
  width:34px; height:20px; background:rgba(43,33,64,.16);
  filter:blur(5px); transform:skewX(38deg) rotate(4deg); z-index:-1; }
```

Masking tape (lane heads, gate, thread) — translucent, torn ends:

```css
.tape { font-family:var(--hand); background:rgba(255,251,235,.78);
  padding:4px 18px; transform:rotate(-1.6deg);
  clip-path:polygon(2% 0,98% 4%,100% 30%,98% 96%,94% 100%,4% 98%,0 82%,1% 22%);
  box-shadow:0 2px 6px rgba(43,33,64,.18); }
```

Rubber stamps for cooled/cracked (replaces pills):

```css
.slip-state.cooled, .slip-state.cracked { border:2px solid currentColor;
  border-radius:4px; transform:rotate(-6deg); background:transparent;
  letter-spacing:.14em; mix-blend-mode:multiply;
  mask-image:url("data:image/svg+xml,…feTurbulence roughen…"); }
```

Firing scorch (added to the existing molten ring + kiln glass):

```css
.slip.firing { box-shadow: inset 0 0 18px 2px rgba(120,44,4,.38),
  0 10px 30px -6px rgba(255,92,31,.55), var(--shadow-card); }
```

Confetti:

```css
.confetti { position:fixed; z-index:90; width:10px; height:10px; pointer-events:none;
  animation:pop .95s cubic-bezier(.16,.8,.3,1) forwards; }
@keyframes pop { 20% { opacity:1 } 100% {
  transform:translate(var(--fx), var(--fy)) rotate(var(--fr)); opacity:0 } }
```

Also per spec: tracing-paper lanes (lighter frost, tape overlapping top edge via negative margin), dashed `.drop-slot`/`.add-slot` ghost notes, `.mini-board` squares, `.gate-stack` peeking notes, `.topbar.smoke` dark glass, thread scraps (ragged `clip-path` on whisper bodies), stamped result note, squishy `:active` on buttons, `prefers-reduced-motion` block last so it wins.

- [ ] **Step 1: Rewrite styles.css section by section** (tokens → walls → widgets → gate → topbar → hall → board → notes → kiln → thread → drawer → responsive → reduced-motion)
- [ ] **Step 2: Sanity-load** — `node -e 'http server'` or Task 6 harness; check no 404s, fonts load, board renders.
- [ ] **Step 3: Commit**

```bash
git add golem/public/styles.css
git commit -m "feat(golem): v2 paper system — mesh walls, true stickies, tape, stamps, scorch"
```

### Task 6: End-to-end verify, screenshot iteration, README, final commit

**Files:**
- Test: seeded demo server + CDP per `golem/.claude/skills/verify/SKILL.md`
- Modify: `golem/README.md` (frontend design-notes paragraph)

**Interfaces:**
- Consumes: verify skill recipe (port 4823, mira/theo/pax seed, `[slow]` slip for a persistent `firing` card).

- [ ] **Step 1: `cd golem && npm test`** — Expected: all pass.
- [ ] **Step 2: Launch seeded server + headless chromium; screenshot** gate, hall, board with firing/queued/cooled/cracked notes, open thread with whisper + result, composer open. Expected: matches spec; iterate CSS until it looks genuinely dope (multiple rounds allowed).
- [ ] **Step 3: Probe interactions over CDP** — click note opens log; drag note across lanes lands (drop slot visible in motion path screenshots); fire → kiln window ticks; cooled → confetti frames captured.
- [ ] **Step 4: Reduced-motion + 640px-wide passes** — emulate `prefers-reduced-motion` and a narrow viewport; ring static, confetti absent, lanes snap.
- [ ] **Step 5: README design-notes** — replace the "Frontend" bullet to describe the paper wall (mesh walls, true stickies, tape, stamps, kiln window, confetti) and point at the v2 spec.
- [ ] **Step 6: Final commit**

```bash
git add golem/README.md docs/superpowers/plans/2026-07-12-golem-v2-paper-wall.md
git commit -m "feat(golem): v2 — the paper wall"
```

## Self-Review

- **Spec coverage:** tokens/walls/type → T5; note anatomy → T5; signature (ring+scorch+kiln glass+confetti+routing) → T1+T5; lanes/tape/add-slot/drop-slot → T1+T5; hall mini-boards → T2+T5; gate stack → T3+T5; smoked topbar + thread tape/scraps/stamps → T4+T5; plumbing table → T1; out-of-scope respected (no endpoint/copy changes). No gaps.
- **Placeholder scan:** the stamp mask `url(…roughen…)` is elided — acceptable: executor designs the final mask in T5 with screenshots; everything else is concrete. CSS body intentionally lives in T5 execution, not duplicated here (planner = executor, same session).
- **Type consistency:** `hash` export (T1) matches T2 import; `topbar(middle, right, klass)` (T4) matches `renderBoard` call; `reg.el` set in T1 Step 2 matches its use in `boardLive`; `data.status` matches runner payload.
