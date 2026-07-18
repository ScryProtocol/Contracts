# PvPaint 2 Grand Tournaments (Flood) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow Tournament Nights into Grand Tournaments — Single/Double Elimination + Swiss, crowd/panel/pool juries, 3–1,024 painters with an O(N) protocol, MegaWall/Cellar/Standings-Shelf walls, autopilot pacing, and a bot flood demo — per `docs/superpowers/specs/2026-07-18-pvpaint2-tournaments-flood-design.md`.

**Architecture:** `server/tourney.js` stays the room/phase kernel; pairing/advancement moves to `server/tourney-formats.js` (`FORMATS.{single,double,swiss}`, pure data logic) and scoring eligibility/assignment to `server/tourney-jury.js` (`JURIES.{crowd,panel,pool}`). Rooms ≤16-painter single-elim keep the byte-shaped v1 protocol; bigger rooms get tiered snapshots + paged walls + coalesced ticks. Client adds HouseRules, MegaWall (+Cellar), StandingsShelf; BracketWall survives untouched for small walls.

**Tech Stack:** Node 20+ ESM, express, ws, node:test; React 18 + framer-motion + house CSS.

## Global Constraints

- No MMR, ranked counters, leaderboards, or recent-feed changes from tournament play — ever.
- Working tree has unrelated changes: commits stage **explicit paths only**, never `-A`/`.`.
- Injected deps everywhere (`store, send, isBusy, now, random, savePics, secMs`); timeouts `.unref?.()`.
- **Every existing test stays green** — `server/tourney.test.js` is the v1-compat anchor: defaults must reproduce v1 behavior exactly for single-elim rooms ≤16 painters / ≤32 seats.
- Caps: `MIN_PAINTERS 3`, `MAX_PAINTERS 1024`, `MAX_SEATS 2048`, panel ≤ 12, custom prompts ≤ 12.
- Thresholds: wall inlined in state iff `format==="single" && painters ≤ 16`; broadcast coalescing (≥500ms) + ticks iff seats > 32; `tourney:duelStatus` fan-out iff seats ≤ 64.
- Judging window `clamp(90, maxStack × judgingPace, 900)` seconds; pace ∈ {30, 60, 90} (default 60); draw choices `[45,90,180,300]`; sudden 45s; finale flourish ×1.5 on the last wave.
- Copy voice: kind, silly, studio-flavored ("free coat of varnish", "split coat", "the wall demands more", "the panel's word is law").
- Tests: `npm test` = `node --test server/*.test.js`.

## Locked contracts

### Config (gathering, host-only; v1 fields unchanged)

```js
config = { title: "Paint Night", drawSeconds: 90, promptMode, theme, customPrompts /* ≤12 */,
  finaleFlourish: true,
  format: "single" | "double" | "swiss",          // default "single"
  grandFinalReset: true,                            // double only
  swissRounds: null | 3..12,                        // null = auto ceil(log2(P)) clamped 3..12
  jury: "crowd" | "panel" | "pool",                // default "crowd"
  panel: [userId... ≤12],                           // must hold judge seats at start
  judgesPerDuel: 1|3|5|7,                           // pool; default 3
  poolEliminated: true, poolResting: true,          // pool membership toggles
  judgingPace: 30|60|90,                            // default 60
  pacing: "bell" | "autopilot",                    // default "bell"
  interludeSeconds: 5..120 }                        // default 20; autopilot only
```

Validation errors in v1 voice, per field; `panel` entries must be current non-left judge seats;
panel-mode `start` requires ≥1 connected panelist ("the bench is empty").

### Format modules — `server/tourney-formats.js`

```js
export const FORMATS = { single, double, swiss };   // each:
// build({ painterIds, config, random }) -> fstate       (seeding/shuffle inside)
// nextWave(fstate) -> null | { index, name, duels: [wduel], final: bool /* flourish wave */ }
//    wduel = { id, a: userId|null, b: userId|null, bye: bool, void: bool, wall: "main"|"cellar"|"gf",
//              sectionName /* e.g. "Sunny Side · Round of 8" */ }
//    bye  (one side null)  -> kernel pre-resolves winner=present side, decidedBy "bye"
//    void (both null)      -> kernel pre-resolves winner=null,        decidedBy "void"
// settle(fstate, duelId, winnerSide /* "A"|"B"|null */, decidedBy) -> void
// withdraw(fstate, userId) -> void                     (swiss: exclude from future pairing; others: no-op)
// isOver(fstate) -> bool
// placements(fstate) -> { championId, runnerUpId, thirdId|null, standings|null,
//                         needsSplatOff: null | [userIdA, userIdB] }   // swiss dead-tie for 1st
// recordScores(fstate, duelId, meanA, meanB) -> void    (swiss fresh-coat; others: no-op)
// wallModel(fstate, section) -> data                    (see wall sections)
```

