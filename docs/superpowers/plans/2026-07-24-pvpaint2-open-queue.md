# PvPaint 2 — One Door (open queue) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace pvpaint2's two hard-choice ranked queues (drawer / critic) with one open queue where players state a preference (`paint` / `judge` / `any`) and the studio assigns the actual seat, per `docs/superpowers/specs/2026-07-24-pvpaint2-open-queue-design.md`.

**Architecture:** The pure module `server/matchmaking.js` gains preference tiers, a jury-reserve calculation, and an iterative in-pass reserve inside `choosePairs`; `server/game.js` collapses `drawerQueue`+`criticQueue` into one `openQueue`, computes live jury demand, and stamps `drafted` flags; the client turns the two lobby mode blobs into preference cards plus an "anywhere" button and unifies the queue screen. Pairing feasibility math (radii, rematch, anchors) is untouched.

**Tech Stack:** Node ≥ 20 ESM, zero server runtime deps beyond express/ws, `node --test` + `assert/strict`, React (vite) client.

## Global Constraints

- Scope: `pvpaint2/` plus this plan file and the outer gitlink.
- **Git: `pvpaint2/` is an embedded git repo (dojo pattern). Each task commits INSIDE `/workspaces/Contracts/pvpaint2`. The outer repo (`/workspaces/Contracts`) is touched only by the final task (plan checkboxes + gitlink bump).**
- Constants (exact values from the spec): `PREF_WEIGHT = 120`, `FLEX_PAINT_SEC = 60`; every existing matchmaking constant keeps its value.
- Prefs: `"paint" | "judge" | "any"`; legacy aliases `"drawer"` → `paint`, `"critic"` → `judge` accepted forever. Entries without a `pref` behave as `paint` (backward compat for pure-fn callers).
- Payload rules: `queue:status` becomes `{ size, pref, waitSec, radius? }` (size = whole open queue; `radius` present iff paint-eligible; the old `role` key is dropped — the client never read it). `match:start` / `reveal` gain optional `drafted: true`.
- All user-facing copy stays in the wet-paint voice.
- Baseline: 190 tests, 0 fail (`cd /workspaces/Contracts/pvpaint2 && npm test`). The suite must be green at every task boundary.
- Working directory for all commands: `/workspaces/Contracts/pvpaint2` unless the step says otherwise.

---

### Task 1: Pure preference logic in `server/matchmaking.js`

**Files:**
- Modify: `server/matchmaking.js`
- Modify: `server/matchmaking.test.js` (append)

**Interfaces:**
- Consumes: existing `searchRadius`, `pairScore` internals, constants.
- Produces (later tasks rely on these exact names):
  - `PREF_WEIGHT` (120), `FLEX_PAINT_SEC` (60)
  - `prefTier(pref) -> 0|1|2` (paint 0, any 1, judge 2)
  - `juryTier(pref) -> 0|1|2` (judge 0, any 1, paint 2)
  - `juryReserveOrder(entries) -> entries` (judge-prefs FIFO by `order`, then any-prefs FIFO; paint never included)
  - `paintEligible(entries, { pendingJurySeats = 0 } = {}) -> entries`
  - `choosePairs(entries, { pendingJurySeats = 0 } = {})` — same return shape as today; entries gain optional `pref`
  - `pairScore(a, b)` — now adds `PREF_WEIGHT · (prefTier(a.pref) + prefTier(b.pref))`
  - `choosePanel({ candidates, seated, need })` — candidates gain optional `pref`; sort key becomes `(tainted, juryTier, seq)` with seq FIFO for judge/any and LIFO for paint

- [ ] **Step 1: Write the failing tests**

Append to `server/matchmaking.test.js` (extend the import list with `prefTier, juryTier, juryReserveOrder, paintEligible, PREF_WEIGHT, FLEX_PAINT_SEC`):

