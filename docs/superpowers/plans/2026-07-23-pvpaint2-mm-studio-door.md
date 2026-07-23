# PvPaint 2 — Studio Door (matchmaking v2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace pvpaint2's unconditional instant closest-pair matchmaking with mutual, uncertainty-aware search windows (plus rematch throttling and anchored jury assembly), per `docs/superpowers/specs/2026-07-23-pvpaint2-mm-studio-door-design.md`.

**Architecture:** A new pure module `server/matchmaking.js` owns all choice logic (search radii, pair selection, panel selection); `server/game.js` feeds it live queue entries (using the existing `wetRd` re-wetted deviation and injected `now`) and applies its decisions, plus a 2 s pairing tick while ≥ 2 painters wait. Queue status gains additive `radius`/`waitSec` fields that the QueueScreen renders. No store/schema changes — rematch and jury-history state is in-memory per server run.

**Tech Stack:** Node ≥ 20 ESM, zero runtime deps server-side, `node --test` + `assert/strict`, React (vite) client.

## Global Constraints

- Scope: `pvpaint2/` only, plus this plan file's checkboxes under `docs/`.
- **Git: `pvpaint2/` is deliberately untracked in this repo. Never `git add` anything under `pvpaint2/`. The only commit in this plan is the final docs commit of this plan file.**
- Rating math is untouched: no edits to `server/mmr.js` or `server/store.js`.
- Payloads are additive-only: never rename or remove existing message keys.
- All user-facing copy stays in the wet-paint voice (studio, door, dried, wet).
- Constants (exact values from the spec): `BASE_RADIUS = 100`, `RD_GAIN = 1.5`, `WIDEN_PER_SEC = 30`, `RADIUS_CAP = 6000`, `REMATCH_HOLD_SEC = 20`, `REMATCH_PENALTY = 400`, `PAIR_TICK_MS = 2000`, `RECENT_JUDGED_KEEP = 8`.
- The existing 173 tests must keep passing at every task boundary: run `cd /workspaces/Contracts/pvpaint2 && npm test` (expect 0 fail) before ticking a task's final step.
- Working directory for all commands: `/workspaces/Contracts/pvpaint2` unless the step says otherwise.

---

### Task 1: Pure pairing logic — `searchRadius`, `pairScore`, `choosePairs`

**Files:**
- Create: `server/matchmaking.js`
- Create: `server/matchmaking.test.js`

**Interfaces:**
- Consumes: `RD_FLOOR` (60) from `server/mmr.js`.
- Produces (later tasks rely on these exact names):
  - `searchRadius({ rd, waitSec }) -> number`
  - `pairScore(entryA, entryB) -> number | null` (null = not feasible)
  - `choosePairs(entries) -> Array<{ a: string, b: string }>` where an entry is `{ userId: string, mmr: number, rd: number, waitSec: number, lastOppId: string | null, order: number }`; `a` is the earlier joiner.
  - Constants: `BASE_RADIUS`, `RD_GAIN`, `WIDEN_PER_SEC`, `RADIUS_CAP`, `REMATCH_HOLD_SEC`, `REMATCH_PENALTY`, `PAIR_TICK_MS`, `RECENT_JUDGED_KEEP`.

- [ ] **Step 1: Write the failing tests**

Create `server/matchmaking.test.js`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import {
  searchRadius, pairScore, choosePairs,
  RADIUS_CAP, REMATCH_HOLD_SEC, REMATCH_PENALTY,
} from "./matchmaking.js";

const entry = (userId, mmr, over = {}) =>
  ({ userId, mmr, rd: 60, waitSec: 0, lastOppId: null, order: 0, ...over });

test("searchRadius: dry base, wet bonus, widening slope, cap", () => {
  assert.equal(searchRadius({ rd: 60, waitSec: 0 }), 100);
  assert.equal(searchRadius({ rd: 200, waitSec: 0 }), 310);
  assert.equal(searchRadius({ rd: 60, waitSec: 10 }), 400);
  assert.equal(searchRadius({ rd: 100, waitSec: 5 }), 310);
  assert.equal(searchRadius({ rd: 200, waitSec: 100_000 }), RADIUS_CAP);
});