- **single:** bracket size `2^ceil(log2(max(4, P)))` ≤ 1024. v1 seeding (shuffle; painter k →
  duel `k % duelCount`, side `k < duelCount ? "A" : "B"`; byes never pair). Advancement: winner
  of duel d → next round duel `floor(d/2)`, side `d%2 ? "B" : "A"`. One round per wave. Names:
  sizes 4/8 exactly v1 (`{4:"First Splash", 2:"Semi-Final Smears", 1:"The Grand Finale"}` by
  duel count); bigger: first round "First Splash", then by duel count 4→"Quarter-Final Coats",
  2→"Semi-Final Smears", 1→"The Grand Finale", else "Round of ⟨duels×2⟩". Placements: finale
  winner/loser; thirdId null.
- **double:** WB = single tree (wall "main", "Sunny Side · ⟨name⟩"). LB (wall "cellar") rounds
  l1..l(2k−2) for size 2^k; duel counts: l(2j−1) and l(2j) both `S/2^(j+1)`, j=1..k−1. l1 pairs
  WB-r1 losers adjacently (loser d0 vs d1 …). Major l(2j): WB-r(j+1) losers vs l(2j−1) winners;
  drop order **reversed on odd j, half-rotated on even j** (delays rematches). Minor l(2j+1):
  l(2j) winners pair adjacently. A bye is not a loss (no drop); a walkover is. Null propagation:
  slot sources that resolve with no player leave null → one null = bye, both = void. Waves =
  greedy: every not-yet-run round (both walls) whose source rounds are fully resolved runs in
  the same wave; wave name joins section names ("Wave 3 — Sunny Semis & Cellar Coat 2"; exact
  strings free, sections locked). LB final = "Last Splash in the Cellar", WB final = "Sunny
  Summit". GF wave (wall "gf", "THE GRAND FINALE"): WB champ (side A) vs LB champ. If LB champ
  wins and `grandFinalReset` → one more wave "GF II: The Wall Demands More". Placements:
  GF(2) winner/loser; thirdId = LB-final loser.
- **swiss:** rounds R = `swissRounds ?? clamp(ceil(log2(P)), 3, 12)`; wave names "Coat i of R".
  Everyone paints every coat except withdrawn (left) painters — excluded from pairing, points
  kept. Odd count → pre-extract bye: lowest-standing painter without a prior bye (all had one →
  lowest), `{bye: true}` wduel, 1 point. Pairing: bucket by points desc; carry floater into
  next bucket; shuffle bucket (injected random); greedy pair avoiding prior opponents, local
  repair (swap with a later candidate); truly stuck → allow rematch. Points: win 1, split ½,
  loss 0, bye 1, void 0. `settle(null winner)`: decidedBy "split" (tie/unrated → ½ each) or
  "void" (double absence → 0). Tiebreaks (standings order): points → Buchholz (Σ opponents'
  current points; byes/voids add nothing) → fresh-coat total (Σ own means via `recordScores`;
  byes dry matte) → head-to-head (exactly two tied who met) → seed order. `isOver` after coat
  R settles; `placements`: standings[0/1]; `needsSplatOff` when ≥2 dead-tied for first (>2 →
  `random` thins to two); kernel runs it as a sudden-style wave, winner champion, loser
  runner-up; thirdId = standings #3 (shown, no trophy).

### Jury modules — `server/tourney-jury.js`

