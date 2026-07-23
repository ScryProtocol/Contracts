# PvPaint 2 — Wet Ratings (MMR v2) design

Date: 2026-07-23
Scope: `pvpaint2/` only. Server rating math + wiring, small UI touches, docs, tests.

## Why

The v1 MMR math was carried into v2 unchanged. A deep dive found four real flaws:

1. **Painters converge slowly.** Flat Elo K=32 means a strong new account needs ~30
   ranked duels to escape 1200. There is no placement period and no uncertainty
   tracking, so a returning player is treated as a fully-known quantity.
2. **Margin is ignored.** The jury produces rich 0–10 means, but 9.5–2.0 and
   6.0–5.5 move ratings identically.
3. **Critic MMR is an XP counter, not a rating.** Fixed tiers (+10/+4/−4/−12,
   ±5 pick bonus) give any half-decent critic a positive expected delta at *any*
   rating, so every active critic inflates toward Master forever. The ladder
   cannot rank critics; it ranks playtime.
4. **Critic consensus is self-referential and pick credit is blunt.** A critic is
   scored against a mean that includes their own card (with 2 critics, half the
   consensus *is* them), and the flat ±5 winner-pick bonus punishes a wrong call
   on a 5.1-vs-5.0 nail-biter as hard as missing a blowout.

Minor: painter deltas are rounded per-side, and JS `Math.round(±0.5)` asymmetry
injects +1 net MMR on half-point cases (slow inflation).

## Goals

- Painter ratings that place new players fast, then stabilise; uncertainty that
  grows back with inactivity; margin-of-victory as a bounded signal.
- Critic ratings with an equilibrium: your MMR converges to your accuracy level
  and stays there. Climbing to Diamond+ requires sustained near-consensus work.
- Keep the game's contracts: same rank ladder, same results/profile/leaderboard
  payload keys (additive only), friend games and tournaments stay 100% MMR-free,
  match *outcome* math (panel mean, tie epsilon, winner) unchanged.
- Everything pure and unit-tested in `server/mmr.js`, including convergence /
  no-inflation simulations.

## Non-goals

- No matchmaking changes (closest-pair stays), no seasons/resets, no decay cron
  (inactivity is handled lazily at update time), no DB change (JSON store),
  no visual redesign (one small "still wet" chip only).

## Product framing: wet paint

Fresh ratings are **wet** — they move in big smears while the system finds your
level. They **dry** as you play (smaller, steadier moves). Left untouched for
months, paint softens and re-wets a little. UI shows a tiny "still wet" note on
rank badges while a rating is provisional.

## Design

### Painter MMR — Glicko-lite + margin multiplier

Per-user state (new): `drawerRd` (rating deviation, starts 200, clamped
[60, 200], stored to 0.1), `lastDrawerRankedAt` (ISO string | null).

Constants: `Q = ln(10)/400`. `RD_INIT = 200`, `RD_FLOOR = 60`, `RD_CEIL = 200`,
re-wet rate `RD_REWET = 100` (rd² grows by 100/day idle → 60 re-wets to ~112
after 90 days, full 200 after ~1 year).

Update on ranked finalize (skipped when winner is `unrated`):

- Pre-inflate both RDs for idle time: `rd = min(RD_CEIL, sqrt(rd² + RD_REWET·days))`
  (`days` from `lastDrawerRankedAt`; null → no inflation).
- Standard Glicko-1 single-match update for each painter against the other:
  `g(rd) = 1/sqrt(1 + 3Q²rd²/π²)`,
  `E = 1/(1 + 10^(−g(rdOpp)·(r−rOpp)/400))`,
  `d² = 1/(Q²·g(rdOpp)²·E·(1−E))`,
  `step = Q/(1/rd² + 1/d²) · g(rdOpp) · (s − E)` with s ∈ {1, 0.5, 0},
  `rd' = sqrt(1/(1/rd² + 1/d²))` clamped to [RD_FLOOR, RD_CEIL].
- Margin multiplier on the rating step only (never on rd):
  `mov(margin) = 0.85 + 0.3·min(margin, 4)/4` → bounded [0.85, 1.15],
  margin = |scoreA − scoreB| of the panel means.
- `delta = round(step · mov)`; `mmr' = max(0, round(mmr + delta))`. Deltas are
  per-player (Glicko is not zero-sum); the old rounding-drift concern is moot.
- `lastDrawerRankedAt = now` for both painters.

Worked numbers (validated in tests): two fresh accounts (1200, rd 200), 7–4
verdict → winner ≈ +85, loser ≈ −85, rd → ~179.9. Two dried veterans (rd 60),
even ratings → ±10 (±8 squeaker … ±11 blowout). 400-gap upset at rd 60 → ±18.
Beating a still-wet opponent (rd 200) as a dry player → +9, dampened by
g(rdOpp) because their rating is noise. Ties between equal ratings still move
nothing; a favorite bleeds on a tie exactly as before, scaled 0.85.

Provisional flag: `drawerProvisional = drawerRd > 100` ("still wet"; roughly the
first dozen ranked duels, or after ~3 months idle).

### Critic MMR — performance vs. expectation

No RD; critic skill is measured every match on an absolute accuracy scale, so
an Elo-style "expected performance that rises with rating" gives an equilibrium
and kills inflation. Requires ≥2 critic cards, as today. Match outcome for the
painters keeps the **full-panel** mean; only critic judging changes.