test("pairs need mutual consent: the dry side's door governs", () => {
  const wet = entry("wet", 1200, { rd: 200, order: 0 });
  const dry = entry("dry", 1400, { order: 1 });
  assert.equal(pairScore(wet, dry), null);
  assert.deepEqual(choosePairs([wet, dry]), []);
  const dryLater = { ...dry, waitSec: 4 }; // ±220 ≥ 200 gap
  assert.equal(pairScore(wet, dryLater), 200);
  assert.deepEqual(choosePairs([wet, dryLater]), [{ a: "wet", b: "dry" }]);
});

test("closest feasible pair wins; ties go to earliest joiners", () => {
  const q = [
    entry("a", 1200, { order: 0 }),
    entry("b", 1210, { order: 1 }),
    entry("c", 1220, { order: 2 }),
    entry("d", 1230, { order: 3 }),
  ];
  assert.deepEqual(choosePairs(q), [{ a: "a", b: "b" }, { a: "c", b: "d" }]);
});

test("an out-of-reach outlier waits instead of being stomped", () => {
  const q = [
    entry("lo", 1000, { order: 0 }),
    entry("mid1", 1900, { order: 1 }),
    entry("mid2", 1905, { order: 2 }),
  ];
  assert.deepEqual(choosePairs(q), [{ a: "mid1", b: "mid2" }]);
});

test("rematch: held while fresh, allowed after the hold, dodged when alternatives exist", () => {
  const a = entry("a", 1200, { order: 0, lastOppId: "b" });
  const b = entry("b", 1200, { order: 1, lastOppId: "a" });
  assert.equal(pairScore(a, b), null); // wait 0 < hold
  assert.deepEqual(choosePairs([a, b]), []);
  const a2 = { ...a, waitSec: REMATCH_HOLD_SEC };
  const b2 = { ...b, waitSec: REMATCH_HOLD_SEC };
  assert.equal(pairScore(a2, b2), REMATCH_PENALTY);
  assert.deepEqual(choosePairs([a2, b2]), [{ a: "a", b: "b" }]);
  const c = entry("c", 1250, { order: 2 });
  assert.deepEqual(choosePairs([a2, b2, c]), [{ a: "a", b: "c" }]);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/matchmaking.test.js`
Expected: FAIL to load — `Cannot find module .../server/matchmaking.js` (ERR_MODULE_NOT_FOUND).

- [ ] **Step 3: Write the implementation**

Create `server/matchmaking.js`:

```js
import { RD_FLOOR, CRITIC_WET_MATCHES } from "./mmr.js";

// The studio door: wet painters search wide (their rating is still noise),
// dry painters search tight, and every door opens wider with waiting time.
export const BASE_RADIUS = 100;
export const RD_GAIN = 1.5;
export const WIDEN_PER_SEC = 30;
export const RADIUS_CAP = 6000;
export const REMATCH_HOLD_SEC = 20;
export const REMATCH_PENALTY = 400;
export const PAIR_TICK_MS = 2000;
export const RECENT_JUDGED_KEEP = 8;

export function searchRadius({ rd, waitSec }) {
  const wet = Math.max(0, (Number(rd) || RD_FLOOR) - RD_FLOOR);
  const wait = Math.max(0, Number(waitSec) || 0);
  return Math.min(RADIUS_CAP, BASE_RADIUS + RD_GAIN * wet + WIDEN_PER_SEC * wait);
}

// null = not feasible yet; otherwise a score to minimise. Both doors must
// admit the gap, and a fresh rematch is held until both have waited it out.
export function pairScore(a, b) {
  const diff = Math.abs(a.mmr - b.mmr);
  if (diff > Math.min(searchRadius(a), searchRadius(b))) return null;
  const rematch = a.lastOppId === b.userId || b.lastOppId === a.userId;
  if (rematch && Math.min(a.waitSec, b.waitSec) < REMATCH_HOLD_SEC) return null;
  return diff + (rematch ? REMATCH_PENALTY : 0);
}

// Greedy minimum-score matching over feasible pairs; ties go to the pair
// that joined earliest. Entries: {userId, mmr, rd, waitSec, lastOppId, order}.
export function choosePairs(entries) {
  const pool = [...entries].sort((a, b) => a.order - b.order);
  const pairs = [];
  while (pool.length >= 2) {
    let best = null;
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const score = pairScore(pool[i], pool[j]);
        if (score !== null && (!best || score < best.score)) best = { i, j, score };
      }
    }
    if (!best) break;
    const a = pool[best.i];
    const b = pool[best.j];
    pool.splice(best.j, 1);
    pool.splice(best.i, 1);
    pairs.push({ a: a.userId, b: b.userId });
  }
  return pairs;
}
```

(`CRITIC_WET_MATCHES` is imported now but first used in Task 2 — that is fine, it exists in `mmr.js`.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/matchmaking.test.js`
Expected: PASS — 5 tests, 0 fail.