```js
export const JURIES = { crowd, panel, pool };       // each:
// plan(ctx, duels) -> { stacks: Map<userId, duelId[]>, expected: Map<duelId, Set<userId>>, openFloor: bool }
// mayRate(planned, ctx, duelId, userId) -> true | "own-duel" | "not-dealt" | "panel-only"
// windowSeconds(config, planned) -> seconds         (shared: clamp(90, maxStack × judgingPace, 900))
// ctx = { seats: Map<userId,{role,connected,left,out}>, config, duelPainters: Map<duelId,[a,b]>,
//         seatsCount, waveDuelIds }
```

- **crowd:** members = every non-left seat. Small (seatsCount ≤ 32 AND wave duels ≤ 8): v1
  exact — every member's stack = every duel they're not painting in; expected[duel] = all
  eligible members; openFloor true. Big: balanced assignment (below) with K = min(7,
  eligible); openFloor true (anyone may rate any open non-own duel; extra scores count).
- **panel:** members = `config.panel` seats (non-left). Stacks/expected = every panelist ×
  every duel; openFloor false; non-panel `mayRate` → "panel-only" ("the panel's word is law").
  Expected sets filter to connected at check time (v1 rule); zero scores at window end →
  unrated path.
- **pool:** members = non-left dedicated judges ∪ (poolEliminated: seats with `out`) ∪
  (poolResting: painters with no open duel this wave). K = judgesPerDuel clamped to eligible;
  openFloor false → unassigned `mayRate` → "not-dealt" ("that clipboard was not dealt to you").
- **Balanced assignment** (crowd-big + pool): per duel in wave order, candidates = members
  minus its painters; pick K least-loaded (ties by seat seq); increment loads. Every duel gets
  `min(K, candidates)` ≥ 0; property: loads differ by ≤ 1 when candidates are unconstrained.
- Early resolve (kernel, per mode result): all open duels have every *connected* expected
  member rated AND ≥1 rating each (v1 rule); for big-crowd/pool additionally satisfied when
  every connected member's stack is empty AND every open duel has ≥1 rating.

### Kernel changes — `server/tourney.js`

- Room gains `fstate`, `wave` (current materialized wave: kernel duels keyed by wduel id, v1
  duel shape + `wall`, `sectionName`), `waveIndex`, `planned` (jury plan), `wallVersion`,
  `eliminated` via seat `out` (v1), `pendingSplatOff`.
- `rounds`/`roundIndex` remain the materialized wave history (archive + v1 snapshots): each
  wave appends one round entry `{ index, name, prompt, duels, endsAt, judgingEndsAt,
  suddenStage, suddenEndsAt }` — v1 tests keep passing for single/small.
- Flow: `start` → `fstate = FORMATS[f].build(...)` → loop: `wave = nextWave(fstate)` → null ?
  placements (+ splat-off wave if `needsSplatOff`) : materialize (pre-resolve bye/void via
  settle, walkover checks v1-style — absent both: single/double → `random` coin "gods", swiss →
  null "void") → drawing → judging (`planned = JURIES[j].plan(...)`; window; rate via
  `mayRate`) → resolve (means via `matchScores`; `recordScores`; tie → single/double sudden
  (v1) / swiss split; unrated → single/double gods / swiss split "undried") → settle each →
  interlude (bell or autopilot timer `interludeSeconds`) → next wave. Sudden phase unchanged
  from v1 (45s, fresh prompt, same jury plan re-planned for sudden duels only).
- `judgeQueueFor` → the user's planned stack (minus rated), plus open-floor extras behind it.
- Prompts: one per wave (v1 rules; customPrompts consumed by waveIndex, ≤12).
- Autopilot: interlude sets `timers.interlude`; bell (`next`) still works and clears it;
  champion phase never auto-advances.
- **Tiered snapshots:** state gains `format, jury, wave: { index, name, sections: [...] },
  standingsYou /* swiss: {rank, points, streak} */, wallVersion, big: bool`; `rounds` included
  only when inline (`single && painters ≤ 16` — exact v1 shape); rate in big rooms sends
  personal `tourney:rated {duelId}` (small rooms keep v1 broadcast); big rooms coalesce
  broadcasts ≥500ms and emit `tourney:tick { scoresIn, duelsDone, duelsTotal, yourStackLeft,
  submittedCount, endsAt }` each ~1s during drawing/judging.
