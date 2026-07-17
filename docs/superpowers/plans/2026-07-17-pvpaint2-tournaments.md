# PvPaint 2 Tournament Nights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Live code-joined single-elimination party tournaments (3–8 painters, everyone judges) with a painted bracket wall, sudden death, champion ceremony, archives, and profile trophies — per `docs/superpowers/specs/2026-07-17-pvpaint2-tournaments-design.md`.

**Architecture:** New dependency-injected engine `server/tourney.js` beside `game.js` (shares nothing stateful; reuses `mmr.js` scoring helpers and the pic store). Snapshot-driven WS protocol (`tourney:state` tailored per user on every transition; light deltas while drawing). Client adds a `TourneyScreen` phase machine + shared `BracketWall` (live and archive), reusing `DrawingCanvas` and an extracted `ScoreCards`.

**Tech Stack:** Node 20+ ESM, express, ws, node:test; React 18 + framer-motion + Tailwind-era hand CSS (`styles.css` house idiom).

## Global Constraints

- No MMR, ranked counters, leaderboards, or recent-feed changes from tournament play — ever.
- Working tree contains unrelated changes: every commit stages **explicit pvpaint2/docs paths only** (`git add pvpaint2/<file> ...`), never `-A`/`.`.
- Timers use injected `secMs` (ms per configured second; prod 1000, tests 1) mirroring `game.js`'s injected-duration style; all timeouts `.unref?.()`.
- Draw choices exactly `[45, 90, 180, 300]` seconds; judging `60s × duels, min 90s`; sudden death `45s`; finale flourish `×1.5` drawing time.
- Copy voice: kind, silly, studio-flavored ("free coat of varnish", "the paint gods decide", "SPLAT'D").
- Pic ids: `t-<tourneyId>-<duelId>` (+ `-sd` sudden). Must satisfy `SAFE_ID = /^[A-Za-z0-9-]{1,64}$/` and the prune regex `^(.+)-[AB]\.png$`.
- Tests: `npm test` runs `node --test server/*.test.js`; keep every existing test green.

## Locked contracts

### Engine factory

```js
// server/tourney.js
export const DRAW_CHOICES = [45, 90, 180, 300];
export const ROUND_NAMES = { 4: "First Splash", 2: "Semi-Final Smears", 1: "The Grand Finale" }; // by duel count
export function tourneyPicIds(summary) // -> string[] of every pic id (incl. -sd) for prune/evict
export function createTourney({ store, send, isBusy = () => false, now = Date.now,
  random = Math.random, savePics = null, secMs = 1000 })
// returns { create, join, judge, config, seat, start, next, leave,
//           submit, activity, rate, disconnect, identifySnapshot, inTourney, _room }
```

- `isBusy(userId)` — injected from `game.js` (`byUser` or friend room) — guards create/join/judge.
- `inTourney(userId)` → boolean; `server.js` guards `queue:join` / `friend:*` with it.
- All handlers are `(userId, args)` and reply through `send`; errors are `{ type: "tourney:error", message }`.

### Room / bracket state (in-memory)

```js
room = { code, tourneyId /* uuid8 */, phase: "gathering"|"drawing"|"judging"|"sudden"|"interlude"|"champion",
  hostId, createdSeq, config: { title: "Paint Night", drawSeconds: 90,
    promptMode: "surprise"|"theme"|"custom", theme: "everything", customPrompts: [], finaleFlourish: true },
  seats: Map<userId, { userId, role: "painter"|"judge", colorIndex, seq, connected: true, left: false }>,
  bracketSize: 4|8, rounds: [round]|null, roundIndex: -1, usedPrompts: Set, timers: {}, seqCounter }
round = { index, name, prompt: null|string, duels: [duel], endsAt: null, judgingEndsAt: null,
  suddenStage: null|"drawing"|"judging", suddenEndsAt: null }
duel = { id: `r${ri}d${di}`, a: slot|null, b: slot|null, bye: false, walkover: false,
  status: "pending"|"drawing"|"judging"|"done", ratings: Map<judgeId, rating>,
  scoreA: null, scoreB: null, winner: null, decidedBy: null /* scores|sudden|gods|walkover|bye */,
  pics: null, sudden: null /* { prompt, a: slot, b: slot, ratings: Map, pics: null } */ }
slot = { userId, image: null, submitted: false }
rating = { scoreA, scoreB, commentA, commentB }
```

