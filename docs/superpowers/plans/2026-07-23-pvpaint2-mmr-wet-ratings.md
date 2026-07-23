# PvPaint 2 Wet Ratings (MMR v2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace PvPaint 2's flat-K Elo painter MMR and inflationary fixed-tier critic MMR with Glicko-lite "wet" ratings (rating + deviation, margin-of-victory) and a performance-vs-expectation critic model with leave-one-out consensus.

**Architecture:** All math stays pure in `server/mmr.js` (new functions added first, legacy `drawerDeltas`/`criticAccuracy` retired when `server/game.js` is rewired). `store.js`/`server.js` add two persisted painter fields (`drawerRd`, `lastDrawerRankedAt`). Payloads only gain fields (`drawerProvisional`, `criticProvisional`, `drawerRd`); no key changes. Tiny UI touch: a "still wet" note on `RankBadge`.

**Tech Stack:** Node ESM, `node --test` (`npm test` runs `server/*.test.js`), Express + ws server, React/Vite client. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-07-23-pvpaint2-mmr-wet-ratings-design.md`

## Global Constraints

- Everything below happens inside `/workspaces/Contracts/pvpaint2/`.
- Friend games and tournaments must never change any MMR field — existing tests enforce this; do not touch `server/tourney*.js`.
- Match outcome math (full-panel mean, `TIE_EPS = 0.005`, winner) is unchanged.
- Results/profile/leaderboard payload keys are additive-only.
- Constants (copy exactly): `RD_INIT = 200`, `RD_FLOOR = 60`, `RD_CEIL = 200`, `RD_REWET_PER_DAY = 100` (rd² per idle day), `PROVISIONAL_RD = 100`, `CRITIC_WET_MATCHES = 12`, critic K wet/dry `40`/`20`, thin-panel (n=2) damp `×0.5`, accuracy span `err/3`, blend `0.7·accuracy + 0.3·verdict`, expected curve `0.35 + 0.6/(1 + 10^((2000 − mmr)/1000))`, margin multiplier `0.85 + 0.3·min(margin,4)/4`.
- Every task ends with the full suite green: `npm test` from `pvpaint2/`.
- Commit after every task (repo convention: commit directly on `main`, staging only the files listed in the task).

---

### Task 1: Painter Glicko-lite core in `server/mmr.js`

**Files:**
- Modify: `pvpaint2/server/mmr.js` (add functions/constants; do NOT remove `K`, `drawerDeltas`, `criticAccuracy` yet — `game.js` still imports them)
- Test: `pvpaint2/server/mmr.test.js` (append tests)

**Interfaces:**
- Consumes: existing `expectedScore(mmrA, mmrB)` (extended, back-compatible), `MMR_FLOOR`.
- Produces (used by Tasks 3–4):
  - `RD_INIT`, `RD_FLOOR`, `RD_CEIL`, `PROVISIONAL_RD` (exported numbers)
  - `gFactor(rd) -> number`
  - `movMultiplier(margin) -> number` in [0.85, 1.15]
  - `rewetRd(rd, idleDays) -> number` (unrounded)
  - `painterUpdate(self, opp, s, margin) -> { mmr, rd, delta }` where `self`/`opp` are `{ mmr, rd }`, `s ∈ {1, 0.5, 0}`; `mmr` int ≥ 0, `rd` clamped [60, 200] rounded to 0.1, `delta = mmr − round(self.mmr)` (post-floor honest)
  - `isProvisionalRd(rd) -> boolean` (missing/non-finite rd counts as `RD_INIT`)

- [ ] **Step 1: Baseline — confirm the suite is green before touching anything**

Run: `cd /workspaces/Contracts/pvpaint2 && npm test 2>&1 | tail -5`
Expected: all pass, 0 fail. If not green, stop and report.

- [ ] **Step 2: Append failing painter tests to `server/mmr.test.js`**

Add to the import at the top of the file (keep existing names):

```js
import {
  RANKS, expectedScore, drawerDeltas, matchScores, pickWinner,
  criticAccuracy, applyMmr, isValidScore, rankForMmr,
  RD_INIT, RD_FLOOR, PROVISIONAL_RD,
  gFactor, movMultiplier, rewetRd, painterUpdate, isProvisionalRd,
} from "./mmr.js";
```

Append at the end of the file:

```js
test("gFactor: 1 at rd 0, shrinks as uncertainty grows", () => {
  assert.equal(gFactor(0), 1);
  assert.ok(Math.abs(gFactor(60) - 0.9823) < 0.001);
  assert.ok(Math.abs(gFactor(200) - 0.8443) < 0.001);
  assert.ok(gFactor(200) < gFactor(100) && gFactor(100) < gFactor(60));
});

test("expectedScore stays back-compatible and dampens toward 0.5 vs wet opponents", () => {
  assert.equal(expectedScore(1500, 1500, 200), 0.5);
  const dry = expectedScore(1600, 1400);
  const vsWet = expectedScore(1600, 1400, 200);
  assert.ok(vsWet < dry && vsWet > 0.5);
});

test("movMultiplier is bounded [0.85, 1.15]", () => {
  assert.equal(movMultiplier(0), 0.85);
  assert.equal(movMultiplier(2), 1);
  assert.equal(movMultiplier(4), 1.15);
  assert.equal(movMultiplier(10), 1.15);
  assert.equal(movMultiplier(-3), 0.85);
});

test("rewetRd: idle paint softens, capped at RD_CEIL", () => {
  assert.equal(rewetRd(60, 0), 60);
  assert.ok(Math.abs(rewetRd(60, 90) - 112.2497) < 0.01);
  assert.equal(rewetRd(60, 3650), 200);
  assert.equal(rewetRd(150, 0), 150);
});