```js
test("preference tiers and the jury reserve order", () => {
  assert.equal(prefTier("paint"), 0);
  assert.equal(prefTier("any"), 1);
  assert.equal(prefTier("judge"), 2);
  assert.equal(juryTier("judge"), 0);
  assert.equal(juryTier("any"), 1);
  assert.equal(juryTier("paint"), 2);
  const q = [
    entry("p1", 1200, { pref: "paint", order: 0 }),
    entry("j1", 1200, { pref: "judge", order: 1 }),
    entry("a1", 1200, { pref: "any", order: 2 }),
    entry("j2", 1200, { pref: "judge", order: 3 }),
  ];
  assert.deepEqual(juryReserveOrder(q).map((e) => e.userId), ["j1", "j2", "a1"]);
});

test("paintEligible: paint always, any unless reserved, judge waits out the flex gate", () => {
  const q = [
    entry("p1", 1200, { pref: "paint", order: 0 }),
    entry("j1", 1200, { pref: "judge", order: 1, waitSec: FLEX_PAINT_SEC }),
    entry("a1", 1200, { pref: "any", order: 2 }),
  ];
  assert.deepEqual(paintEligible(q).map((e) => e.userId), ["p1", "j1", "a1"]);
  assert.deepEqual(paintEligible(q, { pendingJurySeats: 1 }).map((e) => e.userId), ["p1", "a1"]);
  assert.deepEqual(paintEligible(q, { pendingJurySeats: 2 }).map((e) => e.userId), ["p1"]);
  const fresh = [entry("j9", 1200, { pref: "judge", order: 0, waitSec: FLEX_PAINT_SEC - 1 })];
  assert.deepEqual(paintEligible(fresh), []);
});

test("willing painters pair before drafted ones at comparable gaps", () => {
  const q = [
    entry("p1", 1200, { pref: "paint", order: 0 }),
    entry("a1", 1200, { pref: "any", order: 1 }),
    entry("p2", 1210, { pref: "paint", order: 2 }),
  ];
  assert.equal(pairScore(q[0], q[1]), PREF_WEIGHT);
  assert.equal(pairScore(q[0], q[2]), 10);
  assert.deepEqual(choosePairs(q), [{ a: "p1", b: "p2" }]);
});

test("a pass never paints the jury away: five any-players form one duel", () => {
  const q = Array.from({ length: 5 }, (_, i) => entry(`u${i}`, 1200 + i, { pref: "any", order: i }));
  assert.deepEqual(choosePairs(q), [{ a: "u0", b: "u1" }]);
});

test("an all-paint crowd still fills every easel (old two-queue behaviour)", () => {
  const q = Array.from({ length: 4 }, (_, i) => entry(`p${i}`, 1200 + i, { pref: "paint", order: i }));
  assert.deepEqual(choosePairs(q), [{ a: "p0", b: "p1" }, { a: "p2", b: "p3" }]);
});

test("two lonely judges bootstrap after the flex gate, never while a duel needs them", () => {
  const early = [
    entry("j1", 1200, { pref: "judge", order: 0, waitSec: 59 }),
    entry("j2", 1205, { pref: "judge", order: 1, waitSec: 59 }),
  ];
  assert.deepEqual(choosePairs(early), []);
  const late = early.map((e) => ({ ...e, waitSec: 60 }));
  assert.deepEqual(choosePairs(late), [{ a: "j1", b: "j2" }]);
  assert.deepEqual(choosePairs(late, { pendingJurySeats: 2 }), []);
});

test("clipboards go judge → any → paint (newest painter first), taint outranks comfort", () => {
  const picks = choosePanel({
    candidates: [
      cand("p1", { pref: "paint" }), cand("a1", { pref: "any" }),
      cand("p2", { pref: "paint" }), cand("j1", { pref: "judge" }),
    ],
    need: 3,
  });
  assert.deepEqual(picks, ["j1", "a1", "p2"]); // p2 over p1: LIFO among painters
  assert.deepEqual(
    choosePanel({
      candidates: [cand("j1", { pref: "judge", tainted: true }), cand("p1", { pref: "paint" })],
      need: 1,
    }),
    ["p1"],
  );
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/matchmaking.test.js`
Expected: FAIL — the new named imports (`prefTier` etc.) do not exist (SyntaxError on import).

- [ ] **Step 3: Write the implementation**

In `server/matchmaking.js`:

3a. Add constants after `RECENT_JUDGED_KEEP`:

```js
export const PREF_WEIGHT = 120;
export const FLEX_PAINT_SEC = 60;
```

3b. Add the preference helpers after `searchRadius`:

```js
// One door: nobody picks a seat, everybody leans. Tiers order how far an
// assignment sits from a player's stated lean, on each ladder.
export function prefTier(pref) {
  return pref === "judge" ? 2 : pref === "any" ? 1 : 0;
}

export function juryTier(pref) {
  return pref === "paint" ? 2 : pref === "any" ? 1 : 0;
}

// Who is held back for clipboards: judge-prefs first (FIFO), then any-prefs.
// Paint-prefs are never reserved — refusing a stated preference to protect
// jury supply would invert the contract.
export function juryReserveOrder(entries) {
  const sorted = [...entries].sort((a, b) => a.order - b.order);
  return [...sorted.filter((e) => e.pref === "judge"), ...sorted.filter((e) => e.pref === "any")];
}

export function paintEligible(entries, { pendingJurySeats = 0 } = {}) {
  const reserved = new Set(
    juryReserveOrder(entries).slice(0, Math.max(0, pendingJurySeats)).map((e) => e.userId),
  );
  return entries.filter((e) => {
    if (e.pref === "judge") return !reserved.has(e.userId) && e.waitSec >= FLEX_PAINT_SEC;
    if (e.pref === "any") return !reserved.has(e.userId);
    return true; // paint (and legacy entries without a pref)
  });
}
```

3c. In `pairScore`, replace the final `return` line with:

```js
  return diff + (rematch ? REMATCH_PENALTY : 0)
    + PREF_WEIGHT * (prefTier(a.pref) + prefTier(b.pref));
```

3d. Replace `choosePairs` entirely (iterative in-pass reserve — each formed pair is a duel that will need a jury):

```js
// Greedy minimum-score matching over feasible, paint-eligible pairs; ties go
// to the earliest joiners. Every committed pair adds 3 pending jury seats and
// re-reserves the pool before the next pick. Entries:
// {userId, mmr, rd, waitSec, lastOppId, order, pref?}.
export function choosePairs(entries, { pendingJurySeats = 0 } = {}) {
  let pool = [...entries].sort((a, b) => a.order - b.order);
  let pending = Math.max(0, pendingJurySeats);
  const pairs = [];
  while (pool.length >= 2) {
    const eligible = paintEligible(pool, { pendingJurySeats: pending });
    let best = null;
    for (let i = 0; i < eligible.length; i++) {
      for (let j = i + 1; j < eligible.length; j++) {
        const score = pairScore(eligible[i], eligible[j]);
        if (score !== null && (!best || score < best.score)) {
          best = { a: eligible[i], b: eligible[j], score };
        }
      }
    }
    if (!best) break;
    pool = pool.filter((e) => e !== best.a && e !== best.b);
    pairs.push({ a: best.a.userId, b: best.b.userId });
    pending += 3; // the new duel will need a jury
  }
  return pairs;
}
```

3e. Replace `choosePanel` entirely (tier-aware sort; identical behaviour when no candidate carries a pref):

```js
// Seat `need` critics. Order: clean before tainted (integrity outranks
// comfort), then judge → any → paint by lean, FIFO within judge/any and
// LIFO within paint (borrow the newest would-be painter — long waiters are
// closest to pairing). All-wet panels still swap in a clean dried anchor.
// Soft rules only — seats always fill when anyone is waiting.
export function choosePanel({ candidates, seated = [], need }) {
  if (need <= 0) return [];
  const ordered = candidates
    .map((c, i) => ({ c, key: [c.tainted ? 1 : 0, juryTier(c.pref ?? "judge"), c.pref === "paint" ? -i : i] }))
    .sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2])
    .map((x) => x.c);
  const picks = ordered.slice(0, need);
  const anchored = [...seated, ...picks].some((c) => c.dried);
  if (!anchored) {
    const anchor = ordered.find((c) => !c.tainted && c.dried && !picks.includes(c));
    if (anchor) picks[picks.length - 1] = anchor;
  }
  return picks.map((c) => c.userId);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/matchmaking.test.js`
Expected: PASS — 19 tests, 0 fail (12 old + 7 new; the old ones exercise the no-pref compat paths).

- [ ] **Step 5: Full suite stays green, commit**

Run: `npm test`
Expected: 197 tests, 0 fail. Then:

