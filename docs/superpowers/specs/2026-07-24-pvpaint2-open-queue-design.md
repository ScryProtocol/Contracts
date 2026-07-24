# PvPaint 2 — One Door (open queue: role by need, preference not choice) design

Date: 2026-07-24
Scope: `pvpaint2/` only. Ranked queue entry, painter/jury role assignment,
lobby + queue + results UI. Companion to the studio-door spec (2026-07-23):
that redesigned *who pairs with whom*; this redesigns *who paints and who
judges*. Pairing math (radii, rematch holds, dried anchors) is untouched.

## Why

Today the lobby forces a hard role choice: "Paint a duel" puts you in the
drawer queue, "Join the jury" in the critic queue, and the two pools never
mix. That splits a small population and starves both sides:

1. Three people queue to paint → two pair, the third waits at a widening
   door while the fresh match sits **jury-less** and resolves unrated.
2. Five friends all queue "any way you like" is not expressible — someone
   must guess which seat the night needs, and guessing wrong wastes seats.
3. A judge-only crowd can never bootstrap: with no painters there is
   nothing to judge, yet two willing players sit in the critic queue forever.

The request: the queue should be **for paint/critic** — one door, the studio
seats you where the night needs you — with role **preference, not choice**.

## Goals

- One ranked queue. Joining states a preference: **paint**, **judge**, or
  **any** — the studio assigns the actual seat.
- Preferences are honored whenever possible; drafting someone against their
  preference is a last resort with explicit, kind UI copy.
- Juries stop starving: waiting players are *reserved* for jury seats that
  live matches will need before the surplus is allowed to pair as painters.
- The studio can breathe with tiny populations (3–5 players rotate
  painter/critic across rounds with everyone on "any").
- Studio-door pairing quality rules (mutual radii, rematch hold, dried
  anchor, taint cooldown) all still apply unchanged.
- Legacy `role: "drawer" | "critic"` joins keep working as aliases.

## Non-goals

- No change to pairing math, rating math, match flow, friend rooms, or
  tournaments (their seating is explicit by design). No persistence — queue
  state stays in-memory. No party/duo queueing. No promise-of-role tokens
  ("next paint guaranteed") — preference weighting only.

## Product framing: one door