test("wet ratings move in smears, dry ratings in steady strokes", () => {
  const wet = painterUpdate({ mmr: 1200, rd: 200 }, { mmr: 1200, rd: 200 }, 1, 3);
  assert.equal(wet.delta, 85);
  assert.equal(wet.mmr, 1285);
  assert.equal(wet.rd, 179.9);
  const wetLoss = painterUpdate({ mmr: 1200, rd: 200 }, { mmr: 1200, rd: 200 }, 0, 3);
  assert.equal(wetLoss.delta, -85);
  const dry = painterUpdate({ mmr: 1500, rd: 60 }, { mmr: 1500, rd: 60 }, 1, 3);
  assert.equal(dry.delta, 11);
  assert.equal(dry.rd, 60); // floor holds
});

test("dry upsets pay ±18 at a 400 gap; ties between equals move nothing", () => {
  const up = painterUpdate({ mmr: 1400, rd: 60 }, { mmr: 1800, rd: 60 }, 1, 2);
  const fav = painterUpdate({ mmr: 1800, rd: 60 }, { mmr: 1400, rd: 60 }, 0, 2);
  assert.equal(up.delta, 18);
  assert.equal(fav.delta, -18);
  const tie = painterUpdate({ mmr: 1500, rd: 60 }, { mmr: 1500, rd: 60 }, 0.5, 0);
  assert.equal(tie.delta, 0);
});

test("beating a still-wet opponent pays less than beating a dry one", () => {
  const vsWet = painterUpdate({ mmr: 1500, rd: 60 }, { mmr: 1500, rd: 200 }, 1, 2);
  const vsDry = painterUpdate({ mmr: 1500, rd: 60 }, { mmr: 1500, rd: 60 }, 1, 2);
  assert.equal(vsWet.delta, 9);
  assert.equal(vsDry.delta, 10);
});

test("painterUpdate floors at 0 with an honest delta", () => {
  const smacked = painterUpdate({ mmr: 5, rd: 60 }, { mmr: 5, rd: 60 }, 0, 3);
  assert.equal(smacked.mmr, 0);
  assert.equal(smacked.delta, -5);
});

test("isProvisionalRd: wet above 100, missing rd counts as fresh paint", () => {
  assert.equal(isProvisionalRd(200), true);
  assert.equal(isProvisionalRd(100.1), true);
  assert.equal(isProvisionalRd(100), false);
  assert.equal(isProvisionalRd(60), false);
  assert.equal(isProvisionalRd(undefined), true);
});

test("wet ratings converge: an 8-painter pool sorts itself", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const truth = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700];
  const pool = truth.map((t) => ({ t, mmr: 1200, rd: RD_INIT }));
  for (let round = 0; round < 200; round++) {
    const i = Math.floor(rnd() * 8);
    let j = Math.floor(rnd() * 8);
    if (j === i) j = (j + 1) % 8;
    const [pi, pj] = [pool[i], pool[j]];
    const pWin = 1 / (1 + 10 ** ((pj.t - pi.t) / 400));
    const iWins = rnd() < pWin;
    const margin = Math.min(6, Math.abs(pi.t - pj.t) / 150 + rnd() * 2);
    const a = { mmr: pi.mmr, rd: pi.rd };
    const b = { mmr: pj.mmr, rd: pj.rd };
    const ni = painterUpdate(a, b, iWins ? 1 : 0, margin);
    const nj = painterUpdate(b, a, iWins ? 0 : 1, margin);
    Object.assign(pi, { mmr: ni.mmr, rd: ni.rd });
    Object.assign(pj, { mmr: nj.mmr, rd: nj.rd });
  }
  const sorted = [...pool].sort((x, y) => y.mmr - x.mmr);
  assert.ok(sorted.slice(0, 2).some((p) => p.t === 1700), "true best in top 2");
  assert.ok(sorted.slice(-2).some((p) => p.t === 1000), "true worst in bottom 2");
  assert.ok(sorted[0].mmr - sorted[7].mmr > 250, `spread ${sorted[0].mmr - sorted[7].mmr}`);
  assert.ok(pool.every((p) => p.rd < 100), "everyone dried out");
});
```

- [ ] **Step 3: Run to verify the new tests fail**

Run: `npm test 2>&1 | tail -15`
Expected: FAIL — `SyntaxError`-style import failure (`RD_INIT` not exported) or the new tests erroring; the pre-existing tests must not be the ones failing.

- [ ] **Step 4: Implement the painter core in `server/mmr.js`**

Replace the top block (lines 1–5: `INITIAL_MMR` … `TIE_EPS`) with:

```js
export const INITIAL_MMR = 1200;
export const MMR_FLOOR = 0;
export const K = 32;

// Wet-paint rating deviation (Glicko-lite): fresh paint moves in smears,
// dries as you play, and softens again if the easel sits untouched.
export const RD_INIT = 200;
export const RD_FLOOR = 60;
export const RD_CEIL = 200;
export const RD_REWET_PER_DAY = 100; // rd² regained per idle day
export const PROVISIONAL_RD = 100;   // wetter than this = "still wet"

const TIE_EPS = 0.005;
const Q = Math.LN10 / 400;
```

Then replace the existing `expectedScore` function with, and add below it:

```js
export function gFactor(rd) {
  return 1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (Math.PI * Math.PI));
}

export function expectedScore(mmrA, mmrB, rdB = 0) {
  return 1 / (1 + 10 ** ((gFactor(rdB) * (mmrB - mmrA)) / 400));
}

export function movMultiplier(margin) {
  const m = Math.max(0, Math.min(4, Number(margin) || 0));
  return 0.85 + 0.3 * (m / 4);
}

export function rewetRd(rd, idleDays) {
  const days = Math.max(0, Number(idleDays) || 0);
  return Math.min(RD_CEIL, Math.sqrt(rd * rd + RD_REWET_PER_DAY * days));
}