- [ ] **Step 5: Full suite stays green**

Run: `npm test`
Expected: 178 tests, 0 fail. Tick this task's checkboxes in the plan file. **No git commit (pvpaint2 is untracked).**

---

### Task 2: Pure jury logic — `isDriedCritic`, `choosePanel`

**Files:**
- Modify: `server/matchmaking.js` (append)
- Modify: `server/matchmaking.test.js` (append)

**Interfaces:**
- Consumes: `CRITIC_WET_MATCHES` (12) from `server/mmr.js` (already imported in Task 1).
- Produces:
  - `isDriedCritic(criticMatches) -> boolean`
  - `choosePanel({ candidates, seated = [], need }) -> string[]` (userIds to seat, in seating order) where a candidate is `{ userId: string, dried: boolean, tainted: boolean }` in queue order and a seated element is `{ dried: boolean }`.

- [ ] **Step 1: Write the failing tests**

Append to `server/matchmaking.test.js` (extend the import list with `choosePanel, isDriedCritic`):

```js
const cand = (userId, over = {}) => ({ userId, dried: false, tainted: false, ...over });

test("isDriedCritic follows the wet-matches threshold", () => {
  assert.equal(isDriedCritic(0), false);
  assert.equal(isDriedCritic(11), false);
  assert.equal(isDriedCritic(12), true);
});

test("clean candidates seat before tainted ones, queue order otherwise", () => {
  const picks = choosePanel({
    candidates: [cand("judgedThem", { tainted: true }), cand("c2"), cand("c3"), cand("c4")],
    need: 3,
  });
  assert.deepEqual(picks, ["c2", "c3", "c4"]);
});

test("tainted critics still fill seats when nobody clean waits", () => {
  const picks = choosePanel({
    candidates: [cand("t1", { tainted: true }), cand("t2", { tainted: true })],
    need: 3,
  });
  assert.deepEqual(picks, ["t1", "t2"]);
});

test("an all-wet jury swaps its last seat for a waiting dried critic", () => {
  const picks = choosePanel({
    candidates: [cand("w1"), cand("w2"), cand("w3"), cand("vet", { dried: true })],
    need: 3,
  });
  assert.deepEqual(picks, ["w1", "w2", "vet"]);
});

test("no swap when the picks or the seated panel already have an anchor", () => {
  assert.deepEqual(
    choosePanel({
      candidates: [cand("vet", { dried: true }), cand("w1"), cand("w2"), cand("vet2", { dried: true })],
      need: 3,
    }),
    ["vet", "w1", "w2"],
  );
  assert.deepEqual(
    choosePanel({
      candidates: [cand("w1"), cand("w2"), cand("vet", { dried: true })],
      seated: [{ dried: true }],
      need: 2,
    }),
    ["w1", "w2"],
  );
});

test("a tainted dried critic is not swapped in; need 0 picks nobody", () => {
  assert.deepEqual(
    choosePanel({
      candidates: [cand("w1"), cand("vet", { dried: true, tainted: true })],
      need: 1,
    }),
    ["w1"],
  );
  assert.deepEqual(choosePanel({ candidates: [cand("w1")], need: 0 }), []);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/matchmaking.test.js`
Expected: FAIL — `isDriedCritic`/`choosePanel` are not exported (SyntaxError on the named import).

- [ ] **Step 3: Write the implementation**

Append to `server/matchmaking.js`:

```js
export function isDriedCritic(criticMatches) {
  return (Number(criticMatches) || 0) >= CRITIC_WET_MATCHES;
}

// Seat `need` critics: clean candidates (no recent history with these
// painters) first in queue order; if the jury would end up all-wet while a
// clean dried critic waits further back, they take the last seat. Soft rules
// only — seats always fill when anyone is waiting.
export function choosePanel({ candidates, seated = [], need }) {
  if (need <= 0) return [];
  const clean = candidates.filter((c) => !c.tainted);
  const picks = [...clean, ...candidates.filter((c) => c.tainted)].slice(0, need);
  const anchored = [...seated, ...picks].some((c) => c.dried);
  if (!anchored) {
    const anchor = clean.find((c) => c.dried && !picks.includes(c));
    if (anchor) picks[picks.length - 1] = anchor;
  }
  return picks.map((c) => c.userId);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/matchmaking.test.js`
Expected: PASS — 11 tests, 0 fail.

- [ ] **Step 5: Full suite stays green**

Run: `npm test`
Expected: 184 tests, 0 fail. Tick checkboxes. No git commit.

---

### Task 3: Arrival simulation test (no starvation, sane gaps)

**Files:**
- Modify: `server/matchmaking.test.js` (append)

**Interfaces:**
- Consumes: `choosePairs` from Task 1. Nothing new produced — this task pins behaviour so future constant edits fail loudly (same role as the mmr convergence sims).

- [ ] **Step 1: Write the simulation test**

Append to `server/matchmaking.test.js` (same LCG pattern as `mmr.test.js`):

```js
test("arrival sim: nobody starves and realized gaps stay sane", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const arrivals = Array.from({ length: 40 }, (_, i) => ({
    userId: `p${i}`,
    mmr: 400 + Math.floor(rnd() * 3200),
    rd: rnd() < 0.4 ? 200 : 60,
    at: Math.floor(rnd() * 180) * 1000,
  }));
  const byId = new Map(arrivals.map((a) => [a.userId, a]));
  const waiting = [];
  const pairedAt = new Map();
  const gaps = [];
  for (let t = 0; t <= 600_000; t += 2000) {
    for (const a of arrivals) {
      if (a.at <= t && !pairedAt.has(a.userId) && !waiting.includes(a.userId)) waiting.push(a.userId);
    }
    const entries = waiting.map((id, order) => {
      const u = byId.get(id);
      return { userId: id, mmr: u.mmr, rd: u.rd, waitSec: (t - u.at) / 1000, lastOppId: null, order };
    });
    for (const { a, b } of choosePairs(entries)) {
      gaps.push(Math.abs(byId.get(a).mmr - byId.get(b).mmr));
      pairedAt.set(a, t);
      pairedAt.set(b, t);
      waiting.splice(waiting.indexOf(a), 1);
      waiting.splice(waiting.indexOf(b), 1);
    }
  }
  for (const a of arrivals) {
    assert.ok(pairedAt.has(a.userId), `${a.userId} never paired`);
    assert.ok(pairedAt.get(a.userId) - a.at <= 300_000, `${a.userId} waited too long`);
  }
  const sorted = [...gaps].sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)];
  assert.ok(median <= 300, `median realized gap ${median} too wide`);
});
```

- [ ] **Step 2: Run tests to verify the sim passes**