- **Wall paging:** `tourney:wall {section}` → `tourney:wallData {section, wallVersion, data}`.
  Sections: `"minimap"` → per wall (main/cellar/gf) `[{name, duels, done}]` + `you: {wall,
  round, duel}`; `"district:<wall>:<round>:<chunk>"` → ≤8 publicDuel entries (v1 duel shape);
  `"standings:<page>"` → 50 rows `{rank, username, colorIndex, w, t, l, points, streak,
  buchholz, freshCoat, you}`; `"pairings"` → current coat `{duelId, a, b}` list; `"roster:<page>"`
  → 50 seats. Unknown section → `tourney:error`.
- Archive summary gains `format, jury, placements: {champion, runnerUp, third}, standings`
  (swiss top-1024 rows, else null); rounds keep v1 duel shape + `wall`/`sectionName`. **Featured
  pics:** >64 painters → at archive time delete pics not in (last 4 waves ∪ champion's duels)
  via injected `pics.remove`-style callback already available as `savePics`' sibling — kernel
  receives new optional `removePic(id)`; pruned duels store `pics: null`. `tourneyPicIds`
  reworked: walk stored `duel.pics`/`sudden.pics` urls → ids (no reconstruction).
- Store: archives missing `format` read as `"single"` (render path only — no migration write).

### Client files

- Create: `src/components/HouseRules.jsx` (sectioned config card), `src/components/MegaWall.jsx`
  (minimap + district pager + find-me + Cellar styling + GF centerpiece; live via wall fetch,
  archive via props), `src/components/StandingsShelf.jsx` (rows, tubes, streak drips, pairings
  panel, expandable run).
- Modify: `src/App.jsx` (wall section fetch/cache by `wallVersion`, tick state, rated acks),
  `src/components/TourneyScreen.jsx` (format-aware phases, stack counter, open-floor button,
  ticker, autopilot interlude, splat-off + GF banners, ceremony scaling), `src/components/Lobby.jsx`
  (copy + format/jury stamps on banners), `src/components/TourneyArchive.jsx` (format-aware wall
  choice), `src/components/ProfileScreen.jsx` (trophy unchanged — verify only), `src/styles.css`,
  `README.md`, `package.json` (flood script), `e2e-smoke.js`, create `flood.js`.

---

### Task 1: Formats — single (generalized), module skeleton

**Files:** Create `server/tourney-formats.js`, `server/tourney-formats.test.js`.
**Produces:** `FORMATS.single` per contract; helpers `nextPow2`, `roundNameSingle(duels, isFirst)`.

- [ ] **1.1 Failing tests:** build sizes P∈{3,4,5,8,9,16,100,1024} → bracket size, bye count
  `size−P`, byes never pair, no duplicate painters; deterministic layout with stubbed `random`;
  round names v1-exact at 4/8, "First Splash"/"Round of 64"/"Quarter-Final Coats" spot-checks at
  64; advancement mapping; settle→nextWave loop runs a full 1024 sim (random winners) to a
  champion in exactly `log2(size)` waves; placements winner/loser; withdraw/recordScores no-ops.
- [ ] **1.2** Run `node --test server/tourney-formats.test.js` → FAIL. **1.3** Implement.
- [ ] **1.4** PASS. **1.5 Commit** `feat(pvpaint2): format module — generalized single elimination`.

### Task 2: Formats — double elimination

**Files:** Modify `server/tourney-formats.js`, `server/tourney-formats.test.js`.
**Produces:** `FORMATS.double` per contract (waves, cellar routing, GF/reset, placements).

- [ ] **2.1 Failing tests:** structure counts for k∈{2,3,4,5} (LB round duel counts
  `S/2^(j+1)` twice per j); wave dependency property (no duel scheduled before its sources
  resolved; S=8 greedy schedule = [wb1], [wb2,l1], [wb3,l2], [l3], [l4], [gf]); full sims
  S∈{4,8,16,64,1024}: every non-champion loses exactly twice with reset on (runner-up may be
  the once-beaten WB champ when reset resolves GF2); reset off → single GF; LB-champ GF win
  with reset → extra wave, GF2 winner champion; delayed-rematch property (S=8,16: no rematch
  before LB final unless forced); byes don't drop, walkovers do; null propagation (3 painters:
  cellar byes/voids resolve, placements sane, thirdId = LB-final loser); withdraw no-op.