export function isProvisionalRd(rd) {
  return (Number.isFinite(rd) ? rd : RD_INIT) > PROVISIONAL_RD;
}

// One Glicko-lite match update for `self` against `opp` ({mmr, rd} each).
// s: 1 win, 0.5 tie, 0 loss; margin: |panel scoreA - scoreB| scales only
// the rating step (bounded by movMultiplier), never the deviation.
export function painterUpdate(self, opp, s, margin) {
  const g = gFactor(opp.rd);
  const e = expectedScore(self.mmr, opp.mmr, opp.rd);
  const dSq = 1 / (Q * Q * g * g * e * (1 - e));
  const denom = 1 / (self.rd * self.rd) + 1 / dSq;
  const step = (Q / denom) * g * (s - e);
  const mmr = Math.max(MMR_FLOOR, Math.round(self.mmr + step * movMultiplier(margin)));
  const rd = Math.round(Math.max(RD_FLOOR, Math.min(RD_CEIL, Math.sqrt(1 / denom))) * 10) / 10;
  return { mmr, rd, delta: mmr - Math.round(self.mmr) };
}
```

(Leave `drawerDeltas`, `criticAccuracy`, `K`, and everything else untouched for now.)

- [ ] **Step 5: Run the suite**

Run: `npm test 2>&1 | tail -5`
Expected: PASS, 0 fail (old `expectedScore symmetry` test must still pass — the `rdB = 0` default keeps it identical).

- [ ] **Step 6: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/mmr.js pvpaint2/server/mmr.test.js && git commit -m "feat(pvpaint2): glicko-lite wet-rating core for painters"
```

---

### Task 2: Critic performance core in `server/mmr.js`