```bash
git add server/matchmaking.js server/matchmaking.test.js
git commit -m "feat: preference tiers, jury reserve, and tier-aware panels in pure matchmaking

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: One open queue in `server/game.js`

**Files:**
- Modify: `server/game.js`
- Modify: `server/game.test.js` (append 7 tests)
- Modify: `server.js` (the `queue:join` case)

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `joinQueue(userId, rawPref)` normalizing `drawer|critic` aliases and rejecting bad prefs with `"Bad pref"`; one `openQueue` of `{ userId, pref, joinedAt }`; unified `queue:status { size, pref, waitSec, radius? }`; `match:start`/`reveal` carry `drafted: true` for against-lean seats; `_testEnqueue(userIds)` keeps its string-array signature (entries get `pref: "paint"`).

- [ ] **Step 1: Write the failing tests**

Append to `server/game.test.js`:

```js
test("one door: legacy drawer/critic joins are preference aliases; bad prefs bounce", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "drawer");
  assert.equal(last("d1", "queue:status").pref, "paint");
  game.joinQueue("c1", "critic");
  assert.equal(last("c1", "queue:status").pref, "judge");
  game.joinQueue("d2", "bogus");
  assert.equal(last("d2", "error").message, "Bad pref");
});

test("one door: status counts the whole line, radius only for the paintable", () => {
  const { game, last } = harness();
  game.joinQueue("c1", "judge");
  const js = last("c1", "queue:status");
  assert.equal(js.size, 1);
  assert.equal(js.pref, "judge");
  assert.equal(js.radius, undefined); // not paint-eligible yet
  game.joinQueue("d1", "paint");
  const ps = last("d1", "queue:status");
  assert.equal(ps.size, 2);
  assert.equal(ps.pref, "paint");
  assert.ok(ps.radius >= 100);
  assert.equal(last("c1", "queue:status").radius, undefined);
});

test("one door: three paint-prefs — the odd one out is drafted to the jury", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "paint");
  game.joinQueue("d2", "paint");
  game.joinQueue("d3", "paint");
  assert.equal(last("d3", "match:start"), undefined);
  game.submitDrawing("d1", "data:image/png;base64,AAAA");
  game.submitDrawing("d2", "data:image/png;base64,BBBB");
  const r = last("d3", "reveal");
  assert.equal(r.role, "critic");
  assert.equal(r.drafted, true);
});

