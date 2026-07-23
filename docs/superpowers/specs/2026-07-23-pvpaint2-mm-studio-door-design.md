# PvPaint 2 — Studio Door (matchmaking v2) design

Date: 2026-07-23
Scope: `pvpaint2/` only. Ranked duel pairing + jury assembly + queue UI copy.
Companion to the wet-ratings spec (same date): that redesigned the *rating
math*; this redesigns the *matcher*, which that spec left as a non-goal.

## Why

The queue logic is still v1's. A deep dive found four real flaws:

1. **Pairing is unconditional and instant.** `tryPair` matches whenever two
   painters wait, no matter the gap — a 1200 Silver duels a 3600 Master the
   moment they are the only two online. "Closest pair" only helps when 3+
   people happen to queue in the same instant; the matcher never *waits* a few
   seconds for a fairer duel.
2. **The matcher ignores wet ratings.** Since MMR v2 every painter carries a
   deviation (rd 60–200), but pairing treats a rd-200 smear and a rd-60 dried
   rating as equally trustworthy numbers. A wet rating is noise — matching it
   "closest" is false precision; a dry rating deserves a tight band.
3. **Instant rematches.** Nothing discourages re-pairing the same two players
   back-to-back even when alternatives are waiting. It is also the cheapest
   wintrading lever: queue with a friend, trade wins forever.
4. **Juries are blind FIFO.** A panel can seat three brand-new critics whose
   leave-one-out consensus is noise judging noise, and a critic can re-judge
   the same painter every single match (the cheapest boost lever). The critic
   model got an equilibrium in MMR v2; the panel assembly that feeds it is
   still random.

Minor: `queue:status` carries only a size, so the queue screen cannot say what
"a painter near your level" currently means or that the search is widening.

## Goals

- Uncertainty-aware, **mutual** search windows: wet painters search wide
  (their number is noise, anyone nearby is a fair fight), dry painters search
  tight; both windows widen with waiting time so nobody starves.
- Fresh accounts keep pairing instantly (e2e-smoke and flood flows unchanged).
- Rematch throttling: back-to-back repeat duels are held briefly and avoided
  whenever an alternative exists.
- Juries: seat at least one **dried** critic when one is waiting, and avoid
  handing a critic the same painter they just judged, with graceful fallback —
  a seat is never left empty because of a soft rule.
- Queue UI shows the live search width ("±220 and widening…").
- All choice logic pure in a new `server/matchmaking.js`, unit-tested,
  including a seeded arrival simulation (no starvation, small realized gaps).

## Non-goals

- No rating-math changes (wet ratings stand as shipped). No store/schema
  change — all matchmaking state is in-memory per server run. No
  latency/region logic, no priority passes, no queue-dodge penalties. Friend
  rooms and tournaments keep their own seating (walls seed randomly by
  design). Match flow after pairing is untouched.

## Product framing: the studio door

The queue is a studio door. Still-wet painters get a **wide-open door** — the
studio does not know their level yet, so nearly anyone is a fair duel. Dried
painters get a narrow door that **opens wider the longer they wait**. The
studio never re-hangs the same duel back-to-back while someone else is
waiting, and every jury tries to seat **one dried critic** so fresh eyes are
anchored by an experienced one.

## Design

### Painter pairing — mutual wet windows

Queue entries become `{ userId, joinedAt }` (drawer queue only).

Constants (`server/matchmaking.js`):

- `BASE_RADIUS = 100` (half a division)
- `RD_GAIN = 1.5` — extra radius per point of rd above the floor
- `WIDEN_PER_SEC = 30`
- `RADIUS_CAP = 6000` — everything is eventually feasible
- `REMATCH_HOLD_SEC = 20`, `REMATCH_PENALTY = 400`

Per waiting painter, with `rd` = re-wetted deviation (same `wetRd` the rating
update uses) and `wait` in seconds:

```
radius = min(RADIUS_CAP, BASE_RADIUS + RD_GAIN·(rd − RD_FLOOR) + WIDEN_PER_SEC·wait)
```