**Files:**
- Modify: `pvpaint2/server/mmr.js` (append; still don't remove legacy)
- Test: `pvpaint2/server/mmr.test.js` (append)

**Interfaces:**
- Consumes: `pickWinner` (existing), Task 1 nothing.
- Produces (used by Task 4):
  - `CRITIC_WET_MATCHES` (exported number, 12)
  - `looConsensus(ratings, index) -> { scoreA, scoreB }` (means of the *other* cards, 2dp)
  - `criticPerformance(rating, loo, final) -> { err, pick, correctPick, perf }` (`err` 2dp vs `loo`; `perf ∈ [0,1]`)
  - `expectedCriticPerformance(mmr) -> number`
  - `criticDelta({ mmr, matches, perf, panelSize }) -> integer`

- [ ] **Step 1: Append failing critic tests to `server/mmr.test.js`**

Extend the import with `CRITIC_WET_MATCHES, looConsensus, criticPerformance, expectedCriticPerformance, criticDelta`. Append:

```js
test("looConsensus averages everyone else's card", () => {
  const cards = [
    { scoreA: 8, scoreB: 4 },
    { scoreA: 7, scoreB: 5 },
    { scoreA: 6, scoreB: 3 },
  ];
  assert.deepEqual(looConsensus(cards, 0), { scoreA: 6.5, scoreB: 4 });
  assert.deepEqual(looConsensus(cards, 2), { scoreA: 7.5, scoreB: 4.5 });
  assert.deepEqual(looConsensus(cards.slice(0, 2), 0), { scoreA: 7, scoreB: 5 });
});

test("criticPerformance blends accuracy with margin-weighted verdict credit", () => {
  const final = { scoreA: 7, scoreB: 4, winner: "A" };
  const good = criticPerformance({ scoreA: 8, scoreB: 4 }, { scoreA: 6.5, scoreB: 4 }, final);
  assert.equal(good.err, 0.75);
  assert.equal(good.correctPick, true);
  assert.ok(Math.abs(good.perf - 0.825) < 1e-9);

  const wrongWay = criticPerformance({ scoreA: 4, scoreB: 8 }, { scoreA: 7, scoreB: 4 }, final);
  assert.equal(wrongWay.err, 3.5);
  assert.equal(wrongWay.pick, "B");
  assert.equal(wrongWay.correctPick, false);
  assert.equal(wrongWay.perf, 0);

  const tieCard = criticPerformance({ scoreA: 6, scoreB: 6 }, { scoreA: 7, scoreB: 4 }, final);
  assert.equal(tieCard.pick, "tie");
  assert.ok(Math.abs(tieCard.perf - (0.7 * 0.5 + 0.3 * 0.5)) < 1e-9);
});

test("verdict credit fades on nail-biters and goes neutral on panel ties", () => {
  const narrow = { scoreA: 6.1, scoreB: 6, winner: "A" };
  const wrongNarrow = criticPerformance({ scoreA: 6, scoreB: 6.5 }, { scoreA: 6.15, scoreB: 5.75 }, narrow);
  // w = 0.05 -> pVerdict 0.475: barely punished for a coin-flip call
  assert.ok(Math.abs((wrongNarrow.perf - 0.7 * Math.max(0, 1 - wrongNarrow.err / 3)) / 0.3 - 0.475) < 1e-9);

  const tieFinal = { scoreA: 6, scoreB: 6, winner: "tie" };
  const bold = criticPerformance({ scoreA: 8, scoreB: 4 }, { scoreA: 5, scoreB: 7 }, tieFinal);
  assert.equal(bold.correctPick, false);
  assert.ok(Math.abs(bold.perf - (0.7 * Math.max(0, 1 - bold.err / 3) + 0.3 * 0.5)) < 1e-9);
});

test("expectedCriticPerformance rises with rating", () => {
  assert.ok(Math.abs(expectedCriticPerformance(1200) - 0.4321) < 0.001);
  assert.equal(expectedCriticPerformance(2000), 0.65);
  assert.ok(Math.abs(expectedCriticPerformance(3600) - 0.9353) < 0.001);
});

test("criticDelta: wet K, dry K, thin-panel damping", () => {
  assert.equal(criticDelta({ mmr: 1200, matches: 0, perf: 1, panelSize: 3 }), 23);
  assert.equal(criticDelta({ mmr: 1200, matches: 0, perf: 0, panelSize: 3 }), -17);
  assert.equal(criticDelta({ mmr: 1200, matches: CRITIC_WET_MATCHES, perf: 1, panelSize: 3 }), 11);
  assert.equal(criticDelta({ mmr: 1200, matches: 0, perf: 1, panelSize: 2 }), 11);
});

test("critic ladder has an equilibrium instead of infinite inflation", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const simulate = (avgErr, pickSkill) => {
    let mmr = 1200;
    const history = [];
    for (let i = 0; i < 300; i++) {
      const err = avgErr * (0.4 + 1.2 * rnd());
      const w = Math.min(1, (rnd() * 4) / 2);
      const right = rnd() < pickSkill;
      const perf = 0.7 * Math.max(0, 1 - err / 3) + 0.3 * (0.5 + ((right ? 1 : 0) - 0.5) * w);
      mmr = Math.max(0, mmr + criticDelta({ mmr, matches: i, perf, panelSize: 3 }));
      history.push(mmr);
    }
    return { mmr, drift: mmr - history[199] };
  };
  const average = simulate(1.2, 0.7);
  const sharp = simulate(0.5, 0.95);
  const sloppy = simulate(2.5, 0.5);
  assert.ok(average.mmr > 1400 && average.mmr < 2400, `average settles mid-ladder, got ${average.mmr}`);
  assert.ok(Math.abs(average.drift) < 100, `no late drift, got ${average.drift}`);
  assert.ok(sharp.mmr > 2400, `sharp critic climbs, got ${sharp.mmr}`);
  assert.ok(sloppy.mmr < 700, `sloppy critic sinks, got ${sloppy.mmr}`);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test 2>&1 | tail -10`
Expected: FAIL — import error for `looConsensus` etc.

- [ ] **Step 3: Implement in `server/mmr.js`**

Add near the other constants:

```js
// Critic performance model: your card is judged against the *other* judges
// (leave-one-out), blended with margin-weighted verdict credit, and compared
// to what a critic of your rating is expected to score. Equilibrium, not XP.
export const CRITIC_WET_MATCHES = 12;
const CRITIC_K_WET = 40;
const CRITIC_K_DRY = 20;
const CRITIC_ERR_SPAN = 3;
const CRITIC_ACC_WEIGHT = 0.7;
```

Add after `criticAccuracy` (which stays for now):

```js
export function looConsensus(ratings, index) {
  const others = ratings.filter((_, i) => i !== index);
  const n = others.length;
  return {
    scoreA: +(others.reduce((sum, r) => sum + r.scoreA, 0) / n).toFixed(2),
    scoreB: +(others.reduce((sum, r) => sum + r.scoreB, 0) / n).toFixed(2),
  };
}

export function criticPerformance(rating, loo, final) {
  const err = +(
    (Math.abs(rating.scoreA - loo.scoreA) + Math.abs(rating.scoreB - loo.scoreB)) / 2
  ).toFixed(2);
  const pAcc = Math.max(0, 1 - err / CRITIC_ERR_SPAN);
  const pick = pickWinner(rating.scoreA, rating.scoreB);
  const correctPick = pick === final.winner;
  let pVerdict = 0.5;
  if (final.winner === "A" || final.winner === "B") {
    const w = Math.min(1, Math.abs(final.scoreA - final.scoreB) / 2);
    const pickScore = correctPick ? 1 : pick === "tie" ? 0.5 : 0;
    pVerdict = 0.5 + (pickScore - 0.5) * w;
  }
  const perf = CRITIC_ACC_WEIGHT * pAcc + (1 - CRITIC_ACC_WEIGHT) * pVerdict;
  return { err, pick, correctPick, perf };
}

export function expectedCriticPerformance(mmr) {
  return 0.35 + 0.6 / (1 + 10 ** ((2000 - mmr) / 1000));
}

export function criticDelta({ mmr, matches, perf, panelSize }) {
  const k = matches < CRITIC_WET_MATCHES ? CRITIC_K_WET : CRITIC_K_DRY;
  const damp = panelSize === 2 ? 0.5 : 1;
  return Math.round(k * damp * (perf - expectedCriticPerformance(mmr)));
}
```

- [ ] **Step 4: Run the suite**

Run: `npm test 2>&1 | tail -5`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/mmr.js pvpaint2/server/mmr.test.js && git commit -m "feat(pvpaint2): critic performance-vs-expectation core"
```

---

### Task 3: Persist wet-paint fields — store migration + signup

**Files:**
- Modify: `pvpaint2/server/store.js` (migrateUser)
- Modify: `pvpaint2/server.js` (register handler ~line 74, import ~top)
- Test: `pvpaint2/server/store.test.js` (append)

**Interfaces:**
- Consumes: `RD_INIT`, `RD_FLOOR` from Task 1.
- Produces: every user object in `store.data.users` has finite `drawerRd` and a `lastDrawerRankedAt` (ISO string or null). Fresh signups: `drawerRd: RD_INIT`, `lastDrawerRankedAt: null`.

- [ ] **Step 1: Append failing migration tests to `server/store.test.js`**

The file's helper is `tmpFile()`; note existing migration tests first do `createStore(file).flush()` to create the parent directory before `writeFileSync` — copy that pattern exactly. Append:

```js
test("migration wets fresh users and keeps veterans dry", () => {
  const file = tmpFile();
  const seed = createStore(file);
  seed.flush();
  writeFileSync(file, JSON.stringify({
    users: {
      fresh: { id: "fresh", username: "fresh", drawerMmr: 1200, criticMmr: 1200 },
      mid: { id: "mid", username: "mid", drawerMmr: 1400, criticMmr: 1200, drawerMatches: 5 },
      vet: { id: "vet", username: "vet", drawerMmr: 1900, criticMmr: 1500, drawerMatches: 20 },
      kept: { id: "kept", username: "kept", drawerMmr: 1500, criticMmr: 1500, drawerRd: 87.3, lastDrawerRankedAt: "2026-07-01T00:00:00.000Z" },
    },
    tokens: {},
    matches: [],
  }));
  const store = createStore(file);
  assert.equal(store.data.users.fresh.drawerRd, 200);
  assert.equal(store.data.users.fresh.lastDrawerRankedAt, null);
  assert.equal(store.data.users.mid.drawerRd, 150);
  assert.equal(store.data.users.vet.drawerRd, 60);
  assert.equal(store.data.users.kept.drawerRd, 87.3);
  assert.equal(store.data.users.kept.lastDrawerRankedAt, "2026-07-01T00:00:00.000Z");
});
```

Also extend the existing test `legacy Elo fields migrate to MMR without losing ratings` with one line after its drawerMmr assert: `assert.equal(store.data.users.u1.drawerRd, 200);`.

- [ ] **Step 2: Run to verify failure**

Run: `npm test 2>&1 | tail -8`
Expected: FAIL — `drawerRd` is `undefined`.

- [ ] **Step 3: Implement migration in `server/store.js`**

Change the import line to:

```js
import { INITIAL_MMR, RD_INIT, RD_FLOOR } from "./mmr.js";
```

In `migrateUser`, move the `drawerMatches` normalization up and add rd defaults, so the function body becomes:

```js
function migrateUser(user) {
  if (!Number.isFinite(user.drawerMmr)) {
    user.drawerMmr = Number.isFinite(user.drawerElo) ? user.drawerElo : INITIAL_MMR;
  }
  if (!Number.isFinite(user.criticMmr)) {
    user.criticMmr = Number.isFinite(user.criticElo) ? user.criticElo : INITIAL_MMR;
  }
  user.drawerMatches = Number.isFinite(user.drawerMatches) ? user.drawerMatches : 0;
  user.drawerWins = Number.isFinite(user.drawerWins) ? user.drawerWins : 0;
  user.criticMatches = Number.isFinite(user.criticMatches) ? user.criticMatches : 0;
  if (!Number.isFinite(user.drawerRd)) {
    // veterans arrive with dried paint, fresh accounts fully wet
    user.drawerRd = Math.max(RD_FLOOR, Math.min(RD_INIT, RD_INIT - 10 * user.drawerMatches));
  }
  if (user.lastDrawerRankedAt === undefined) user.lastDrawerRankedAt = null;
  if (!Array.isArray(user.trophies)) user.trophies = [];
  delete user.drawerElo;
  delete user.criticElo;
}
```

- [ ] **Step 4: Add fields at signup in `server.js`**

Extend the mmr import (line ~10, currently `INITIAL_MMR, rankForMmr` — check exact names) with `RD_INIT`. In the `/api/register` handler, change the user literal to include the two fields:

```js
  store.data.users[id] = {
    id, username, passHash: hashPassword(password),
    drawerMmr: INITIAL_MMR, criticMmr: INITIAL_MMR,
    drawerRd: RD_INIT, lastDrawerRankedAt: null,
    drawerMatches: 0, drawerWins: 0, criticMatches: 0,
    trophies: [],
    createdAt: new Date().toISOString(),
  };
```

- [ ] **Step 5: Run the suite**

Run: `npm test 2>&1 | tail -5`
Expected: PASS, 0 fail.

- [ ] **Step 6: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/store.js pvpaint2/server/store.test.js pvpaint2/server.js && git commit -m "feat(pvpaint2): persist wet-paint rd fields with migration"
```

---

### Task 4: Rewire `server/game.js` finalize + retire legacy math

**Files:**
- Modify: `pvpaint2/server/game.js` (imports, `publicUser`, `finalize`, new `wetRd` helper)
- Modify: `pvpaint2/server/mmr.js` (delete `K`, `drawerDeltas`, `criticAccuracy`)
- Test: `pvpaint2/server/game.test.js` (fixture + expectation updates), `pvpaint2/server/mmr.test.js` (drop legacy tests)

**Interfaces:**
- Consumes: `painterUpdate`, `rewetRd`, `looConsensus`, `criticPerformance`, `criticDelta`, `RD_INIT`, `isProvisionalRd`, `CRITIC_WET_MATCHES` (Tasks 1–2), persisted fields (Task 3).
- Produces: `publicUser(id)` additionally returns `drawerProvisional`/`criticProvisional` booleans (consumed by server.js responses and Task 6 UI). Results payload keys unchanged; critic entries' `err` is now leave-one-out. `finalize` writes `drawerRd` + `lastDrawerRankedAt` on ranked painters and honest post-floor deltas.

- [ ] **Step 1: Update `server/game.test.js` fixtures and expectations (failing first)**

1a. In `makeUser`, add the two fields (dry veterans so numbers stay tame):

```js
function makeUser(id, over = {}) {
  return {
    id, username: id, passHash: "x",
    drawerMmr: 1500, criticMmr: 1500,
    drawerRd: 60, lastDrawerRankedAt: null,
    drawerMatches: 0, drawerWins: 0, criticMatches: 0,
    ...over,
  };
}
```

1b. In test `three ratings finalize: scores, MMR, ranks, store, cleanup` — panel is 8/4, 7/5, 6/3 → final 7 vs 4, margin 3, both painters dry (rd 60):

- `res.a.mmrDelta` → `11`; `res.b.mmrDelta` → `-11`
- `users.d1.drawerMmr` → `1511`; `users.d2.drawerMmr` → `1489`
- Replace the critic comment + assertions with:

```js
  // critic model: leave-one-out consensus, K=40 wet, E(1500)≈0.494
  // c1: err .75 vs (6.5,4), right pick, w=1 -> P=.825 -> +13
  // c2: err .75 vs (7,3.5)                 -> P=.825 -> +13
  // c3: err 1.5 vs (7.5,4.5)               -> P=.65  -> +6
  assert.equal(h.store.data.users.c1.criticMmr, 1513);
  assert.equal(h.store.data.users.c2.criticMmr, 1513);
  assert.equal(h.store.data.users.c3.criticMmr, 1506);
```

- `c1r.err` → `0.75`; `c1r.mmrDelta` → `13`
- Append at the end of the test (before the requeue check):

```js
  // wet-paint bookkeeping
  assert.equal(h.store.data.users.d1.drawerRd, 60);
  assert.ok(h.store.data.users.d1.lastDrawerRankedAt?.includes("T"));
  const pub = h.game.publicUser("d1");
  assert.equal(pub.drawerProvisional, false);
  assert.equal(pub.criticProvisional, true);
```

1c. In test `rate timer finalizes with partial ratings…` — single card 9/2 → margin 7 caps at 4 → mult 1.15 → `round(9.8938·1.15) = 11`:

- `users.d1.drawerMmr` → `1511`

1d. In test `tie: equal means, zero deltas, no wins` — append pinning tie-panel critic behavior (cards 5/5, 6/6, 7/7; c2's LOO is (6,6) → err 0 → P=0.85 → +14; c1/c3 err 1.5 → P=0.5 → +0):

```js
  assert.equal(h.store.data.users.c1.criticMmr, 1500);
  assert.equal(h.store.data.users.c2.criticMmr, 1514);
  assert.equal(h.store.data.users.c3.criticMmr, 1500);
```

1e. In test `friend code match uses invited critics and never changes MMR` — append:

```js
  assert.equal(h.store.data.users.d1.drawerRd, 60);
  assert.equal(h.store.data.users.d1.lastDrawerRankedAt, null);
```

- [ ] **Step 2: Run to verify the updated tests fail against old math**

Run: `npm test 2>&1 | tail -15`
Expected: FAIL — finalize assertions (±16 vs ±11 etc.).

- [ ] **Step 3: Rewire `server/game.js`**

3a. Replace the mmr import (lines 3–5) with:

```js
import {
  matchScores, applyMmr, isValidScore, rankForMmr,
  painterUpdate, rewetRd, looConsensus, criticPerformance, criticDelta,
  RD_INIT, isProvisionalRd, CRITIC_WET_MATCHES,
} from "./mmr.js";
```

3b. Below the `user`/`err` helpers inside `createGame`, add:

```js
  const DAY_MS = 86_400_000;
  // Idle paint softens: current rd, re-wetted for time away from ranked play.
  function wetRd(u) {
    const rd = Number.isFinite(u.drawerRd) ? u.drawerRd : RD_INIT;
    const last = u.lastDrawerRankedAt ? Date.parse(u.lastDrawerRankedAt) : NaN;
    if (!Number.isFinite(last)) return rd;
    return rewetRd(rd, (now() - last) / DAY_MS);
  }
```

3c. In `publicUser`, add two fields to the returned object:

```js
      drawerProvisional: isProvisionalRd(u.drawerRd),
      criticProvisional: u.criticMatches < CRITIC_WET_MATCHES,
```

3d. In `finalize`, replace the painter block (`if (match.mode === "ranked" && final.winner !== "unrated") { … }`) with:

```js
    if (match.mode === "ranked" && final.winner !== "unrated") {
      const margin = Math.abs(final.scoreA - final.scoreB);
      const sA = final.winner === "A" ? 1 : final.winner === "B" ? 0 : 0.5;
      const a = { mmr: uA.drawerMmr, rd: wetRd(uA) };
      const b = { mmr: uB.drawerMmr, rd: wetRd(uB) };
      const nextA = painterUpdate(a, b, sA, margin);
      const nextB = painterUpdate(b, a, 1 - sA, margin);
      aDelta = nextA.delta;
      bDelta = nextB.delta;
      const playedAt = new Date(now()).toISOString();
      Object.assign(uA, { drawerMmr: nextA.mmr, drawerRd: nextA.rd, lastDrawerRankedAt: playedAt });
      Object.assign(uB, { drawerMmr: nextB.mmr, drawerRd: nextB.rd, lastDrawerRankedAt: playedAt });
      uA.drawerMatches++;
      uB.drawerMatches++;
      if (final.winner === "A") uA.drawerWins++;
      if (final.winner === "B") uB.drawerWins++;
    }
```

3e. Replace the `criticResults` mapping with:

```js
    const cards = done.map((c) => c.rating);
    const criticResults = done.map((c, i) => {
      const cu = user(c.userId);
      const mmrBefore = cu.criticMmr;
      const loo = done.length >= 2 ? looConsensus(cards, i) : c.rating;
      const acc = criticPerformance(c.rating, loo, final);
      let delta = 0;
      if (match.mode === "ranked" && done.length >= 2) {
        delta = criticDelta({
          mmr: cu.criticMmr, matches: cu.criticMatches,
          perf: acc.perf, panelSize: done.length,
        });
        cu.criticMmr = applyMmr(cu.criticMmr, delta);
        delta = cu.criticMmr - mmrBefore;
      }
      if (match.mode === "ranked") cu.criticMatches++;
      return {
        userId: c.userId, username: cu.username,
        scoreA: c.rating.scoreA, scoreB: c.rating.scoreB,
        commentA: c.rating.commentA, commentB: c.rating.commentB,
        err: acc.err, pick: acc.pick, correctPick: acc.correctPick,
        mmrDelta: delta, mmrBefore, mmrAfter: cu.criticMmr,
        rankBefore: rankForMmr(mmrBefore), rankAfter: rankForMmr(cu.criticMmr),
      };
    });
```

- [ ] **Step 4: Retire legacy math**

In `server/mmr.js`, delete `export const K = 32;`, the whole `drawerDeltas` function, and the whole `criticAccuracy` function.
In `server/mmr.test.js`: remove `drawerDeltas` and `criticAccuracy` from the import, and delete the three tests `drawerDeltas equal MMR: win +16/-16, tie 0`, `underdog win pays more`, and `criticAccuracy tiers + pick bonus`.

- [ ] **Step 5: Run the full suite**

Run: `npm test 2>&1 | tail -5`
Expected: PASS, 0 fail (game, mmr, store, profiles, tourney — tourney only imports `matchScores`/`isValidScore`, untouched).

- [ ] **Step 6: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/game.js pvpaint2/server/mmr.js pvpaint2/server/game.test.js pvpaint2/server/mmr.test.js && git commit -m "feat(pvpaint2): wet ratings live in ranked finalize, legacy elo retired"
```

---

### Task 5: Provisional flags on profiles and leaderboards

**Files:**
- Modify: `pvpaint2/server/profiles.js` (`publicProfileUser`)
- Modify: `pvpaint2/server.js` (`/api/leaderboards` rows)
- Test: `pvpaint2/server/profiles.test.js` (append)

**Interfaces:**
- Consumes: `isProvisionalRd`, `RD_INIT`, `CRITIC_WET_MATCHES` (Task 1–2).
- Produces: profile users gain `drawerRd`, `drawerProvisional`, `criticProvisional`; each leaderboard row gains `provisional` (consumed by Task 6 UI).

- [ ] **Step 1: Append failing test to `server/profiles.test.js`**

The file's fixture builder is `seedStore()` (returns `{ data: { users, tokens, matches } }` with users `u1: bob` … `u2: bobby` etc., none carrying `drawerRd`). Append:

```js
test("profiles expose wet-paint provisional flags", () => {
  const store = seedStore();
  const fresh = profileFor(store, "bobby"); // no drawerRd, 0 juries -> fully wet
  assert.equal(fresh.user.drawerRd, 200);
  assert.equal(fresh.user.drawerProvisional, true);
  assert.equal(fresh.user.criticProvisional, true);
  store.data.users.u1.drawerRd = 60;
  store.data.users.u1.criticMatches = 30;
  const dried = profileFor(store, "bob");
  assert.equal(dried.user.drawerRd, 60);
  assert.equal(dried.user.drawerProvisional, false);
  assert.equal(dried.user.criticProvisional, false);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test 2>&1 | tail -8`
Expected: FAIL — `drawerRd` undefined on the profile.

- [ ] **Step 3: Implement**

`server/profiles.js` — change the import to `import { rankForMmr, isProvisionalRd, RD_INIT, CRITIC_WET_MATCHES } from "./mmr.js";` and extend `publicProfileUser`:

```js
function publicProfileUser(u) {
  return {
    username: u.username,
    createdAt: u.createdAt,
    drawerMmr: u.drawerMmr,
    criticMmr: u.criticMmr,
    drawerRd: Number.isFinite(u.drawerRd) ? u.drawerRd : RD_INIT,
    drawerProvisional: isProvisionalRd(u.drawerRd),
    criticProvisional: u.criticMatches < CRITIC_WET_MATCHES,
    drawerRank: rankForMmr(u.drawerMmr),
    criticRank: rankForMmr(u.criticMmr),
    drawerMatches: u.drawerMatches,
    drawerWins: u.drawerWins,
    criticMatches: u.criticMatches,
    trophies: u.trophies ?? [],
  };
}
```

`server.js` — extend the mmr import with `isProvisionalRd, CRITIC_WET_MATCHES`, and in `/api/leaderboards` add to the drawers row map `provisional: isProvisionalRd(u.drawerRd),` and to the critics row map `provisional: u.criticMatches < CRITIC_WET_MATCHES,`.

- [ ] **Step 4: Run the suite**

Run: `npm test 2>&1 | tail -5`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/profiles.js pvpaint2/server/profiles.test.js pvpaint2/server.js && git commit -m "feat(pvpaint2): provisional wet flags on profiles and leaderboards"
```

---

### Task 6: "Still wet" in the UI

**Files:**
- Modify: `pvpaint2/src/components/RankBadge.jsx`
- Modify: `pvpaint2/src/components/Lobby.jsx` (~lines 30–40 self-badge helper, ~112 painter badge, ~121 critic badge)
- Modify: `pvpaint2/src/components/ProfileScreen.jsx` (~lines 153, 162)
- Modify: `pvpaint2/src/components/QueueScreen.jsx` (~line 34)
- Modify: `pvpaint2/src/components/Leaderboard.jsx` (tier cell)

**Interfaces:**
- Consumes: `drawerProvisional`/`criticProvisional` on `/api/me`-shaped users (Task 4 `publicUser`, Task 5 profile) and `row.provisional` on leaderboard rows (Task 5).
- Produces: `RankBadge` accepts optional `wet` boolean prop.

There are no client unit tests in this repo; verification is `npm run build` plus the live e2e in Task 7.

- [ ] **Step 1: Extend `RankBadge.jsx`**

```jsx
export default function RankBadge({ rank, mmr, compact = false, progress = false, wet = false }) {
  if (!rank) return null;
  const family = rank.key.split("-")[0];
  return (
    <span
      className={`tier-badge tier-${family} ${compact ? "tier-badge-compact" : ""}`}
      title={wet ? "Still wet — this rating is settling in" : undefined}
    >
      <span className="tier-mark" aria-hidden>{rank.short}</span>
      <span className="tier-copy">
        <strong>{rank.label}</strong>
        {Number.isFinite(mmr) && <small>{mmr} MMR{wet ? " · still wet" : ""}</small>}
        {progress && (
          <span className="tier-progress" aria-label={`${rank.progress}% toward ${rank.nextLabel ?? "rank cap"}`}>
            <i style={{ width: `${rank.progress}%` }} />
          </span>
        )}
      </span>
    </span>
  );
}
```

- [ ] **Step 2: Thread the flag through call sites**

- `Lobby.jsx`: the small helper near line 35 renders `<RankBadge rank={rank} mmr={mmr} compact />` — add a `wet` parameter to that helper and pass `wet={wet}`; at the two call sites (~112 painter, ~121 critic) pass `wet={user.drawerProvisional}` / `wet={user.criticProvisional}`.
- `ProfileScreen.jsx` ~153: `<RankBadge rank={user.drawerRank} mmr={user.drawerMmr} progress wet={user.drawerProvisional} />`; ~162 same with `criticRank`/`criticMmr`/`criticProvisional`.
- `QueueScreen.jsx` ~34: add `wet={drawer ? user?.drawerProvisional : user?.criticProvisional}` to the badge props.
- `Leaderboard.jsx` tier cell: `{col === "tier" ? <RankBadge rank={row.rank} compact wet={row.provisional} /> : row[col]}`.

- [ ] **Step 3: Verify the client builds**

Run: `npm run build 2>&1 | tail -3`
Expected: `✓ built in …` with no errors. Also run `npm test 2>&1 | tail -3` (unchanged, PASS).

- [ ] **Step 4: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/src/components/RankBadge.jsx pvpaint2/src/components/Lobby.jsx pvpaint2/src/components/ProfileScreen.jsx pvpaint2/src/components/QueueScreen.jsx pvpaint2/src/components/Leaderboard.jsx && git commit -m "feat(pvpaint2): still-wet badges for provisional ratings"
```

---

### Task 7: README + e2e + full verification

**Files:**
- Modify: `pvpaint2/README.md` ("Ranked ladder" + "How scoring works" sections)
- Modify: `pvpaint2/e2e-smoke.js` (lines ~97 and ~112, plus one provisional assert)

**Interfaces:**
- Consumes: everything above. Fresh signups are 1200 / rd 200; first ranked duel at 7-vs-4 (margin 3) moves exactly ±85.

- [ ] **Step 1: Update `e2e-smoke.js` expectations**

Line ~97: `assert(res.a.mmrDelta === 85 && res.b.mmrDelta === -85, "wet first-duel deltas ±85");`
Line ~112: `const expected = sideOfD1 === "A" ? 1285 : 1115;`
After the `me.user.drawerRank?.label` assert, add:
`assert(me.user.drawerProvisional === true, "first duel leaves the rating still wet");`

- [ ] **Step 2: Rewrite README "How scoring works" and touch "Ranked ladder"**

In "Ranked ladder", after the "New accounts begin at **1200 MMR / Silver III**." sentence, add:

```markdown
Ratings are **wet paint**: fresh accounts carry a high rating deviation
(200), so early results move the number in big smears (±60–90) while the
studio finds your level. Paint dries as you play ranked (steady ±8–18 moves)
and softens again after months away. Badges say "still wet" until it settles.
```

Replace the whole "How scoring works" section body with:

```markdown
- Match score = mean of critic scores per drawing; higher mean wins (ties
  within 0.005). This part is unchanged.
- Painter MMR is Glicko-style wet paint: each painter has a rating and a
  deviation (rd 60–200). Updates weight your uncertainty and your rival's —
  beating a still-wet rival pays less, upsets pay more — and the win margin
  scales the move by 0.85×–1.15×. Idle rd re-wets at 100 rd²/day. Floor 0.
- Critic MMR measures you against the *other* judges (leave-one-out
  consensus): accuracy performance `max(0, 1 − err/3)` blended 70/30 with
  verdict credit that scales with how decisive the panel was (a wrong call
  on a 0.1-point nail-biter costs almost nothing; panel ties are neutral).
  Your delta is `K · (performance − expected(MMR))` with K=40 for your first
  12 juries, then 20, halved on two-judge panels. Expected performance rises
  with rating — `0.35 + 0.6/(1 + 10^((2000−MMR)/1000))` — so the ladder has
  an equilibrium: park at the rating your accuracy earns, no infinite grind.
  Needs ≥2 critics. Fewer than 3 critics after ~2min → match resolves with
  whatever ratings exist; zero ratings → unrated, no MMR.
- All rating updates and ranked counters are bypassed for friend games.
```

- [ ] **Step 3: Full verification — unit suite, live e2e, bot night**

```bash
cd /workspaces/Contracts/pvpaint2
npm test 2>&1 | tail -5                                   # expect: pass, fail 0
node server.js & sleep 1
node e2e-smoke.js 2>&1 | tail -5                          # expect: final OK line
kill %1
node server.js & sleep 1
npm run flood -- --painters 8 --judges 3 2>&1 | tail -8   # expect: ceremony narration, exit 0
kill %1
```

All three must pass. The flood night exercises tournaments end-to-end, proving the MMR-freeze invariant survives against the live server.

- [ ] **Step 4: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/README.md pvpaint2/e2e-smoke.js && git commit -m "docs(pvpaint2): wet-ratings scoring docs + e2e expectations"
```

- [ ] **Step 5: Mark plan executed**

Check every box in this plan file, then:

```bash
cd /workspaces/Contracts && git add docs/superpowers/plans/2026-07-23-pvpaint2-mmr-wet-ratings.md && git commit -m "docs(pvpaint2): wet-ratings plan executed"
```