The studio has **one door**. Walking in you tell Blobby what you feel like:
"I'd rather paint", "I'd rather judge", or "deal me in anywhere". The studio
seats preferences first; when the jury bench runs short it hands the newest
would-be painter a clipboard ("the jury needed your good eye"), and when the
easels run empty it walks long-waiting judges to a canvas ("every easel
counts tonight"). Nobody picks a seat; everybody leans.

## Design

### Queue shape & protocol

One `openQueue`: `{ userId, pref, joinedAt }`, join order preserved.
`pref ∈ "paint" | "judge" | "any"`.

- `queue:join { pref }` — legacy `{ role: "drawer" }` → `paint`,
  `{ role: "critic" }` → `judge` (normalized server-side, kept
  indefinitely; `_testEnqueue` keeps its signature, entries default to
  `paint`).
- `queue:status` → `{ size, pref, waitSec, radius? }`. `size` is the whole
  open queue. `radius` is present iff the entry is currently
  **paint-eligible** (see below) — same rounded studio-door number as
  today. Critic-side status loses nothing (it only ever had `size`).
- `match:start` gains `drafted: true` when the seated painter preferred
  judge. The critic `reveal` gains `drafted: true` when the seated critic
  preferred paint. Additive; clients show a toast.

### Preference tiers

`tier(pref)`: paint = 0, any = 1, judge = 2 (for painting);
the jury mirror is judge = 0, any = 1, paint = 2. "any" sits in the middle
of both ladders: never drafted *against* a preference, always behind those
who asked for the seat.

### Painter eligibility — the jury reserve

Pairing someone as a painter consumes a potential juror, and every ranked
match needs 3. Before each pairing pass compute:

```
pendingJurySeats = Σ over live ranked matches (phase drawing or rating)
                   of max(0, 3 − seated critics)
```

Build the **jury reserve order**: judge-prefs FIFO, then any-prefs FIFO
(paint-prefs are never reserved — refusing someone their stated preference
to protect jury supply would invert the whole contract; an all-paint crowd
producing jury-less matches is exactly the old two-queue behavior). The
first `pendingJurySeats` entries of that list are **reserved** — not
paint-eligible this pass. This is the starvation guard: three judge-prefs
waiting while a duel is being painted are exactly the jury that duel is
about to need; the matcher must not pair two of them as painters.

The reserve is **iterative within a pairing pass**: every pair the pass
forms is a new match that will need a jury, so committing a pair adds 3 to
`pendingJurySeats` and re-reserves the remaining pool before the next pair
is considered (`choosePairs(entries, { pendingJurySeats })` owns this).
Without that, one pass over five "any" players would greedily form two
pairs and leave one juror for two matches.

Paint eligibility per entry:

- `paint`: always eligible.
- `any`: eligible unless reserved.
- `judge`: eligible only when unreserved **and** `waitSec ≥ FLEX_PAINT_SEC`
  (60) — a judge-pref is walked to an easel only after a real wait with no
  jury work in sight.

`choosePairs` runs on eligible entries only, with one scoring addition:

```
score = |mmrA − mmrB| + rematchPenalty + PREF_WEIGHT · (tierA + tierB)
```

`PREF_WEIGHT = 120`. Two willing painters at equal MMR distance always beat
a painter+any pair (+120) which beats pairing drafted judges (+240 each).
Feasibility (mutual radii, rematch hold) is unchanged — preference bends
choice among feasible pairs, never feasibility itself.

On join, order of service follows the preference: paint/any joiners run
`tryPair` first, then jury backfill; judge joiners run jury backfill first,
then (much later, via the tick) may pair. The pairing tick runs while the
open queue holds ≥ 2 entries of any kind — eligibility is time-dependent
(judge-prefs unlock at 60 s, reserves lift when matches finish), so the
tick cannot gate on the eligible count.

### Jury drafting

`choosePanel` candidates come from the whole open queue (minus the match's
painters). Candidate sort key becomes `(tainted, juryTier, seq)`:

- `tainted` first, exactly as today (integrity cooldown outranks comfort).
- `juryTier`: judge 0, any 1, paint 2.
- `seq`: FIFO within judge and any; **LIFO within paint** — when the jury
  must borrow a would-be painter, take the newest joiner. Long-waiting
  painters have the widest doors and are closest to pairing; yanking them
  is the least kind option.

The dried-anchor swap is unchanged and searches this same ordering (first
clean dried candidate). Seats always fill when anyone waits. Backfill after
a critic disconnect uses the same path.

Worked nights (pinned by tests):

- **5 × any**: the first pair forms; committing it raises the in-pass
  reserve to 3, which protects the other three — they seat the full jury
  at reveal instead of becoming a second, jury-less duel. Next round the
  finished painters queue into jury seats: the studio rotates.
- **3 × paint**: two pair; at reveal the third (sole candidate) is drafted
  to the clipboard with `drafted: true` — the exact night that used to end
  jury-less.
- **2 × judge, empty studio**: no easel demand, no jury demand. At 60 s
  both become paint-eligible and pair (+480 score is irrelevant with no
  alternative): the night bootstraps.
- **2 × judge while a duel is drawing**: `pendingJurySeats = 3` reserves
  both → they are *never* paired away; they judge the duel they were
  waiting for.

### UI

- **Lobby**: the two mode blobs become preference cards — same art, CTAs
  now "I'd rather paint" / "I'd rather judge" — plus a slim third button
  between the grid and the friend pool: "Deal me in anywhere" (any). All
  three call `onQueue(pref)`. Copy makes the contract explicit: the studio
  seats you where the night needs you, leaning your way.
- **QueueScreen**: one unified screen. Headline "Finding your seat in the
  studio…", a pref chip ("leaning: painting 🖌 / judging 👁 / anywhere 🎲"),
  the studio-door radius line when `radius` is present, and a small line
  "the studio may hand you the other seat if the night runs short". For
  `any`, show both rank badges compactly; otherwise the leaned side's badge.
- **Toasts** (App): on `match:start.drafted` — "Every easel counts tonight —
  the studio needed you painting!"; on `reveal.drafted` — "The jury was one
  good eye short — you're seated with a clipboard."
- **ResultsScreen**: "Ranked paint again" / "Judge ranked art" buttons now
  send prefs (`paint` / `judge`). Wording unchanged.

### Drivers & docs

- `e2e-smoke.js`: queue joins move to `pref` ("paint"/"judge"); one join
  keeps the legacy `role` form on purpose, asserting the alias works.
- `flood.js`: untouched (tournaments only).
- README: "Run it" + the 5-user recipe explain the single door and
  preferences; the studio-door paragraph in "Ranked ladder" gains the
  one-door sentence.

### Module layout

- `server/matchmaking.js` (pure): `prefTier`/`juryTier`, jury reserve
  ordering, `paintEligible(entries, { pendingJurySeats, flexSec })`,
  `choosePairs(entries, { pendingJurySeats })` with the iterative in-pass
  reserve and tier-weighted scoring, `choosePanel` with tier in the sort
  key, new constants `PREF_WEIGHT`, `FLEX_PAINT_SEC`.
- `server/game.js`: one `openQueue`, builds tagged entries (pref, tiers,
  waitSec), computes `pendingJurySeats`, service order on join, unified
  `queue:status`, drafted flags on `match:start`/`reveal`.
- `server.js`: passes `msg.pref ?? msg.role` through.

## Alternatives considered

1. **Keep two queues, add a third "either" button** — least churn, but the
   hard choice remains the default, the jury still starves when everyone
   picks paint, and "either" players would need ad-hoc plumbing into both
   queues anyway. Rejected: it is not the asked-for model.
2. **Chosen: one queue, preference tiers + jury reserve + last-resort
   drafting** — a page of pure logic on top of the existing matcher, keeps
   every studio-door rule, makes tiny nights self-balancing.
3. **Joint optimizer** — each tick, solve painter pairs and jury seats
   together maximizing completed-match quality. Strictly better in theory;
   at ≤ dozens of concurrent players the greedy tiers hit the same
   assignments, and the machinery (cost model, solver, tests) is out of all
   proportion. Rejected: YAGNI.

## Testing

- `matchmaking.test.js`: tier maps; `juryDraftOrder` (judge FIFO → any
  FIFO); `paintEligible` (reserve consumes judge then any in draft order;
  judge needs 60 s; paint always in); pair scoring prefers willing pairs
  (+120/+240 pins); `choosePanel` tier ordering, paint-LIFO, taint still
  dominates tiers, dried-anchor across tiers, seats always fill.
- `game.test.js`: alias normalization (`drawer`/`critic` joins still work —
  most existing tests pass unchanged through the aliases); the four worked
  nights above end-to-end over fake time (5×any rotation, 3×paint draft at
  reveal, 2×judge bootstrap at 60 s, 2×judge protected while a duel draws);
  unified `queue:status` (size counts everyone, radius only when
  paint-eligible); drafted flags on both payloads; join service order
  (judge joiner backfills a starving jury before any pairing runs).
- `e2e-smoke.js` run live: ranked flow works on the pref protocol, one
  legacy-alias join asserted.
- Full `npm test` green; `npm run build` clean.

## Risks

- Drafting against preference can annoy; mitigations: drafts are last
  resort by construction (tiers + reserve + 60 s gate), always explained in
  UI copy, and a drafted seat still plays a full normal match (MMR applies
  to the seat actually played — that is the game).
- The reserve is computed from live ranked matches only; a reserve freed by
  an aborted match releases players on the next tick (2 s) — no starvation.
- `queue:status.size` semantics change (whole open queue, not per-role
  count). The client only ever displayed "creative souls in the studio", so
  the number gets *more* honest, not less.
- In-memory only, resets on restart — same as every other queue property.