Seeding: shuffle painters with injected `random` (Fisher–Yates), fill bracket slots in order
`[first slots of each duel..., then second slots...]` (i.e. painter k → duel `k % duelCount`,
side `k < duelCount ? "A" : "B"`), so byes never pair with byes. Bracket advancement: winner of
duel `d` in round `r` → round `r+1` duel `Math.floor(d/2)`, side `d % 2 ? "B" : "A"`.

### WS messages

Client→server: `tourney:create {}`, `tourney:join {code}`, `tourney:judge {code}`,
`tourney:config {patch}`, `tourney:seat {role}`, `tourney:start {}`, `tourney:next {}`,
`tourney:leave {}`, `tourney:submit {imageDataUrl}`, `tourney:activity {strokes}`,
`tourney:rate {duelId, scoreA, scoreB, commentA?, commentB?}`.

Server→client:

```js
{ type: "tourney:state", code, tourneyId, phase, youAreHost, yourSeat: {role, colorIndex},
  config, painterCount, roster: [{ username, colorIndex, seat, connected, host,
    alive /* painter not yet eliminated */, you }],
  bracketSize, roundIndex,
  rounds: null | [{ name, prompt /* null until round starts; sudden prompt when relevant */,
    duels: [{ id, a: {username, colorIndex}|null, b: ...|null, bye, walkover, status,
      submitted: {A, B}, scoreA, scoreB, winner, decidedBy, pics,
      sudden: null|{prompt, pics, scoreA, scoreB, submitted: {A,B}},
      jury: null | [{username, colorIndex, scoreA, scoreB, commentA, commentB}] /* resolved only */ }] }],
  endsAt, judgingEndsAt, suddenStage, suddenEndsAt,
  you: { duelId: null|string, side: null|"A"|"B", submitted, opponent: null|{username, colorIndex},
         judgeQueue: [duelId...] /* eligible & unrated, current round (or sudden) */ },
  champion: null|{username, colorIndex}, runnerUp: null|{username, colorIndex} }
{ type: "tourney:oppActivity", strokes } · { type: "tourney:oppSubmitted" }
{ type: "tourney:duelStatus", duelId, submitted: {A, B} } · { type: "tourney:error", message }
{ type: "tourney:cancelled", message }
```

Judging images: judges read `duel.pics` urls (written at drawing-complete) — no data-urls downstream.

### Store & REST

`createStore(filePath, { matchCap = 200, tourneyCap = 40, onEvict, onEvictTourney })`;
`EMPTY` gains `tourneys: []`; `migrateUser` adds `trophies: []`; new `addTourney(summary)`
(unshift + cap + `onEvictTourney(evicted)`). Trophy: `{ tourneyId, title, place: 1|2, size, endedAt }`.

Archive summary (persisted, newest-first):

```js
{ id, title, endedAt, size /* painters */, bracketSize,
  participants: [{ userId, username, colorIndex, seat }],
  champion: { userId, username, colorIndex }, runnerUp: { ... },
  rounds: [{ name, prompt, duels: [{ id, a: {userId, username, colorIndex}|null, b: ...,
    bye, walkover, scoreA, scoreB, winner, decidedBy, pics,
    sudden: null|{ prompt, pics, scoreA, scoreB },
    jury: [{ username, colorIndex, scoreA, scoreB, commentA, commentB }] }] }] }
```

REST: `GET /api/tourneys` → `{ tourneys: [{id, title, endedAt, size, champion: {username, colorIndex}, runnerUp}] }` (top 8);
`GET /api/tourneys/:id` → `{ tourney: <full archive> }` or 404. `profileFor` result gains `trophies`.

### Client files