- [ ] **2.2** FAIL → **2.3** implement → **2.4** PASS → **2.5 Commit**
  `feat(pvpaint2): format module — double elimination, sunny side & cellar`.

### Task 3: Formats — swiss

**Files:** Modify `server/tourney-formats.js`, `server/tourney-formats.test.js`.
**Produces:** `FORMATS.swiss` per contract (pairing, points, tiebreaks, standings, splat-off).

- [ ] **3.1 Failing tests:** R defaults (P=8→3, P=100→7, P=1024→10; override honored, clamps);
  every coat pairs all non-withdrawn painters (odd → exactly one bye; bye goes to lowest
  standing without one; nobody byes twice before everyone byed once); no-rematch until
  unavoidable (P=4, R=3 forces one); points win/split/loss/bye/void; recordScores accumulates
  fresh-coat; Buchholz math; standings order (constructed fixtures for each tiebreak level +
  h2h); withdraw excluded from later coats, points kept; needsSplatOff on dead-tie fixtures
  (2-way and 3-way → thinned to two via stubbed random); 1024-painter 10-coat sim: legal
  pairings throughout, standings total points = duels played (sum check).
- [ ] **3.2** FAIL → **3.3** implement → **3.4** PASS → **3.5 Commit**
  `feat(pvpaint2): format module — swiss, split coats, standings`.

### Task 4: Jury module — crowd/panel/pool

**Files:** Create `server/tourney-jury.js`, `server/tourney-jury.test.js`.
**Produces:** `JURIES` per contract.

- [ ] **4.1 Failing tests:** crowd-small = v1 semantics (stacks = all non-own duels for every
  seat, expected = all eligible); crowd-big slicing (48 seats, 20 duels → coverage
  min(7,eligible) per duel, loads within ±1, never own duel, openFloor true); panel (stacks =
  panel × all duels, non-panel mayRate → "panel-only", painters excluded from panel by
  construction); pool membership toggles (eliminated via `out`, resting = no open duel this
  wave; dedicated judges always), K clamp when pool < K, "not-dealt" for unassigned;
  windowSeconds clamp table (maxStack 1 → 90; 10×60 → 600; 40×30 → 900 cap); determinism with
  seeded seq ordering.
- [ ] **4.2** FAIL → **4.3** implement → **4.4** PASS → **4.5 Commit**
  `feat(pvpaint2): jury module — crowd, panel, pool assignment`.

### Task 5: Kernel on formats — config v2, waves, autopilot (v1 tests stay green)

**Files:** Modify `server/tourney.js`, `server/tourney.test.js`.
**Consumes:** `FORMATS`. **Produces:** kernel flow per contract; config v2 validation; caps.

- [ ] **5.1 Failing tests (append):** config accepts/validates every new field (enums, ranges,
  panel must be judge seats, host/gathering-only — v1 voice errors); caps 1024/2048 enforced
  with full-easel error; single format via fstate reproduces v1 exactly (existing suite is the
  proof — must stay green untouched); double-format party sim (5 painters): cellar waves
  appear, GF + reset path, thirdId in archive placements; swiss party sim (5 painters, 3
  coats): split-coat tie via equal scores, standings in archive, championship splat-off
  fixture (rig scores → dead tie → sudden wave → champion); autopilot advances interlude after
  `interludeSeconds` (secMs 1), bell still preempts, champion never auto-advances; withdraw
  wired on mid-tournament leave (swiss pairing excludes them thereafter).
- [ ] **5.2** FAIL → **5.3** implement (fstate wiring, wave materialization incl. bye/void
  pre-resolve + walkover policy per format, settle/recordScores/placements/splat-off, autopilot
  timer) → **5.4** `npm test` PASS (old + new). **5.5 Commit**
  `feat(pvpaint2): kernel waves — three formats, autopilot, config v2`.

### Task 6: Kernel on juries — modes wired, windows, early resolve

**Files:** Modify `server/tourney.js`, `server/tourney.test.js`.
**Consumes:** `JURIES`. **Produces:** judging via plans; `tourney:rated` ack path.

- [ ] **6.1 Failing tests (append):** plan created at judging start (and re-planned for sudden
  duels); `judgeQueueFor` = stack minus rated (+ open-floor extras appended for crowd);
  panel-only and not-dealt rate rejections (exact copy); windows use judgingPace + clamp;
  early-resolve per mode (v1 rule small crowd — existing tests prove; pool resolves when
  stacks empty & ≥1 rating each; panel with disconnected panelist resolves without them);
  sleeping-panel → unrated → gods (single) / split "undried" (swiss).
