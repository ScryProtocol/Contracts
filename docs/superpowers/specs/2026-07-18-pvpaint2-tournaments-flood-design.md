# PvPaint 2 — Grand Tournaments: The Flood Update (design)

**Date:** 2026-07-18 · **Status:** approved for implementation (autonomous session; user granted
creative license again: "make tournaments way better, way more like 1000. really custom. crowd vs
set judges vs set pool. Single Elimination, Double Elimination and Swiss-system. make it dope.")

**Supersedes:** the Encore Update spec (2026-07-18, twists/bronze/superlatives/house decks) —
the user deleted it from the working tree and re-scoped the same ask toward scale, formats, and
jury modes. None of the encore features return in this design.

## What we're building

Tournament Nights grows from an 8-painter party bracket into **Grand Tournaments**: the same
one-code, one-sitting night, now from a living-room 4 up to a **1,024-painter flood**, in three
formats — **Single Elimination**, **Double Elimination** (winners wall + second-chance cellar +
grand final), and **Swiss** (everyone paints every round, standings decide) — judged by one of
three juries — **the crowd** (everyone scores, v1's soul), **set judges** (an appointed panel
whose word is law), or a **set pool** (each duel gets K clipboards drawn fairly from a pool).

"Really custom" is the host's House Rules clipboard: format, jury mode and its knobs, field
size, draw time, judging pace, bell vs autopilot, finale flourish, prompt decks or hand-written
prompts. "Dope" is the wall: a zoomable MegaWall with a minimap and find-me spotlight, a moody
Second-Chance Cellar for the losers bracket with drop-chute animations, a Swiss Standings Shelf
with streak drips and paint-tube points, live crowd tickers ("2,113 scores splattered"), and a
ceremony that scales to "1,024 painters. one champion."

Everything stays true to the product's constitution: live code-joined rooms, no MMR ever,
trophies + archived walls as the rewards, all of it demoable in one browser — plus a new bot
**flood script** so a 128-painter night can run itself before your eyes.

## Approaches considered

- **A. One engine: kernel + format modules + jury strategies (chosen).** `tourney.js` becomes a
  room/phase kernel; pairing/advancement moves behind a small format interface (single, double,
  swiss) and scoring eligibility/assignment behind a jury interface (crowd, panel, pool). One
  protocol, one wall product, every combination works, all testable in the existing harness.
- **B. Keep Nights as-is, build a separate "grand event" system for big fields.** Rejected: two
  tournament products that drift apart, double the UI, and the party/flood split is exactly what
  format + jury configuration already expresses.
- **C. Adopt a bracket library (brackets-manager et al).** Rejected: "custom-built everything"
  is a stated v2 feature; the house style is dependency-injected bespoke modules, and the hard
  parts here (jury assignment, wave scheduling, snapshot diet) are ours either way.

Scheduled/public registration tournaments stay rejected (v1 reasoning stands: needs a real
population, can't demo locally). The 1,024 claim is carried by engine tests and the flood bots,
not by hoping a thousand humans share a sofa.

## Decisions (made autonomously, recorded for review)

1. **"1000" means field size.** Painter cap rises 8 → **1,024**; total seats cap 2,048. Live
   rooms stay; the engine and protocol are re-cut so cost per transition is O(N), not O(N²).
2. **Formats are exactly the three named.** No round robin, no gauntlet.
3. **Jury modes are exactly the three named**, mapped: crowd = everyone-judges generalized;
   set judges = appointed panel, only their scores count; set pool = K judges per duel,
   load-balanced.
4. **No MMR, trophies only** (champion + runner-up), unchanged across formats. Placements shown
   on walls/archives, but no bronze duel — that was the encore direction.
5. **Ties:** single/double elim keep sudden-death splat-off → paint gods. Swiss absorbs ties
   natively: a tied duel is a **split coat** (½ point each); only a dead tie for **first** after
   all tiebreakers triggers one championship splat-off.
6. **Pacing:** the host's bell stays the default; a new **autopilot** toggle advances interludes
   automatically (big fields, relaxed hosts, bot demos).
7. **Encore features stay dead** (twists, bronze brush, superlatives, house decks, encore
   button, late jury door). Late joining remains a non-goal this pass.

## Format rules

Shared bones (all formats): one shared prompt per wave of duels, hidden until the wave starts;
draw phase → judging phase → interlude; walkovers for absent painters ("slipped in a puddle");
paint gods (honest coin) when nothing else can decide; pics to disk at brushes-down; archive +
hall of banners + trophies at the end. Minimum 3 painters everywhere (2 is just a friendly duel).

### Single Elimination — any wall from 4 to 1,024

- Bracket size = next power of two (4 … 1,024), random seeding, byes ("free coat of varnish")
  in round one only, byes never pair. Exactly v1's rules, generalized.
- Round names: sizes 4/8 keep v1's names (First Splash, Semi-Final Smears, The Grand Finale).
  Bigger walls: the opener is always **First Splash**, the last three are **Quarter-Final
  Coats → Semi-Final Smears → The Grand Finale**, middle rounds are "Round of N".

### Double Elimination — the Sunny Side and the Second-Chance Cellar

- Winners bracket ("**Sunny Side**") is the single-elim tree. Losing there drops you through a
  chute into the losers bracket ("**the Second-Chance Cellar**"). Losing in the cellar is out.
- Cellar structure is the standard alternation: minor rounds (cellar survivors pair) and major
  rounds (fresh Sunny-Side losers drop in), with the standard half-shift/reversal drop patterns
  so rematches are delayed as long as the math allows. A bye is not a loss (no drop); a
  walkover is (drop, and if you're still gone you walkover out of the cellar too).
- **Waves:** rounds from both walls run together whenever their inputs are ready (e.g. Sunny
  R2 paints alongside Cellar R1). One prompt, one draw timer, one judging phase per wave —
  fewer bells, nobody idles. Wave banners name their sections; the walls' finales get marquee
  names (**Sunny Summit**, **Last Splash in the Cellar**).
- **Grand Final:** Sunny champion (0 losses) vs Cellar champion (1 loss). Host toggle
  `grandFinalReset` (default **on**): if the Cellar champion wins, the wall demands a second
  final — **"GF II: The Wall Demands More"** — and its winner takes the night. Toggled off,
  one final settles it (the host chose speed over purity; the wall says so).
- Placements: champion, runner-up (grand-final loser); the cellar final's loser shows as third
  on the wall/archive (no trophy — see Decisions #4).

### Swiss — ten coats of paint, everyone paints every round

- Rounds ("**Coat 1 … Coat N**"): default `ceil(log2(painters))`, host-set 3–12. No
  elimination — every painter paints every coat. This is the format where a thousand painters
  all stay busy all night.
- **Points:** win 1 · split coat ½ · loss 0 · bye 1. Odd field → one bye per coat, given to
  the lowest-standing painter who hasn't had one ("the varnish finds whoever needs it most").
- **Pairing per coat:** order by standings, group by points, shuffle within each group, pair
  inside groups avoiding rematches (greedy with local repair; truly unavoidable → the wall
  shrugs and allows it); odd group floats its last painter down.
- **Unrated Swiss duels** (no jury came) are a split coat marked "undried" — Swiss never needs
  a coin because nobody has to advance.
- **Standings order (tiebreakers):** points → **Buchholz** (sum of your opponents' points; byes
  add nothing) → **fresh-coat total** (sum of your own judge-mean scores — your actual art
  matters; byes dry matte and add nothing) → head-to-head where exactly two are tied and met →
  paint gods order the shelf.
- **Champion:** top of the final standings. A dead tie for first after every tiebreaker →
  one 45s **championship splat-off** under the spotlight (three-plus-way dead tie: the paint
  gods thin it to two first). Runner-up = standings #2.

## Jury modes

Shared machinery (all modes): scores 0–10 in half steps with optional 120-char notes, never
your own duel, duels resolve by mean (`matchScores`), jury cards go up with names on them at
resolution, unrated elimination duels go to the paint gods. Under the hood every mode is the
same assignment engine with different membership, coverage K, and openness:

- **The Crowd** (default — v1's soul, generalized). Every seated participant not painting in a
  duel may score it. Small walls (≤32 seats and ≤8 duels in the wave) behave exactly like v1:
  everyone is expected to score everything, early-resolve when every connected eligible has.
  Bigger walls slice: each judge's expected stack targets **coverage 7** per duel
  (least-covered duels served first), early-resolve when every stack is empty, and the **open
  floor** lets keen judges keep scoring past their stack until the window shuts.
- **Set Judges** (the panel). During gathering the host stars 1–12 seated judges (dedicated
  judge seats only — panelists never paint). Only panel scores count; everyone else spectates
  the wall and heckles. Expected set per duel = every connected panelist. All panelists absent
  at window's end → unrated (the wall says the panel slept). The House Rules card warns when
  the panel's per-judge stack gets absurd ("your panel holds 512 clipboards — consider a pool").
- **Set Pool.** Pool membership = all dedicated judges, plus toggles `poolEliminated` (default
  on — fall off the bracket, pick up a clipboard) and `poolResting` (bye-holders and painters
  whose wave duel is done; default on). Each duel gets **K = judgesPerDuel** (1/3/5/7, default
  3) members assigned round-robin from the least-loaded, never your own duel; pool smaller than
  K clamps ("thin jury, the wall accepts"). No mid-window reassignment — unscored slots just
  mean fewer scores. Members see their stack as dealt assignment cards.

**Judging window** scales with the human load, not the wall: `clamp(90s, maxStack ×
judgingPace, 900s)`, where `judgingPace` is host-set: brisk 30 · standard 60 · deliberate 90
seconds per clipboard. Early-resolve rules per mode as above.

## Scale engineering (how 1,024 actually works)

The v1 protocol broadcast the full bracket to every seat on every transition and every rating —
O(N²) and dead at a thousand seats. The Flood protocol:

- **Tiered snapshots.** `tourney:state` becomes personal and small (phase, config, counts,
  wave banner + prompt-when-open + timers, your duel/opponent/submitted, your judge stack ids,
  your standing/next-slot context, champion block, `wallVersion`). Rooms ≤16 painters inline
  the full wall exactly as today — the party experience is byte-for-byte v1-shaped.
- **Wall paging.** Big rooms fetch the wall on demand: `tourney:wall {section}` →
  `tourney:wallData` — single-elim/cellar walls page by 8-duel districts (plus a minimap
  summary: per-district resolved counts and champions' path), Swiss pages standings 50 rows at
  a time plus this-coat pairings. Client caches by `wallVersion`.
- **Coalesced broadcasts.** Rooms >32 seats batch state pushes (≥500ms), replace per-duel
  status fan-out with a ~1s `tourney:tick` (scores in, duels fully-juried, your stack left,
  submitted counts), and acknowledge `rate` personally instead of broadcasting. Gathering
  rosters ship as counts + a latest-16 marquee; full roster is a wall page.
- **Draw-phase deltas** (`oppActivity`, `oppSubmitted`) go only to the affected painter pair,
  as today; per-duel `duelStatus` broadcasts only in rooms ≤64 seats.
- **Memory:** canvases already live on disk from brushes-down; slots hold urls. 1,024 painters
  × 21 waves of double elim is ~2K duels of small JSON — fine.
- **Archive diet:** ≤64 painters archive full walls with pics, as today. Bigger tournaments
  archive every duel's data but keep **pics only for the featured wall** — the last four
  rounds/coats plus the champion's full run; earlier pics are deleted at archive time. Store
  cap stays 40 tournaments; eviction/boot-prune rules unchanged.
- **The flood script.** `npm run flood -- --painters 128 --judges 32 --format swiss --jury
  pool` (new `flood.js`): WS bots join a room, paint doodle-blob PNGs, submit, judge their
  stacks with plausible scores, autopilot advances waves. Defaults small; 1,024 is an opt-in
  flag. Engine tests run 1,024-painter sims per format with ms-scale injected timers.

## Host configuration (the House Rules clipboard)

Everything on one blob card, sectioned; non-hosts see it read-only, taped up:

- **The night:** title (3–40 chars).
- **The format:** single / double / swiss stamp-buttons with mini-diagrams; `grandFinalReset`
  toggle (double), `swissRounds` 3–12 (swiss, default `ceil(log2(N))`).
- **The jury:** crowd / panel / pool cards; panel starring UI; `judgesPerDuel` picker and the
  two pool toggles.
- **The pace:** draw time (45/90/180/300s), `judgingPace` (brisk/standard/deliberate),
  bell vs **autopilot** (`interludeSeconds`, default 20 — host can still bell early), finale
  flourish (+50% draw time in the last wave, default on).
- **The prompts:** surprise / themed deck / custom per-wave prompts, now up to **12** entries
  (deck fills any shortfall), same secrecy rules as v1.

Config validation is per-field with v1's error voice. Seats: painters 3–1,024, total seats
≤2,048; anyone still flips painter ⇄ judge freely while gathering.

## Architecture

Flat `server/` layout, house DI style (`store`, `send`, `now`, `random`, `savePics`, `secMs`):

- **`server/tourney.js`** — the kernel it already is, minus format/jury math: rooms, codes,
  seats, config, phase state machine (`gathering → [per wave: drawing → judging → (sudden) →
  interlude] → champion`), timers, submit/activity, pics, snapshots + tiered protocol,
  archive/trophies, host handoff, cross-engine guards. Public surface of `createTourney`
  unchanged plus new message handlers.
- **`server/tourney-formats.js`** — `FORMATS.{single,double,swiss}`, each implementing:
  `build(painterIds, config, random)`, `nextWave(state)` (the duels that can run now; Swiss
  pairs lazily each coat), `settle(state, duel, winner, reason)` (routing: advance / drop to
  cellar / record points), `isOver(state)`, `placements(state)` (champion, runnerUp, shown
  third, Swiss standings), `wallModel(state, section?)` (tree / dual tree / standings+pairings,
  paged). Pure data-structure logic — no sockets, no timers — so it property-tests hard.
- **`server/tourney-jury.js`** — `JURIES.{crowd,panel,pool}`: `members(room)`,
  `assign(room, wave)` → per-judge stacks, `eligible(room, duel, userId)`, `expectedFor(room,
  duel)` (early-resolve set), `windowSeconds(config, stacks)`, `openFloor` flag.
- **`server.js`** — routes the new messages (`tourney:wall`), otherwise untouched wiring.

Store migration: archived tournaments gain `format`, `jury`, `placements`; missing `format`
reads as `"single"` (old archives keep rendering). `trophies` shape unchanged.

## Client

- **Lobby:** copy grows to "3–1,024 painters"; hall of banners shows format + jury stamps.
- **House Rules clipboard** (gathering): the sectioned config card above; roster at scale
  collapses to counted blob-piles + marquee with a search.
- **Walls:**
  - ≤16-painter single elim: the beloved v1 `BracketWall`, untouched vibe.
  - **MegaWall** (big single elim + both double-elim walls): minimap strip (tree silhouette in
    drip-paths, heat = resolved), 8-duel district cards you page/zoom through, **find-me**
    spotlight, painter search. Double elim stacks the warm **Sunny Side** over the moodier
    **Second-Chance Cellar** (hanging-bulb wash, red thread connectors) with drop-chute
    animations when a loser slides down; the grand final gets a centerpiece easel pair and the
    "THE WALL DEMANDS MORE" banner when the reset fires.
  - **Standings Shelf** (Swiss): leaderboard rows — rank medallion, name tag, W-T-L paint
    dots, points as filling paint tubes, streak flame-drips, Buchholz + fresh-coat small
    print — your row pinned; "this coat's easels" pairing panel with search; a row expands
    into that painter's run of canvases.
- **Judging:** the drying-rack stack UI carries over; big rooms add "your stack: 4 of the
  wall's 512", the crowd's **open floor** browse-more button, and the live ticker ("🎨 2,113
  scores splattered · 402/512 duels fully juried"). Panel mode shows the panelist's star;
  pool mode deals assignment cards.
- **Ceremony:** v1 podium, plus big-field montage of the featured wall, crowd-count confetti
  line ("1,024 painters. one champion."), Swiss shows the final top-8 shelf beside the podium.
- **Styles:** appended to `styles.css` in the house idiom; new pieces: district cards, minimap,
  cellar wash, chutes, tubes/dots/streak drips, ticker, stamp-buttons.

## Testing

- **`tourney-formats.test.js`** — single: bye math and never-pair-byes across sizes (all 2^k
  4…1024 sampled + property checks); double: every non-champion eliminated exactly twice with
  reset on, wave dependency correctness, delayed-rematch property, walkover chains; swiss:
  pairing legality (no avoidable rematch, bye rules, floats), points/split coats, Buchholz +
  fresh-coat ordering, championship-splat-off trigger, undried duels.
- **`tourney-jury.test.js`** — coverage (every duel ≥ min(K, pool), balance within ±1, never
  own duel), v1-exact crowd behavior on small walls, slicing on big walls, panel-only counting
  and sleeping-panel unrated path, pool toggles, window math and early-resolve per mode.
- **`tourney.test.js`** — kernel flows per format at party size (existing suite keeps
  passing with `format: "single"`), one 64-painter sim per format end-to-end, snapshot-diet
  assertions (big-room state carries no full wall; wall pages bounded; max snapshot JSON under
  ~8KB at 1,024 seats; tick coalescing), archive featured-pics pruning, migration reads.
- **`e2e-smoke.js`** — keeps the 4-painter night; `flood.js` smoke at 16 painters (swiss +
  pool) over real WS; 128/1,024 manual flags.
- Manual: README multi-tab party flow per format.

## Non-goals (noted for later)

Scheduled/public tournaments, late joining mid-tournament, spectator seats beyond judge seats,
mid-window jury reassignment, best-of-N series, cross-restart resume of live rooms, tournament
chat, and all encore-spec features.