- Create: `src/components/TourneyScreen.jsx` (phase machine: gathering / drawing / judging+sudden / interlude / champion), `src/components/BracketWall.jsx` (live + archive), `src/components/ScoreCards.jsx` (extracted score UI), `src/components/TourneyArchive.jsx` (fetch + wall).
- Modify: `src/App.jsx` (tourney state + deltas + screens `tourney`, `tourneyArchive`), `src/components/Lobby.jsx` (Tournament-night pool + Hall of Banners), `src/components/RatingPanel.jsx` (use ScoreCards), `src/components/DrawingCanvas.jsx` (optional `banner` eyebrow override prop), `src/components/ProfileScreen.jsx` (trophy shelf), `src/styles.css` (append tournament section), `src/components/paint.jsx` (add `TOURNEY_COLORS` 8-color cycle + `Stamp` splat'd sticker), `README.md`.

---

### Task 1: Prompt decks + store migration (tourneys, trophies)

**Files:** Modify `server/prompts.js`, `server/store.js`; Test `server/store.test.js`.

**Interfaces — Produces:** `DECKS = { everything, critters, snacks, spooky, dreamland, contraptions }` (each ≥12 prompts, `everything === PROMPTS`); store contract above.

- [ ] **1.1 Failing tests** in `store.test.js`:

```js
test("store migrates users to have trophies and data to have tourneys", () => { /* seed file without them; assert [] */ });
test("addTourney caps at tourneyCap and evicts oldest with callback", () => { /* cap 2, add 3, assert evicted id */ });
```

- [ ] **1.2** `node --test server/store.test.js` → new tests FAIL.
- [ ] **1.3** Implement store changes; add decks to `prompts.js` (silly-kind voice, 12+ each).
- [ ] **1.4** `npm test` → all PASS. **1.5 Commit** `feat(pvpaint2): prompt decks + store groundwork for tournaments`.

### Task 2: Engine — rooms, seats, config, host handoff

**Files:** Create `server/tourney.js`, `server/tourney.test.js` (harness mirrors `game.test.js`: message capture, `secMs: 1`, injected `random`, stub `savePics` returning `/pics/<id>-A.png` shape).

**Interfaces — Produces:** factory + `create/join/judge/seat/config/leave/disconnect/identifySnapshot/inTourney/_room`; `tourney:state` gathering snapshots.

- [ ] **2.1 Failing tests:** create → state(phase gathering, host, code); join by code (painter cap 8 → error 9th), judge cap 6; seat flip painter⇄judge (painter-full blocks flip in); `isBusy` and `inTourney` guards; config validation (title 3–40 trimmed, drawSeconds ∈ DRAW_CHOICES, theme ∈ DECKS, customPrompts ≤3 entries × 3–80 chars, promptMode enum, host-only, gathering-only); leave frees seat / host handoff to earliest `seq`; last leaver deletes room; disconnect marks `connected:false` + rebroadcast; identifySnapshot reconnects + resends state; `tourney:error` on bad code.
- [ ] **2.2** Run → FAIL. **2.3** Implement (room map, code gen reusing the friend-code alphabet/pattern, tailored snapshot builder). **2.4** `npm test` PASS. **2.5 Commit** `feat(pvpaint2): tournament rooms — seats, config, host handoff`.

### Task 3: Engine — start, seeding, byes, drawing, walkovers, pics

- [ ] **3.1 Failing tests:** start host-only, ≥3 painters; bracketSize 4 for 3–4 / 8 for 5–8; deterministic seeding with stubbed `random` (assert slot layout, no bye-vs-bye for sizes 3,5,6,7); bye duels pre-resolved `decidedBy:"bye"`; round names by duel count; shared round prompt hidden pre-start & custom list consumed in order (deck fills shortfall, no repeats via usedPrompts); painters get `you.duelId/opponent`, judges/byes get `judgeQueue: []` during drawing; submit validates PNG prefix + size + phase; `tourney:oppSubmitted`/`tourney:duelStatus`/`tourney:oppActivity` routing; all-submitted → pics saved per duel (stub records ids `t-<tid>-r0d0`) → phase judging; draw timer force-submits blanks; disconnected-at-start painter → walkover; finale flourish ×1.5 endsAt on final round only.
- [ ] **3.2** FAIL → **3.3** implement → **3.4** PASS → **3.5 Commit** `feat(pvpaint2): bracket seeding, drawing rounds, walkovers`.

### Task 4: Engine — judging, resolution, sudden death, interlude, next

- [ ] **4.1 Failing tests:** judging phase gives every non-duelist (judges + all painters + eliminated + byes) the duel in `judgeQueue`, never their own; `judgingEndsAt = max(90, 60×duels)×secMs`; rate validation (half-steps via `isValidScore`, dup reject, eligibility, unknown duelId); early-resolve when all connected eligibles rated everything; timer resolve with partial ratings; means via `matchScores` + jury cards revealed on resolve (names, colors, notes); unrated → `decidedBy:"gods"` with injected random; tie → sudden stage (45s redraw same pair, fresh deck prompt, own pics `-sd`, judged same eligibility, `min 90s` timer) → tie/unrated again → gods; winners advance into `r+1` slot mapping (`floor(d/2)`, side by parity); interlude phase after resolve; `next` host-only from interlude → next round drawing with walkover checks; mid-tournament leave = concede walkover next round.
- [ ] **4.2** FAIL → **4.3** implement → **4.4** PASS → **4.5 Commit** `feat(pvpaint2): everyone-judges scoring, sudden death, round advance`.

### Task 5: Engine — champion, archive, trophies, eviction

- [ ] **5.1 Failing tests:** final resolve → phase champion with `champion`/`runnerUp`; archive persisted to `store.data.tourneys[0]` matching the locked shape; trophies pushed (place 1/2, size = painter count); `tourneyPicIds` returns every duel + sudden id; store eviction removes pics via `onEvictTourney` wiring (test with fake pics.remove); champion-phase leave/disconnect drains room → deleted; no user MMR/matches fields touched anywhere (assert unchanged).
- [ ] **5.2** FAIL → **5.3** implement → **5.4** PASS → **5.5 Commit** `feat(pvpaint2): champion ceremony state, archives, trophies`.

### Task 6: Server wiring — game.isBusy, WS routes, REST, prune

**Files:** Modify `server/game.js` (+`isBusy` in return: `byUser.has(uid) || friendWaitByUser.has(uid)`), `server.js`, `server/profiles.js` (+`trophies` in `profileFor`), `server/profiles.test.js`, `server/game.test.js` (isBusy unit).

- [ ] **6.1** Failing tests: `game.isBusy` true in queue? (no — only match/friend-room), true in match & friend wait; profile carries trophies. **6.2** FAIL. **6.3** Wire `server.js`: construct tourney with `isBusy: game.isBusy`; cross-guard `queue:join`/`friend:*` when `tourney.inTourney(userId)` (reply matching error type); ws switch for all `tourney:*`; `ws close` → `tourney.disconnect`; identify → both snapshots; REST `/api/tourneys[/:id]`; boot prune keep-set includes `tourneyPicIds` of every stored tourney; store constructed with `onEvictTourney: (t) => tourneyPicIds(t).forEach(pics.remove)`. **6.4** `npm test` PASS + `node server.js` boots. **6.5 Commit** `feat(pvpaint2): tournament server wiring — routes, REST, pic pruning`.

### Task 7: Client plumbing + Lobby pool + ScoreCards extraction

**Files:** Modify `src/App.jsx`, `src/components/Lobby.jsx`, `src/components/RatingPanel.jsx`; Create `src/components/ScoreCards.jsx`; Modify `src/components/paint.jsx` (`TOURNEY_COLORS`, `Stamp`).

- [ ] **7.1** App: `tourney` snapshot state + `tourneyLive` deltas (reset per snapshot), handlers (`tourneyAction` mirroring `friendAction` connecting-state pattern; `tourney:error` → toast, back to lobby only while connecting), screens `tourney`/`tourneyArchive`. Lobby: third pool "Tournament night" (host + code join as painter/judge, shares code-input idiom) + Hall of Banners strip from `GET /api/tourneys` → opens archive. ScoreCards: extract RatingPanel's per-canvas frame+slider+note+submit into shared component consumed by RatingPanel (behavior identical: same classes, half-step sliders, seal button label). **7.2** `npm run build` clean; RatingPanel visually unchanged on `/shots.html` fixtures if present. **7.3 Commit** `feat(pvpaint2): tournament client plumbing, lobby pool, ScoreCards`.

### Task 8: TourneyScreen — gathering, drawing, judging, sudden

**Files:** Create `src/components/TourneyScreen.jsx`; Modify `src/components/DrawingCanvas.jsx` (optional `banner` prop only), `src/styles.css`.

- [ ] **8.1** Gathering: roster blobs color-coded (`TOURNEY_COLORS`), seat flip, host config card (title, time chips with names 45 "speed splat" / 90 "quick coat" / 180 "classic" / 300 "masterpiece", prompt source: surprise / deck picker / custom per-round inputs, flourish toggle), start bell disabled <3 painters with reason copy. Drawing: painters → `DrawingCanvas` (banner `"<round name> · tournament · MMR off"`, opponent w/ color chip, live `oppStrokes`/`oppSubmitted`); non-painters → wall-lite with per-duel status pills from `duelStatus`. Judging: serve `you.judgeQueue` one duel at a time through ScoreCards (anonymous "left/right", pics urls), drying-rack progress stack (rated/total), waiting state when queue empty. Sudden: spotlight variant (red double-drips, ⚡ sticker, only sudden duels active). **8.2** Build + manual 5-tab spot-check of gathering/drawing. **8.3 Commit** `feat(pvpaint2): tournament screen — gathering through judging`.

### Task 9: BracketWall + interlude + champion + archive + trophies

**Files:** Create `src/components/BracketWall.jsx`, `src/components/TourneyArchive.jsx`; Modify `src/components/TourneyScreen.jsx`, `src/components/ProfileScreen.jsx`, `src/styles.css`.

- [ ] **9.1** Wall: CSS-grid bracket (round columns, row-span slotting, border-elbow connectors painted per winner color + Drip at elbows), duel cards = two taped mini frames + VS splat, SPLAT'D `Stamp` on losers, "free coat 🎨" bye ribbons, walkover puddle note, jury card fans on resolved duels, framer-motion layout advance animation + splat burst on landing, champion easel column. Interlude: wall + host bell ("Ring the bell for <next round>") / waiting copy. Champion: podium (golden star Blobby, Rosette, splat-confetti rain, champion's full run row, runner-up), "the wall stays up" note + back-to-studio. Archive: `TourneyArchive` fetches `/api/tourneys/:id` → header + wall in `archive` mode (all resolved). Profile: trophy shelf (🏆 champion / 🥈 runner-up banners → archive). **9.2** Build + manual run of a full 4-painter tournament in 5 tabs. **9.3 Commit** `feat(pvpaint2): the bracket wall — interlude, ceremony, archives, trophies`.