Per ranked match with n ≥ 2 rated cards, for critic i:

- **Leave-one-out consensus**: `loo = mean of the other n−1 cards` (n=2 → the
  other critic's card). `err = (|ΔA| + |ΔB|)/2` vs `loo` (same err field as
  today, now honest).
- **Accuracy performance**: `pAcc = max(0, 1 − err/3)`.
- **Verdict credit**, weighted by how decisive the panel was:
  `w = min(1, margin/2)` (margin = full-panel |scoreA−scoreB|);
  `pickScore` = 1 if the critic's own card picks the panel winner, 0.5 if their
  card is a tie, 0 otherwise; a panel tie → neutral 0.5 for everyone.
  `pVerdict = 0.5 + (pickScore − 0.5)·w`.
- **Blend**: `P = 0.7·pAcc + 0.3·pVerdict` ∈ [0, 1].
- **Expected performance** from current rating:
  `E(mmr) = 0.35 + 0.6/(1 + 10^((2000 − mmr)/1000))`
  → E(1200)=0.43, E(2000)=0.65, E(2800)=0.87, E(3600)=0.94.
- **Update**: `K = 40` while `criticMatches < 12` (still wet), else `20`;
  thin-panel damping ×0.5 when n = 2;
  `delta = round(K · damp · (P − E(mmr)))`, floored at 0 MMR.

Equilibria (asserted by simulation tests): an average critic (err ≈ 1.2, 70%
right calls) plateaus around Gold; a sharp critic (err ≈ 0.5) around Platinum–
Diamond; only sustained near-perfect consensus work (P ≥ 0.94) grinds into
Master/GM; a careless critic sinks toward Iron instead of everyone rising
forever. A fresh critic's perfect card is worth about +23; a wrong-way sloppy
card about −17 — same emotional range as today.

Provisional flag: `criticProvisional = criticMatches < 12`.

### Store & migration (`server/store.js`)

`migrateUser` gains: `drawerRd` default `clamp(200 − 10·drawerMatches, 60, 200)`
(veterans start dry-ish, fresh users wet), `lastDrawerRankedAt` default null.
Signup (`server.js`) creates users with `drawerRd: 200, lastDrawerRankedAt: null`.

### API/payload changes (additive only)

- `publicUser` (game.js), `publicProfileUser` (profiles.js), `/api/leaderboards`
  rows: add `drawerProvisional`, `criticProvisional` (and `drawerRd` on the
  profile for the curious).
- `results` payload: keys unchanged; deltas simply get bigger while wet. Critic
  entries keep `err/pick/correctPick/mmrDelta` (err now vs LOO consensus).

### UI (small)

- `RankBadge` gets a `wet` prop → appends "· still wet" to the MMR small-print
  (and a title on compact badges).
- Lobby self-badges, ProfileScreen ladder cards, and Leaderboard tier cells pass
  the new flags. Nothing else moves.

### Docs

README: rewrite "How scoring works" with wet-ratings copy + the new critic
model; note in "Ranked ladder" that new accounts start wet (1200 ± big early
moves). Everything else stands.

## Alternatives considered

1. **Tune-up only** (adaptive K by games played + LOO consensus): least churn,
   but leaves critic inflation (smaller, still unbounded) and no uncertainty
   model. Rejected: doesn't meet "way better".
2. **Chosen**: Glicko-lite painters + performance-Elo critics + margin credit.
   Fixes all four flaws with ~150 lines of pure math, still explainable in a
   README paragraph.
3. **Full Glicko-2 / TrueSkill + seasons + decay cron**: strictly more machinery
   (volatility tuning, rating periods, scheduled jobs) for marginal gain at this
   population size. Rejected: YAGNI.

## Testing

- `mmr.test.js` (rewrite/extend): g-factor monotonicity; wet-vs-dry step sizes
  (fresh even match ≈ ±85 at 7–4, dry even ≈ ±10, 400-gap upset ≈ ±18); RD
  shrinks monotonically to the floor and re-wets with idle days; MOV bounds;
  tie semantics; **painter convergence sim** (true skills 400 apart, seeded PRNG
  → wet ratings land within ~1 division inside ~15 games); LOO consensus; margin-
  weighted verdict credit incl. panel-tie neutrality and tie-card handling;
  expected-performance curve anchors; thin-panel damping; **critic no-inflation
  sim** (average critic over 300 matches stays bounded near Gold; sharp critic
  converges high; sloppy critic sinks); floor at 0.
- `game.test.js`: updated finalize expectations (new delta magnitudes), friend
  matches still zero-delta, single-card matches still no critic delta, payload
  keys + provisional flags, counters unchanged.
- `store.test.js`: migration defaults (wet fresh users, dry veterans, legacy Elo
  fields still honoured). `profiles.test.js`: flags present.
- `e2e-smoke.js`: first-match assertion updated from ±16 to the new wet delta;
  tournament/friendly MMR-freeze assertions unchanged (must keep passing).
- Full suite `npm test`, then live `e2e-smoke.js`, then a `flood.js` night.

## Risks

- Big wet deltas (±85 first duel) are intentional but startling → mitigated by
  the "still wet" chip and README copy.
- Constants are hand-tuned → pinned by simulation tests so future edits that
  break convergence or reintroduce inflation fail loudly.