A pair `(a, b)` is **feasible** when `|mmrA − mmrB| ≤ min(radiusA, radiusB)`
(mutual consent — a dried veteran is not fed to a wet newcomer just because
the newcomer's window is huge) **and** it is not a held rematch: if `b` was
`a`'s previous ranked opponent (in-memory map, set at ranked match creation),
the pair is infeasible until both have waited `REMATCH_HOLD_SEC`.

Among feasible pairs, pick minimum `score = diff + (rematch ? REMATCH_PENALTY
: 0)`; ties go to earliest joiners (today's rule). Repeat while pairs remain.
Earlier joiner stays side A.

Worked numbers (pinned by tests):

- Two fresh accounts (rd 200): radius 100 + 1.5·140 = **310** each → any duel
  within ~3 divisions is instant; two 1200s pair immediately. e2e-smoke and
  flood keep working untouched.
- Dry 1200 vs dry 1220: diff 20 ≤ 100 → instant.
- Dry 1200 vs dry 2000 (4 divisions): feasible after ≈ **23 s** of widening.
- Dry 1200 vs dry 3600: ≈ **77 s** — a Master eventually duels whoever is
  there rather than starving, but only after the studio looked for better.
- Wet 1200 vs dry 1400: the wet side accepts instantly (310 ≥ 200); the dry
  side consents after ≈ 3 s.

### The pairing tick

Windows widen with time, so pairing re-runs on a heartbeat: an unref'd
repeating timer (`PAIR_TICK_MS = 2000`, injectable for tests) runs while ≥ 2
painters wait, calling the same `tryPair` used on joins, then re-broadcasting
drawer queue status so clients see the radius grow. Joins still try
immediately — compatible pairs never wait for the tick.

### Jury assembly — dried anchor + painter cooldown

In-memory `recentJudged`: criticId → last 8 painter userIds they scored in
ranked play (updated at finalize for critics who submitted a card).

`choosePanel` (pure) picks for the open seats from the critic queue:

1. Candidates keep FIFO order, but critics who recently judged either painter
   of this match sort behind clean candidates (soft cooldown).
2. Take the first `need`.
3. If neither the seated panel nor the picks contain a **dried** critic
   (`criticMatches ≥ 12`) and a clean dried candidate waits further back,
   swap them in for the last pick.
4. Fallback is always "fill the seat": with only tainted/wet candidates, they
   are seated anyway.

Backfill after a critic disconnect uses the same logic. Chosen critics are
removed from the queue; everyone else keeps their position.

### Module layout

- `server/matchmaking.js` (new, pure): `searchRadius`, `feasiblePair`,
  `choosePairs(entries)` with entries `{ userId, mmr, rd, waitSec, lastOppId,
  order }`, `choosePanel({ candidates, seated, need })`, constants.
- `server/game.js`: builds entries (via `wetRd` + `now`), applies returned
  pairs/panels, owns the tick, `lastRankedOpp` and `recentJudged` maps, and
  the personalized `queue:status`. `_testEnqueue` keeps its signature.

### Payload & UI (additive only)

- Drawer `queue:status` gains `radius` (rounded) and `waitSec`. Critic
  status stays size-only. No key changes or removals.
- `QueueScreen` shows the live window under the rank badge — "searching
  ±310 MMR" — and after 10 s of waiting appends "· opening the door wider…".
  Copy stays in the wet-paint voice. Nothing else moves.

### Docs

README "Ranked ladder": replace the one-line "closest available pair" mention
with a short studio-door paragraph (wide door while wet, narrow-then-widening
door when dry, no instant rematches, juries seat a dried anchor).

## Alternatives considered

1. **Constraint tune-up only** — bolt a max-gap + wait widening onto the
   existing loop, keep FIFO juries. Least churn, but ignores the rd signal the
   ratings now carry, leaves both wintrading/boost levers open, and leaves
   panels noisy. Rejected: not "way better".
2. **Chosen: mutual wet windows + rematch throttle + anchored juries** — uses
   the uncertainty model the game already computes, closes both cheap-collusion
   levers softly, keeps fresh-account flows instant, ~a couple hundred lines of
   pure, simulated logic.
3. **Full matchmaking engine** — optimal weighted matching (blossom) over a
   predicted-quality cost matrix, wait-time SLAs, priority queues. Strictly
   more machinery than a queue of this size can ever exercise; greedy over
   feasible pairs is optimal-enough at n ≤ dozens. Rejected: YAGNI.

## Testing

- `matchmaking.test.js` (new): radius formula anchors (fresh 310, dry 100,
  widening slope, cap); mutual-consent gating (wet accepts / dry refuses →
  no pair until the dry side widens); scoring prefers small gaps, earliest
  joiners on ties; rematch hold blocks early re-pairs, penalty diverts pairs
  when any alternative exists, lone pair re-matches after the hold; panel
  cooldown ordering, dried-anchor swap incl. "already have an anchor" and
  "no dried critic waiting" cases, seats always fill; **arrival simulation**
  (seeded PRNG, fake clock: mixed wet/dry population arriving over minutes →
  everyone pairs within 240 s, dry-dry realized gaps stay small, no
  back-to-back rematch while an alternative waited).
- `game.test.js`: the existing suite must pass unchanged (harness users are
  rd-60 equals → instant pairs; FIFO jury tests use all-wet critics so order
  is preserved). New tests: gap-block until
  widened via fake `now`; personalized `queue:status.radius`; rematch hold
  across two consecutive ranked duels; dried-anchor seating; cooldown skips a
  just-judged critic when a clean one waits; backfill uses the same rules.
- `e2e-smoke.js` / `flood.js`: unchanged and must keep passing (fresh
  accounts pair instantly; tournaments bypass the duel queue).
- Full `npm test`, then live `e2e-smoke.js`.

## Risks

- A lone dry outlier now waits (by design) instead of insta-stomping — capped
  at ~a minute or two by widening, and the UI explains the wait. Constants are
  hand-tuned but pinned by the simulation test.
- The tick re-broadcasts status every 2 s per waiting drawer; trivial at this
  scale, and it is what animates the widening UI.
- In-memory rematch/cooldown state resets on server restart — acceptable, the
  throttles are soft fairness nudges, not ledger data.