- [ ] **6.2** FAIL → **6.3** implement → **6.4** PASS → **6.5 Commit**
  `feat(pvpaint2): juries wired — plans, windows, early resolve`.

### Task 7: Protocol diet — big-room snapshots, wall paging, ticks, archive diet

**Files:** Modify `server/tourney.js`, `server/tourney.test.js`, `server.js`.
**Produces:** `tourney:wall` handler; tick/coalesce; featured-pics archive; `tourneyPicIds` rework.

- [ ] **7.1 Failing tests (append):** 40-painter room (>32 seats): state has `big: true`, no
  `rounds` key, wave/sections present; snapshot JSON < 8KB at a simulated 1024-painter room;
  broadcasts coalesced (message capture: ≤1 state per user per 500ms burst; secMs 1 → use
  fake timers pattern from harness); tick emitted during judging with correct counts; rate →
  personal `tourney:rated`, no global broadcast; small room keeps v1 broadcast-per-rate
  (existing tests prove); wall sections: minimap counts, district page ≤8 duels v1-shaped,
  standings page 50 + `you` row, pairings, roster page, unknown → error; `wallVersion` bumps
  on resolve; archive >64 painters keeps pics only for last-4-waves ∪ champion run (removePic
  callback recorded), pruned duels `pics: null`; `tourneyPicIds` walks stored urls (old + new
  archive fixtures); missing `format` archive reads as single via REST.
- [ ] **7.2** FAIL → **7.3** implement (server.js: route `tourney:wall`, pass `removePic:
  pics.remove`) → **7.4** PASS + `node server.js` boots. **7.5 Commit**
  `feat(pvpaint2): flood protocol — tiered snapshots, wall paging, featured archives`.

### Task 8: Client plumbing + HouseRules clipboard

**Files:** Modify `src/App.jsx`; Create `src/components/HouseRules.jsx`; Modify
`src/components/TourneyScreen.jsx` (gathering swaps in HouseRules), `src/components/Lobby.jsx`,
`src/styles.css`.

- [ ] **8.1** App: handle `tourney:wallData` (cache `{section → data}` keyed by `wallVersion`,
  expose `requestWall(section)`), `tourney:tick`, `tourney:rated`; pass through to screens.
  HouseRules: sections The Night (title) / The Format (three stamp-buttons with mini inline-SVG
  diagrams; grandFinalReset toggle, swissRounds stepper with "auto" state) / The Jury (three
  cards; panel starring over judge roster — star toggles send config `panel`; judgesPerDuel
  chips 1/3/5/7; pool toggles) / The Pace (draw chips v1, judgingPace chips brisk/standard/
  deliberate, bell⇄autopilot with interludeSeconds slider 5–120, flourish) / The Prompts (v1
  modes, custom list grows to 12). Read-only taped view for non-hosts. Roster at >32 seats:
  counted blob-piles + latest-16 marquee + search over `roster` wall pages. Lobby copy
  "3–1,024 painters"; banners show format/jury stamps.
- [ ] **8.2** `npm run build` clean; 3-tab manual: create, flip format/jury cards, star a
  panelist, start a small single night end-to-end (v1 flow intact).
- [ ] **8.3 Commit** `feat(pvpaint2): house rules clipboard + client flood plumbing`.

### Task 9: MegaWall + Cellar + DE screens

**Files:** Create `src/components/MegaWall.jsx`; Modify `src/components/TourneyScreen.jsx`,
`src/components/TourneyArchive.jsx`, `src/styles.css`.