### Task 10: E2E smoke + README + full verify

**Files:** Modify `e2e-smoke.js`, `README.md`.

- [ ] **10.1** Extend smoke: 4 painters + 1 judge tournament — create/config (custom title+prompts, 45s)/join/seat/start; both rounds: submit tiny PNGs, everyone rates via `tourney:rate`, host `tourney:next`; assert bracket advance, champion, trophies via `/api/users/:name`, `/api/tourneys` + `/api/tourneys/:id` shapes, and that painter/critic MMR never moved. **10.2** `npm test` all green; `node server.js` + `node e2e-smoke.js` PASS. **10.3** README: Tournament Nights section (rules, customization, local multi-tab recipe). **10.4** Live `npm run dev` run-through (verify skill). **10.5 Commit** `feat(pvpaint2): tournament e2e smoke + docs`.

## Self-review

- **Spec coverage:** rules/mechanic (T3–T5), customization (T2, T8), disconnects & handoff (T2–T4), architecture/protocol (T2–T6), REST+profiles (T6, T9), client screens & wall (T7–T9), testing (each task + T10), non-goals untouched. No gaps found.
- **Placeholders:** none — behaviors enumerated with exact values; code-level detail deferred only where this session implements directly against locked contracts.
- **Type consistency:** snapshot fields, archive shape, pic ids, and factory options cross-checked between tasks (single "Locked contracts" source).

**Execution:** inline in this session via superpowers:executing-plans (autonomous run; subagent-per-task would re-load identical context with no review gain).