test("one door: five any-players rotate — three clipboards seat the jury", () => {
  const h = harness({
    users: Object.fromEntries(["u1", "u2", "u3", "u4", "u5"].map((n) => [n, makeUser(n)])),
  });
  for (const n of ["u1", "u2", "u3", "u4", "u5"]) h.game.joinQueue(n, "any");
  assert.ok(h.last("u1", "match:start"));
  assert.ok(h.last("u2", "match:start"));
  assert.equal(h.last("u3", "match:start"), undefined); // reserved for the jury
  h.game.submitDrawing("u1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("u2", "data:image/png;base64,BBBB");
  for (const n of ["u3", "u4", "u5"]) {
    const r = h.last(n, "reveal");
    assert.equal(r.role, "critic");
    assert.equal(r.drafted, undefined); // "any" is never against-lean
  }
});

test("one door: two lonely judges are walked to easels after the flex wait", () => {
  let t = 1_000_000;
  const h = harness({ now: () => t, users: { j1: makeUser("j1"), j2: makeUser("j2") } });
  h.game.joinQueue("j1", "judge");
  h.game.joinQueue("j2", "judge");
  assert.equal(h.last("j1", "match:start"), undefined);
  t += 61_000;
  h.game.tryPair();
  const s = h.last("j1", "match:start");
  assert.ok(s);
  assert.equal(s.drafted, true);
});

test("one door: waiting judges are reserved while a duel is being painted", () => {
  let t = 1_000_000;
  const h = harness({
    now: () => t,
    users: {
      d1: makeUser("d1"), d2: makeUser("d2"),
      j1: makeUser("j1"), j2: makeUser("j2"),
    },
  });
  h.game.joinQueue("d1", "paint");
  h.game.joinQueue("d2", "paint");
  h.game.joinQueue("j1", "judge");
  h.game.joinQueue("j2", "judge");
  t += 120_000;
  h.game.tryPair(); // long past the flex gate — but the live duel needs a jury
  assert.equal(h.last("j1", "match:start"), undefined);
  h.game.submitDrawing("d1", "data:image/png;base64,AAAA");
  h.game.submitDrawing("d2", "data:image/png;base64,BBBB");
  assert.equal(h.last("j1", "reveal").role, "critic");
  assert.equal(h.last("j1", "reveal").drafted, undefined); // their preference!
  assert.equal(h.last("j2", "reveal").role, "critic");
});

test("one door: a judge joining a starving jury is seated before any pairing", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "paint");
  game.joinQueue("d2", "paint");
  game.submitDrawing("d1", "data:image/png;base64,AAAA");
  game.submitDrawing("d2", "data:image/png;base64,BBBB");
  game.joinQueue("c1", "judge");
  assert.equal(last("c1", "reveal").role, "critic");
  assert.equal(last("c1", "reveal").drafted, undefined);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/game.test.js`
Expected: the 7 new tests FAIL (`pref` missing from `queue:status`, `"bogus"` produces `"Bad role"`, drafted flags absent, judges pair instantly, etc.). The 34 old tests still pass.

- [ ] **Step 3: Implement the wiring**

In `server/game.js`, make these exact edits:

3a. Replace the matchmaking import block with:

```js
import {
  choosePairs, choosePanel, searchRadius, isDriedCritic, paintEligible,
  PAIR_TICK_MS, RECENT_JUDGED_KEEP,
} from "./matchmaking.js";
```

3b. Replace the two queue declarations at the top of `createGame`:

```js
  const openQueue = []; // {userId, pref, joinedAt}, join order
```

(delete the `drawerQueue` and `criticQueue` lines; keep `lastRankedOpp`, `recentJudged`, `pairTimer` as they are).

3c. Add pref normalization right after the `friendErr` helper:

```js
  const PREFS = new Set(["paint", "judge", "any"]);
  const PREF_ALIASES = { drawer: "paint", critic: "judge" };
  const normalizePref = (value) => {
    const pref = PREF_ALIASES[value] ?? value;
    return PREFS.has(pref) ? pref : null;
  };
```

3d. Delete `queueOf(role)`. Add jury demand + entry builders in its place:

```js
  // Every live ranked duel is a jury the studio still owes seats to.
  function pendingJurySeats() {
    let seats = 0;
    for (const match of matches.values()) {
      if (match.mode === "ranked" && match.phase !== "done") {
        seats += Math.max(0, 3 - match.critics.length);
      }
    }
    return seats;
  }

  function queueEntries() {
    return openQueue.map((entry, order) => {
      const u = user(entry.userId);
      return {
        userId: entry.userId, pref: entry.pref,
        mmr: u.drawerMmr, rd: wetRd(u),
        waitSec: (now() - entry.joinedAt) / 1000,
        lastOppId: lastRankedOpp.get(entry.userId) ?? null,
        order,
      };
    });
  }
```

3e. Replace `broadcastQueueStatus` (no more role argument — update every call site in this file to `broadcastQueueStatus()`):

```js
  function broadcastQueueStatus() {
    if (!openQueue.length) return;
    const entries = queueEntries();
    const paintable = new Set(
      paintEligible(entries, { pendingJurySeats: pendingJurySeats() }).map((e) => e.userId),
    );
    for (const entry of entries) {
      const waitSec = Math.max(0, Math.floor(entry.waitSec));
      const msg = { type: "queue:status", size: entries.length, pref: entry.pref, waitSec };
      if (paintable.has(entry.userId)) {
        msg.radius = Math.round(searchRadius({ rd: entry.rd, waitSec }));
      }
      send(entry.userId, msg);
    }
  }
```

3f. Replace `removeFromQueues`:

```js
  function removeFromQueues(userId) {
    const i = openQueue.findIndex((entry) => entry.userId === userId);
    if (i !== -1) openQueue.splice(i, 1);
  }
```

3g. Replace `joinQueue` and `leaveQueue`:

```js
  function joinQueue(userId, rawPref) {
    if (byUser.has(userId)) return err(userId, "Already in a match");
    if (friendWaitByUser.has(userId)) return err(userId, "Leave your friend room first");
    const pref = normalizePref(rawPref);
    if (!pref) return err(userId, "Bad pref");
    removeFromQueues(userId);
    openQueue.push({ userId, pref, joinedAt: now() });
    // Serve the lean first: judges look for waiting clipboards before the
    // matcher considers them; painters try to pair before jury backfill.
    if (pref === "judge") {
      fillAllCritics();
      tryPair();
    } else {
      tryPair();
      fillAllCritics();
    }
    broadcastQueueStatus();
  }

  function leaveQueue(userId) {
    removeFromQueues(userId);
    send(userId, { type: "queue:status", size: 0 });
    broadcastQueueStatus();
  }
```

3h. `removeFromPublicQueues` shrinks to:

```js
  function removeFromPublicQueues(userId) {
    removeFromQueues(userId);
    broadcastQueueStatus();
  }
```

3i. In `schedulePairTick`, change the guard `if (drawerQueue.length < 2)` to `if (openQueue.length < 2)` and the timer body's `broadcastQueueStatus("drawer");` to `broadcastQueueStatus();`.

3j. Replace `tryPair`:

```js
  function tryPair() {
    const entries = queueEntries();
    const prefOf = new Map(entries.map((e) => [e.userId, e.pref]));
    const pairs = choosePairs(entries, { pendingJurySeats: pendingJurySeats() });
    for (const { a, b } of pairs) {
      removeFromQueues(a);
      removeFromQueues(b);
      createMatch(a, b, {
        mode: "ranked",
        drafted: { A: prefOf.get(a) === "judge", B: prefOf.get(b) === "judge" },
      });
    }
    if (pairs.length) broadcastQueueStatus();
    schedulePairTick();
  }
```

3k. `createMatch` signature gains `drafted = null`:

```js
  function createMatch(uidA, uidB, { mode, friendCode = null, invitedCritics = [], promptOverride = null, drafted = null }) {
```

and the `match:start` send inside its side loop gains one spread line (after the `mode, ranked…` line):

```js
        ...(drafted?.[side] ? { drafted: true } : {}),
```

3l. In `fillCritics`, replace the guard and the candidate build; stamp drafted critics:

```js
    if (need <= 0 || !openQueue.length) return;
    const painters = [match.a.userId, match.b.userId];
    const chosen = choosePanel({
      candidates: openQueue
        .filter((entry) => !painters.includes(entry.userId))
        .map((entry) => {
          const recent = recentJudged.get(entry.userId) ?? [];
          return {
            userId: entry.userId,
            pref: entry.pref,
            dried: isDriedCritic(user(entry.userId).criticMatches),
            tainted: painters.some((id) => recent.includes(id)),
          };
        }),
      seated: match.critics.map((c) => ({ dried: isDriedCritic(user(c.userId).criticMatches) })),
      need,
    });
    for (const uid of chosen) {
      const draftedCritic = openQueue.find((e) => e.userId === uid)?.pref === "paint";
      removeFromQueues(uid);
      match.critics.push({ userId: uid, rating: null });
      byUser.set(uid, match.id);
      send(uid, { ...revealPayload(match, { role: "critic" }), ...(draftedCritic ? { drafted: true } : {}) });
    }
    if (chosen.length) {
      broadcastQueueStatus();
      broadcastProgress(match);
    }
```

3m. In `disconnect`, collapse the two `broadcastQueueStatus("drawer"/"critic")` calls into one `broadcastQueueStatus();`.

3n. Replace `_testEnqueue`:

```js
  function _testEnqueue(userIds) {
    for (const userId of userIds) openQueue.push({ userId, pref: "paint", joinedAt: now() });
  }
```

3o. In `server.js`, change the `queue:join` case to pass the new field with the legacy fallback:

```js
      case "queue:join":
        if (atTourney) return send(userId, { type: "error", message: "Leave your tournament first" });
        return game.joinQueue(userId, msg.pref ?? msg.role);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/game.test.js`
Expected: PASS — 41 tests, 0 fail. The old tests ride the aliases (all `"drawer"`/`"critic"` joins normalize; harness users are rd-60 equals so pairing behaviour is unchanged; jury FIFO tests all join as `"critic"` → equal tier → order preserved).

- [ ] **Step 5: Full suite stays green, commit**

Run: `npm test`
Expected: 204 tests, 0 fail. Then:

```bash
git add server/game.js server/game.test.js server.js
git commit -m "feat: one open queue — roles assigned by studio need, preference as a lean

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: One-door client — lobby cards, unified queue screen, drafted toasts

**Files:**
- Modify: `src/App.jsx`
- Modify: `src/components/Lobby.jsx`
- Modify: `src/components/QueueScreen.jsx` (full replacement)
- Modify: `src/components/ResultsScreen.jsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `queue:status { size, pref, waitSec, radius? }`, `drafted` flags from Task 2.
- Produces: `onQueue(pref)` / `onQueueAgain(pref)` callbacks now carry `"paint" | "judge" | "any"`; `QueueScreen` props become `{ pref, size, user, door, onCancel }`. Nothing downstream depends on this task.

- [ ] **Step 1: App.jsx — pref state, join payload, drafted toasts**

Replace the `queueRole` state line with:

```js
  const [queuePref, setQueuePref] = useState(null);
```

In `handleMessage`, replace the `match:start` and `reveal` case openers so each toasts a drafted seat:

```js
      case "match:start":
        if (msg.drafted) showToast("Every easel counts tonight — the studio needed you painting!");
        setMatch(msg);
        setFriendRoom(null);
        setSubmitted(false); setOppStrokes(0); setOppSubmitted(false);
        setScreen("drawing");
        break;
```

```js
      case "reveal":
        if (msg.drafted) showToast("The jury was one good eye short — you're seated with a clipboard.");
        setReveal(msg);
        setProgress({ count: 0, needed: 3, ratingEndsAt: msg.ratingEndsAt });
        setScreen("rating");
        break;
```

Replace `queueAs`:

```js
  function queueAs(pref) {
    setQueuePref(pref); setQueueSize(1); setQueueDoor(null); setScreen("queue");
    send({ type: "queue:join", pref });
  }
```

Replace the queue screen render line:

```jsx
      {screen === "queue" && <QueueScreen pref={queuePref} size={queueSize} door={queueDoor} user={user} onCancel={cancelQueue} />}
```

- [ ] **Step 2: Lobby.jsx — preference cards + the anywhere button**

In the `mode-grid`, change the two `ModeBlob` call sites: the paint blob's `cta` becomes `"I'd rather paint"` and `onClick={() => onQueue("paint")}`; the judge blob's `cta` becomes `"I'd rather judge"` and `onClick={() => onQueue("judge")}`.

Directly after the closing `</div>` of `.mode-grid`, insert:

```jsx
      <div className="any-door">
        <button className="btn btn-grape" onClick={() => onQueue("any")}>
          <Sparkles size={18} /> Deal me in anywhere
        </button>
        <p>One door, one line — the studio seats you where the night needs you, leaning your way.</p>
      </div>
```

(`Sparkles` is already imported in Lobby.jsx.)

- [ ] **Step 3: QueueScreen.jsx — full replacement**

```jsx
import { ArrowLeft } from "lucide-react";
import { Blobby, PAINTS, Tape } from "./paint.jsx";
import RankBadge from "./RankBadge.jsx";

const LEAN = {
  paint: {
    tone: "strawberry", art: PAINTS.strawberry, chip: "leaning: painting 🖌",
    copy: "We're hunting a rival near your level — though if a jury runs short, your good eye may be borrowed first.",
  },
  judge: {
    tone: "sky", art: PAINTS.sky, chip: "leaning: judging 👁",
    copy: "Two fresh canvases are headed for your clipboard — and if the easels run empty, the studio may hand you a brush.",
  },
  any: {
    tone: "sunshine", art: PAINTS.sunshine, chip: "leaning: anywhere 🎲",
    copy: "You said anywhere — the studio will seat you at the first easel or clipboard the night needs.",
  },
};

export default function QueueScreen({ pref, size, user, door, onCancel }) {
  const lean = LEAN[pref] ?? LEAN.any;
  return (
    <main className="queue-stage">
      <section className="blob blob-pop queue-card">
        <Tape pos="c" tone={lean.tone} />
        <div className="bucket-scene" aria-hidden>
          <Blobby className="bucket-blobby" mood="stir" color={lean.art} size={72} drips={false} />
          <div className="bucket"><div className="bucket-swirl" /></div>
          <span className="bucket-brush" />
        </div>
        <span className="eyebrow">one door, one line</span>
        <h1>Finding your seat in the studio…</h1>
        <p>{lean.copy}</p>
        <span className="queue-lean">{lean.chip}</span>
        <div className="queue-rank">
          <span>matching from</span>
          {pref !== "judge" && (
            <RankBadge rank={user?.drawerRank} mmr={user?.drawerMmr} wet={user?.drawerProvisional} progress />
          )}
          {pref !== "paint" && (
            <RankBadge rank={user?.criticRank} mmr={user?.criticMmr} wet={user?.criticProvisional} progress />
          )}
        </div>
        {door && (
          <div className="queue-door">
            searching ±{door.radius} MMR
            {door.waitSec >= 10 && <span> · opening the door wider…</span>}
          </div>
        )}
        <div className="queue-dots" aria-hidden><i /><i /><i /></div>
        <div className="queue-count"><strong>{size}</strong> {size === 1 ? "creative soul" : "creative souls"} in the studio line</div>
        <div><button className="btn btn-ghost" onClick={onCancel}><ArrowLeft size={17} /> Back to lobby</button></div>
      </section>
    </main>
  );
}
```

- [ ] **Step 4: ResultsScreen.jsx — pref buttons**

In the ranked `result-actions` block, change the two `onQueueAgain` calls: `onQueueAgain("drawer")` → `onQueueAgain("paint")` and `onQueueAgain("critic")` → `onQueueAgain("judge")`. Labels stay.

- [ ] **Step 5: styles.css — lean chip + anywhere door**

After the `.queue-door` rule (~line 1067), add:

```css
.queue-lean { display: inline-block; align-self: center; background: #fff8e2; border: 2px dashed var(--ink); border-radius: 999px; padding: .28rem .8rem; font-size: .72rem; font-weight: 900; margin-bottom: .6rem; }
.any-door { display: grid; justify-items: center; gap: .5rem; margin: 1.05rem 0 1.6rem; text-align: center; }
.any-door p { color: var(--muted); font-size: .8rem; font-weight: 700; max-width: 44ch; }
```

- [ ] **Step 6: Verify build + suite, commit**

Run: `npm test && npm run build`
Expected: 204 tests, 0 fail; vite build succeeds. Then:

```bash
git add src/App.jsx src/components/Lobby.jsx src/components/QueueScreen.jsx src/components/ResultsScreen.jsx src/styles.css
git commit -m "feat: one-door lobby — preference cards, anywhere button, unified queue screen, drafted toasts

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Drivers, README, live smoke

**Files:**
- Modify: `e2e-smoke.js`
- Modify: `README.md`

**Interfaces:**
- Consumes: the pref protocol from Task 2. Nothing new produced.

- [ ] **Step 1: e2e-smoke.js — pref protocol (one legacy join stays on purpose)**

Replace the two drawer joins (~line 71):

```js
d1.client.send({ type: "queue:join", pref: "paint" });
d2.client.send({ type: "queue:join", pref: "paint" });
```

Replace the critic joins (~line 87):

```js
for (const c of [c1, c2, c3]) c.client.send({ type: "queue:join", pref: "judge" });
```

Leave the tournament-guard join (~line 317, `role: "drawer"`) untouched — it now doubles as live coverage of the legacy alias.

- [ ] **Step 2: README — one door copy**

In the "Playing locally with 5 users" section, replace the sentence
"Sign up a fresh user in each tab, queue the two drawers, draw, submit both,
then queue the three critics and rate." with:

```
Sign up a fresh user in each tab. The studio has one queue: lean the two
drawer tabs toward painting ("I'd rather paint"), the three critic tabs
toward judging, draw, submit both, then rate. (Preferences are leans, not
locks — "Deal me in anywhere" lets the studio choose your seat.)
```

In the "Ranked ladder" section, insert before the studio-door paragraph:

```
The ranked queue is **one door**: you don't pick painter or critic, you
lean — "I'd rather paint", "I'd rather judge", or "deal me in anywhere" —
and the studio seats you where the night needs you. Waiting players are
reserved for juries that live duels will soon need; a would-be painter can
be handed a clipboard when the jury runs short, and judges who wait a full
minute with nothing to judge are walked to an easel so the night can start.
```

- [ ] **Step 3: Full suite + build + live smoke**

```bash
npm test
npm run build
node server.js &
sleep 1
node e2e-smoke.js
kill %1
```

Expected: 204 tests 0 fail; build clean; e2e-smoke prints its final PASS summary (fresh accounts pair instantly through the one door; the tournament guard still bounces the legacy-alias join).

- [ ] **Step 4: Commit**

```bash
git add e2e-smoke.js README.md
git commit -m "feat: e2e pref protocol + one-door README copy

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: Outer repo — plan checkboxes + gitlink bump

**Files:**
- Modify: `docs/superpowers/plans/2026-07-24-pvpaint2-open-queue.md` (checkboxes)
- Modify: outer gitlink `pvpaint2`

- [ ] **Step 1: Tick every completed checkbox in this plan file.**

- [ ] **Step 2: Commit docs + pointer (outer repo)**

From `/workspaces/Contracts`:

```bash
git add docs/superpowers/plans/2026-07-24-pvpaint2-open-queue.md pvpaint2
git commit -m "docs(pvpaint2): open-queue plan executed — all steps checked; bump studio pointer

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

Expected: one outer commit containing the checked plan and the new `pvpaint2` gitlink hash.