- [ ] **9.1** MegaWall: minimap strip (per-wall round pills, drip-path silhouette, heat =
  done/duels, you-marker), district pager (≤8 v1-style duel cards per page, taped frames,
  SPLAT'D stamps), find-me spotlight (jump + ring pulse), painter search (roster pages).
  Cellar band: moodier wash, red-thread connectors, hanging-bulb glow, drop-chute animation
  (framer-motion: loser card slides from Sunny district into cellar slot on resolve delta).
  GF centerpiece: two easels + "THE WALL DEMANDS MORE" banner on reset wave. Wall choice:
  inline rounds → BracketWall (untouched); else MegaWall live (wall fetch) — same rule in
  TourneyArchive from archived `format`/size. Interlude/drawing spectator views route through
  the same wall.
- [ ] **9.2** Build clean; manual: 6-painter double night in tabs — chutes, cellar, GF reset
  banner, archive reopens with MegaWall.
- [ ] **9.3 Commit** `feat(pvpaint2): the megawall — districts, minimap, second-chance cellar`.

### Task 10: StandingsShelf + Swiss screens + judging-at-scale UI + ceremony

**Files:** Create `src/components/StandingsShelf.jsx`; Modify `src/components/TourneyScreen.jsx`,
`src/components/TourneyArchive.jsx`, `src/styles.css`.

- [ ] **10.1** StandingsShelf: rows (rank medallion, name tag, W-T-L paint dots, points as
  filling tubes, streak flame-drips, Buchholz + fresh-coat small print), your row pinned,
  50-row pages, "this coat's easels" pairings panel with search, row expands to the painter's
  run (canvas strip from district/archive data). Swiss interlude/champion use it; archive too.
  Judging additions (all formats): stack counter ("your stack: 4 of the wall's 512"), crowd
  open-floor button ("browse the open floor") after stack drains, live ticker line from
  `tourney:tick` ("🎨 2,113 scores splattered · 402/512 fully juried"), panel star badge, pool
  dealt-cards header. Ceremony scaling: podium v1 + big-field featured-wall montage + crowd
  line ("1,024 painters. one champion.") + Swiss final top-8 shelf beside the podium; splat-off
  spotlight banner ("dead tie for first — one splat settles it").
- [ ] **10.2** Build clean; manual: 5-painter swiss night (3 coats) in tabs — pairings,
  split-coat, standings, ceremony.
- [ ] **10.3 Commit** `feat(pvpaint2): standings shelf, swiss nights, judging at scale`.

### Task 11: flood.js + e2e + README + full verify

**Files:** Create `flood.js`; Modify `package.json` (`"flood": "node flood.js"`), `e2e-smoke.js`,
`README.md`.

- [ ] **11.1** flood.js: `util.parseArgs` — `--painters` (default 16) `--judges` (default 4)
  `--format` (swiss) `--jury` (pool) `--base` (http://localhost:8788). Reuse e2e-smoke's
  auth/ws helper idiom: host signs up, creates, configures (autopilot, 45s draws, brisk pace),
  bots join/seat, paint tiny generated PNGs (few random strokes on a canvas-less encoder or a
  prebuilt 1×1-ish data-url pool), submit, judge their stacks with plausible half-step scores,
  wave-by-wave progress log, exits 0 on champion with a final summary (title, format, champion,
  waves, duels, scores splattered).
- [ ] **11.2** e2e-smoke.js: keep v1 tournament block; add a 6-painter double + pool (K=1)
  mini-run and a 4-painter swiss + panel run asserting placements/standings shapes and MMR
  never moves.
- [ ] **11.3** `npm test` all green; `node server.js` + `node e2e-smoke.js` PASS; `npm run
  flood -- --painters 16` PASS; spot `npm run flood -- --painters 128` locally.
- [ ] **11.4** README: "Tournament nights" section becomes "Grand Tournaments" — formats,
  juries, scale, pacing, flood script recipe, updated multi-tab party flows per format.
- [ ] **11.5 Commit** `feat(pvpaint2): the flood — bot swarms, e2e, docs`.

## Self-review

- **Spec coverage:** formats incl. names/waves/reset/splat-off (T1–T3, T5), juries + windows
  (T4, T6), scale protocol + archive diet (T7), House Rules (T8), walls (T9–T10), ceremony/
  ticker (T10), flood + e2e + README (T11), migration read-path (T7), non-goals untouched.
- **Placeholders:** none; exact thresholds, shapes, and error voices locked above.
- **Type consistency:** FORMATS/JURIES signatures, wduel/plan shapes, section ids, config
  fields, and tick/rated message names cross-checked across tasks (single locked source).

**Execution:** inline via superpowers:executing-plans (autonomous session precedent; kernel
tasks are sequential on `tourney.js`, and this session already holds the full context).