Run: `node --test server/matchmaking.test.js`
Expected: PASS — 12 tests, 0 fail. (The sim is deterministic — seed 42. If an assertion fails, the pairing logic is wrong; fix Task 1's code, not the thresholds.)

- [ ] **Step 3: Full suite stays green**

Run: `npm test`
Expected: 185 tests, 0 fail. Tick checkboxes. No git commit.

---

### Task 4: Wire wet-window pairing into `server/game.js`

**Files:**
- Modify: `server/game.js`
- Modify: `server/game.test.js` (append 3 tests)

**Interfaces:**
- Consumes: `choosePairs`, `searchRadius`, `PAIR_TICK_MS` (Task 1); existing `wetRd(u)` helper and injected `now` inside `createGame`.
- Produces: drawer queue entries `{ userId, joinedAt }`; per-user drawer `queue:status` messages gain `radius: number` and `waitSec: number`; `createGame` gains an optional `pairTickMs = PAIR_TICK_MS` option; in-memory `lastRankedOpp` map set at ranked match creation. `_testEnqueue(userIds)` keeps its string-array signature.

- [ ] **Step 1: Write the failing tests**

Append to `server/game.test.js`:

```js
test("dry painters far apart wait for the door to widen", () => {
  let t = 1_000_000;
  const h = harness({
    now: () => t,
    users: {
      lo: makeUser("lo", { drawerMmr: 1200 }),
      hi: makeUser("hi", { drawerMmr: 2000 }),
    },
  });
  h.game.joinQueue("lo", "drawer");
  h.game.joinQueue("hi", "drawer");
  assert.equal(h.last("lo", "match:start"), undefined);
  const st = h.last("lo", "queue:status");
  assert.equal(st.radius, 100);
  assert.equal(st.waitSec, 0);
  t += 10_000;
  h.game.tryPair();
  assert.equal(h.last("lo", "match:start"), undefined); // ±400 < 800 gap
  t += 14_000;
  h.game.tryPair(); // 24s waited: ±820 ≥ 800, both consent
  assert.equal(h.last("lo", "match:start").side, "A");
  assert.equal(h.last("hi", "match:start").side, "B");
});

test("a wet painter's wide door still needs the dry side's consent", () => {
  let t = 1_000_000;
  const h = harness({
    now: () => t,
    users: {
      wet: makeUser("wet", { drawerMmr: 1200, drawerRd: 200 }),
      dry: makeUser("dry", { drawerMmr: 1400 }),
    },
  });
  h.game.joinQueue("wet", "drawer");
  assert.equal(h.last("wet", "queue:status").radius, 310);
  h.game.joinQueue("dry", "drawer");
  assert.equal(h.last("dry", "match:start"), undefined); // dry ±100 < 200 gap
  t += 4_000;
  h.game.tryPair(); // dry ±220 ≥ 200
  assert.ok(h.last("dry", "match:start"));
});

test("no instant ranked rematch: held, then allowed", () => {
  let t = 1_000_000;
  const h = harness({ now: () => t });
  h.game.joinQueue("d1", "drawer");
  h.game.joinQueue("d2", "drawer");
  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d2", "data:image/png;base64,BBBB");
  for (const c of ["c1", "c2", "c3"]) {
    h.game.joinQueue(c, "critic");
    h.game.rate(c, { scoreA: 8, scoreB: 4 });
  }
  assert.equal(h.last("d1", "results").winner, "A");
  h.game.joinQueue("d1", "drawer");
  h.game.joinQueue("d2", "drawer");
  assert.equal(h.of("d1", "match:start").length, 1); // rematch held
  t += 21_000;
  h.game.tryPair();
  assert.equal(h.of("d1", "match:start").length, 2); // hold passed, re-paired
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/game.test.js`
Expected: the 3 new tests FAIL (e.g. `st.radius` is `undefined`, and far-apart painters pair instantly so `match:start` is not undefined). The 29 old tests still pass.

- [ ] **Step 3: Implement the wiring**

In `server/game.js`, make these exact edits:

3a. Extend the imports (after the existing `./mmr.js` import block):

```js
import { choosePairs, searchRadius, PAIR_TICK_MS } from "./matchmaking.js";
```

3b. Add the option to the `createGame` signature — the parameter list gains `pairTickMs = PAIR_TICK_MS`:

```js
export function createGame({
  store,
  send,
  now = Date.now,
  drawMs = 180_000,
  rateMs = 60_000,
  capMs = 120_000,
  pairTickMs = PAIR_TICK_MS,
  random = Math.random,
  savePics = null,
}) {
```

3c. Change the queue declarations and add matchmaking state (replace the two queue lines at the top of `createGame`):

```js
  const drawerQueue = []; // {userId, joinedAt}, join order
  const criticQueue = []; // {userId, joinedAt}, join order
  const lastRankedOpp = new Map(); // userId -> previous ranked rival
  let pairTimer = null;
```

3d. Replace `broadcastQueueStatus` (drawer statuses become personal):

```js
  function broadcastQueueStatus(role) {
    const q = queueOf(role);
    for (const entry of q) {
      const msg = { type: "queue:status", role, size: q.length };
      if (role === "drawer") {
        const waitSec = Math.max(0, Math.floor((now() - entry.joinedAt) / 1000));
        msg.waitSec = waitSec;
        msg.radius = Math.round(searchRadius({ rd: wetRd(user(entry.userId)), waitSec }));
      }
      send(entry.userId, msg);
    }
  }
```

3e. Replace `removeFromQueues` (queues hold entries now):

```js
  function removeFromQueues(userId) {
    for (const q of [drawerQueue, criticQueue]) {
      const i = q.findIndex((entry) => entry.userId === userId);
      if (i !== -1) q.splice(i, 1);
    }
  }
```

3f. In `joinQueue`, replace `queueOf(role).push(userId);` with:

```js
    queueOf(role).push({ userId, joinedAt: now() });
```

3g. Replace the whole `tryPair` function with the tick-scheduling version:

```js
  function schedulePairTick() {
    if (drawerQueue.length < 2) {
      clearTimeout(pairTimer);
      pairTimer = null;
      return;
    }
    if (pairTimer) return;
    pairTimer = setTimeout(() => {
      pairTimer = null;
      tryPair();
      broadcastQueueStatus("drawer"); // widening doors reach waiting clients
    }, pairTickMs);
    pairTimer.unref?.();
  }

  function tryPair() {
    const entries = drawerQueue.map((entry, order) => {
      const u = user(entry.userId);
      return {
        userId: entry.userId, mmr: u.drawerMmr, rd: wetRd(u),
        waitSec: (now() - entry.joinedAt) / 1000,
        lastOppId: lastRankedOpp.get(entry.userId) ?? null,
        order,
      };
    });
    const pairs = choosePairs(entries);
    for (const { a, b } of pairs) {
      removeFromQueues(a);
      removeFromQueues(b);
      createMatch(a, b, { mode: "ranked" });
    }
    if (pairs.length) broadcastQueueStatus("drawer");
    schedulePairTick();
  }
```

3h. In `createMatch`, right after the `for (const critic of match.critics) byUser.set(critic.userId, id);` line, record ranked rivals:

```js
    if (mode === "ranked") {
      lastRankedOpp.set(uidA, uidB);
      lastRankedOpp.set(uidB, uidA);
    }
```

3i. In `fillCritics`, the queue now holds entries — replace the `while` loop body's shift/compare lines:

```js
    while (match.critics.length < 3 && criticQueue.length) {
      const { userId: uid } = criticQueue.shift();
      if (uid === match.a.userId || uid === match.b.userId) continue;
      match.critics.push({ userId: uid, rating: null });
      byUser.set(uid, match.id);
      send(uid, revealPayload(match, { role: "critic" }));
      added = true;
    }
```

(This keeps FIFO behaviour for now; Task 5 replaces this loop with `choosePanel`.)

3j. Replace `_testEnqueue`:

```js
  function _testEnqueue(userIds) {
    for (const userId of userIds) drawerQueue.push({ userId, joinedAt: now() });
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/game.test.js`
Expected: PASS — 32 tests, 0 fail. The pre-existing tests must pass untouched (harness painters are rd-60 equals → instant pairs; the `closest-MMR` test's 1000-vs-1900/1905 spread now leaves `a` waiting, which that test already asserts).

- [ ] **Step 5: Full suite stays green**

Run: `npm test`
Expected: 188 tests, 0 fail. Tick checkboxes. No git commit.

---

### Task 5: Wire anchored, cooldown-aware juries into `server/game.js`

**Files:**
- Modify: `server/game.js`
- Modify: `server/game.test.js` (append 2 tests)

**Interfaces:**
- Consumes: `choosePanel`, `isDriedCritic`, `RECENT_JUDGED_KEEP` (Task 2); critic queue entries from Task 4.
- Produces: in-memory `recentJudged` map (criticId → recent painter ids, newest first, capped at `RECENT_JUDGED_KEEP`), updated at ranked finalize for critics who submitted a card. `fillCritics` seats via `choosePanel`; backfill after disconnect uses the same path (it already calls `fillCritics`).

- [ ] **Step 1: Write the failing tests**

Append to `server/game.test.js`:

```js
test("juries seat a dried anchor when one waits behind fresh eyes", () => {
  const h = harness({
    users: {
      d1: makeUser("d1"), d2: makeUser("d2"),
      w1: makeUser("w1"), w2: makeUser("w2"), w3: makeUser("w3"),
      vet: makeUser("vet", { criticMatches: 30 }),
    },
  });
  for (const c of ["w1", "w2", "w3", "vet"]) h.game.joinQueue(c, "critic");
  toRating(h);
  assert.ok(h.last("w1", "reveal"));
  assert.ok(h.last("w2", "reveal"));
  assert.ok(h.last("vet", "reveal")); // anchor takes the third seat
  assert.equal(h.last("w3", "reveal"), undefined); // stays queued for the next jury
});

test("a critic who just judged a painter yields to clean eyes", () => {
  const h = harness({
    users: {
      d1: makeUser("d1"), d2: makeUser("d2"), d3: makeUser("d3"),
      c1: makeUser("c1"), c2: makeUser("c2"), c3: makeUser("c3"),
      c4: makeUser("c4"), c5: makeUser("c5"), c6: makeUser("c6"),
    },
  });
  for (const c of ["c1", "c2", "c3"]) h.game.joinQueue(c, "critic");
  toRating(h); // d1 vs d2, judged by c1-c3
  h.game.rate("c1", { scoreA: 8, scoreB: 4 });
  h.game.rate("c2", { scoreA: 7, scoreB: 5 });
  h.game.rate("c3", { scoreA: 6, scoreB: 3 });
  assert.equal(h.last("d1", "results").winner, "A");

  for (const c of ["c1", "c4", "c5", "c6"]) h.game.joinQueue(c, "critic");
  h.game.joinQueue("d1", "drawer"); // d1 paints again, vs a fresh rival
  h.game.joinQueue("d3", "drawer");
  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d3", "data:image/png;base64,BBBB");
  assert.equal(h.of("c1", "reveal").length, 1); // only round 1 — c1 judged d1 too recently
  assert.ok(h.last("c4", "reveal"));
  assert.ok(h.last("c5", "reveal"));
  assert.ok(h.last("c6", "reveal"));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/game.test.js`
Expected: the 2 new tests FAIL (FIFO seats w1/w2/w3 so `vet` gets no reveal; c1 is re-seated so their reveal count is 2). Everything else passes.

- [ ] **Step 3: Implement the wiring**

In `server/game.js`:

3a. Extend the matchmaking import:

```js
import {
  choosePairs, choosePanel, searchRadius, isDriedCritic,
  PAIR_TICK_MS, RECENT_JUDGED_KEEP,
} from "./matchmaking.js";
```

3b. Next to the `lastRankedOpp` declaration, add:

```js
  const recentJudged = new Map(); // criticId -> painter ids recently scored
```

3c. Replace the whole `fillCritics` function:

```js
  function fillCritics(match) {
    if (match.phase !== "rating" || match.mode !== "ranked") return;
    const need = 3 - match.critics.length;
    if (need <= 0 || !criticQueue.length) return;
    const painters = [match.a.userId, match.b.userId];
    const chosen = choosePanel({
      candidates: criticQueue
        .filter((entry) => !painters.includes(entry.userId))
        .map((entry) => {
          const recent = recentJudged.get(entry.userId) ?? [];
          return {
            userId: entry.userId,
            dried: isDriedCritic(user(entry.userId).criticMatches),
            tainted: painters.some((id) => recent.includes(id)),
          };
        }),
      seated: match.critics.map((c) => ({ dried: isDriedCritic(user(c.userId).criticMatches) })),
      need,
    });
    for (const uid of chosen) {
      removeFromQueues(uid);
      match.critics.push({ userId: uid, rating: null });
      byUser.set(uid, match.id);
      send(uid, revealPayload(match, { role: "critic" }));
    }
    if (chosen.length) {
      broadcastQueueStatus("critic");
      broadcastProgress(match);
    }
  }
```

3d. In `finalize`, right before the `const base = {` line, record jury history:

```js
    if (match.mode === "ranked") {
      for (const c of done) {
        const recent = recentJudged.get(c.userId) ?? [];
        recentJudged.set(c.userId, [uA.id, uB.id, ...recent].slice(0, RECENT_JUDGED_KEEP));
      }
    }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/game.test.js`
Expected: PASS — 34 tests, 0 fail (the FIFO jury tests keep passing because all-wet, all-clean candidates seat in queue order).

- [ ] **Step 5: Full suite stays green**

Run: `npm test`
Expected: 190 tests, 0 fail. Tick checkboxes. No git commit.

---

### Task 6: Queue UI, README, live smoke, plan completion

**Files:**
- Modify: `src/App.jsx:37,65,188,303`
- Modify: `src/components/QueueScreen.jsx`
- Modify: `src/styles.css` (after the `.queue-rank` rules, ~line 1066)
- Modify: `README.md` ("Ranked ladder" section)
- Modify: `docs/superpowers/plans/2026-07-23-pvpaint2-mm-studio-door.md` (checkboxes)

**Interfaces:**
- Consumes: drawer `queue:status` `radius`/`waitSec` fields from Task 4.
- Produces: `QueueScreen` accepts a `door` prop `{ radius: number, waitSec: number } | null`. Nothing downstream depends on this task.

- [ ] **Step 1: Plumb the door through App.jsx**

Next to the `queueSize` state (line 37):

```js
  const [queueDoor, setQueueDoor] = useState(null);
```

Replace the `queue:status` case (line 65):

```js
      case "queue:status":
        setQueueSize(msg.size);
        setQueueDoor(msg.radius ? { radius: msg.radius, waitSec: msg.waitSec ?? 0 } : null);
        break;
```

In `queueAs` (line 188), reset the door alongside the size:

```js
    setQueueRole(role); setQueueSize(1); setQueueDoor(null); setScreen("queue");
```

Pass it to the screen (line 303):

```jsx
      {screen === "queue" && <QueueScreen role={queueRole} size={queueSize} door={queueDoor} user={user} onCancel={cancelQueue} />}
```

- [ ] **Step 2: Render the door in QueueScreen.jsx**

Change the signature to `export default function QueueScreen({ role, size, user, door, onCancel })` and add, directly after the closing `</div>` of `.queue-rank`:

```jsx
        {drawer && door && (
          <div className="queue-door">
            searching ±{door.radius} MMR
            {door.waitSec >= 10 && <span> · opening the door wider…</span>}
          </div>
        )}
```

- [ ] **Step 3: Style it**

In `src/styles.css`, after the `.queue-rank .tier-badge` rule (~line 1066), add:

```css
.queue-door { color: var(--muted); font-size: .72rem; font-weight: 700; margin: -.4rem 0 .9rem; }
```

- [ ] **Step 4: README studio-door copy**

In `README.md`, replace the line:

```
Ranked painter matchmaking selects the closest available Painter MMR pair.
```

with:

```
Ranked matchmaking is a **studio door**: still-wet painters search wide
(their number is still noise, so almost anyone nearby is a fair duel) while
dried painters start at a tight ±100 band that opens wider the longer they
wait — and both sides must consent to the gap. Back-to-back rematches are
held for a short breath and dodged whenever someone else is waiting, and
every jury tries to seat at least one dried critic beside the fresh eyes.
```

- [ ] **Step 5: Full suite + build + live smoke**

Run (from `/workspaces/Contracts/pvpaint2`):

```bash
npm test
npm run build
node server.js &
sleep 1
node e2e-smoke.js
kill %1
```

Expected: 190 tests 0 fail; vite build succeeds; e2e-smoke prints its PASS summary (fresh accounts still pair instantly — wet doors are wide).

- [ ] **Step 6: Tick all checkboxes and commit the plan file only**

Mark every completed checkbox in this plan, then from `/workspaces/Contracts`:

```bash
git add docs/superpowers/plans/2026-07-23-pvpaint2-mm-studio-door.md
git commit -m "docs(pvpaint2): studio-door plan executed — all steps checked"
```

Expected: one docs-only commit; `git status --porcelain -- pvpaint2` still shows only `?? pvpaint2/`.
