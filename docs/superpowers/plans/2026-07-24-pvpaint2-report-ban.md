# PvPaint 2 — Red Flags & Studio Keepers (report/ban) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add player red-flag reporting, automatic canvas taping, a keeper (moderator) review desk, and account bans, per `docs/superpowers/specs/2026-07-24-pvpaint2-report-ban-design.md`.

**Architecture:** `server/store.js` gains `reports`/`hiddenPics` collections and `keeper`/`banned` user fields; a new pure `server/moderation.js` owns validation, auto-tape/un-tape, resolution, and bans; `server.js` wires thin REST routes, the `/pics` tape gate, banned-session rejection, and the WS kick; the client gains a `ReportModal`, flag buttons on the rating/results/profile screens, taped-canvas rendering, and a `KeeperDesk` screen gated by the self-only `keeper` flag.

**Tech Stack:** Node ≥ 20 ESM (global `fetch` in the live check), `node --test` + `assert/strict`, express static gating, React (vite) client.

## Global Constraints

- Scope: `pvpaint2/` plus this plan file and the outer gitlink.
- **Git: `pvpaint2/` is an embedded git repo (dojo pattern). Each task commits INSIDE `/workspaces/Contracts/pvpaint2`. The outer repo is touched only by the final task (plan checkboxes + gitlink bump).**
- **Depends on the open-queue plan (same date) being executed first.** Baseline: 204 tests, 0 fail.
- Constants (exact values from the spec): report cap 300 (`reportCap` option), `OPEN_REPORT_CAP = 10`, `AUTO_TAPE_REPORTERS = 2`, `NOTE_MAX = 140`; contexts `"drawing" | "comment" | "profile"`.
- Drawing flags identify targets by `(matchId, side)` — never by username (canvases are anonymous during rating). Pic keys are `"<matchId>-<side>"`.
- Bans never touch MMR, matches, wins, or trophies. Automation only tapes; only humans ban.
- Public payloads never advertise who is a keeper; only self-responses (`register`/`login`/`me`/`identified`) carry `keeper: true`.
- All user-facing copy stays in the wet-paint voice ("red flag", "taped over", "keepers", "brushes").
- Working directory for all commands: `/workspaces/Contracts/pvpaint2` unless the step says otherwise.

---

### Task 1: Store foundations — collections, migration, report cap

**Files:**
- Modify: `server/store.js`
- Modify: `server/store.test.js` (edit 2 assertions, append 3 tests)

**Interfaces:**
- Consumes: nothing new.
- Produces: `data.reports` (array, newest first) and `data.hiddenPics` (array of `"<matchId>-<side>"`) on every store; `migrateUser` defaults `keeper: false` and `banned: null`; `createStore(filePath, { reportCap = 300, ... })`; `store.addReport(report)` — unshifts and evicts oldest **resolved** first, oldest open only when everything is open.

- [x] **Step 1: Update + write the failing tests**

In `server/store.test.js`, the "fresh store has empty shape" assertion becomes:

```js
  assert.deepEqual(s.data, { users: {}, tokens: {}, matches: [], tourneys: [], reports: [], hiddenPics: [] });
```

Then append:

```js
test("moderation migration: stores gain reports/hiddenPics, users gain keeper/banned", () => {
  const file = tmpFile();
  const seed = createStore(file);
  seed.flush();
  writeFileSync(file, JSON.stringify({
    users: { u1: { id: "u1", username: "bob", drawerMmr: 1300, criticMmr: 1250 } },
    tokens: {}, matches: [],
  }));
  const store = createStore(file);
  assert.deepEqual(store.data.reports, []);
  assert.deepEqual(store.data.hiddenPics, []);
  assert.equal(store.data.users.u1.keeper, false);
  assert.equal(store.data.users.u1.banned, null);
});

test("addReport caps at reportCap, evicting resolved flags first", () => {
  const s = createStore(tmpFile(), { reportCap: 3 });
  s.addReport({ id: "r0", status: "dismissed" });
  s.addReport({ id: "r1", status: "open" });
  s.addReport({ id: "r2", status: "upheld" });
  s.addReport({ id: "r3", status: "open" });
  assert.deepEqual(s.data.reports.map((r) => r.id), ["r3", "r2", "r1"]);
  s.addReport({ id: "r4", status: "open" });
  assert.deepEqual(s.data.reports.map((r) => r.id), ["r4", "r3", "r1"]);
});

test("addReport in the pathological all-open case drops the oldest", () => {
  const s = createStore(tmpFile(), { reportCap: 2 });
  for (const id of ["a", "b", "c"]) s.addReport({ id, status: "open" });
  assert.deepEqual(s.data.reports.map((r) => r.id), ["c", "b"]);
});
```

- [x] **Step 2: Run tests to verify they fail**

Run: `node --test server/store.test.js`
Expected: FAIL — the edited shape assertion (no `reports` key yet), plus `s.addReport is not a function`.

- [x] **Step 3: Implement**

In `server/store.js`:

3a. `EMPTY` becomes:

```js
const EMPTY = () => ({ users: {}, tokens: {}, matches: [], tourneys: [], reports: [], hiddenPics: [] });
```

3b. Append inside `migrateUser`, before the `delete` lines:

```js
  if (user.keeper !== true) user.keeper = false;
  if (user.banned === undefined) user.banned = null;
```

3c. `createStore` options gain `reportCap = 300`:

```js
export function createStore(filePath, { matchCap = 200, tourneyCap = 40, reportCap = 300, onEvict, onEvictTourney } = {}) {
```

3d. Add next to `addTourney`, and export it in the returned object (`return { data, save, flush, addMatch, addTourney, addReport };`):

```js
  // Flags are ledger-lite: over the cap, resolved ones fall off first; open
  // flags are only dropped when literally everything is still open.
  function addReport(report) {
    data.reports.unshift(report);
    while (data.reports.length > reportCap) {
      const i = data.reports.findLastIndex((r) => r.status !== "open");
      data.reports.splice(i === -1 ? data.reports.length - 1 : i, 1);
    }
    save();
  }
```

- [x] **Step 4: Run tests to verify they pass**

Run: `node --test server/store.test.js`
Expected: PASS — 13 tests, 0 fail.

- [x] **Step 5: Full suite stays green, commit**

Run: `npm test`
Expected: 207 tests, 0 fail. Then:

```bash
git add server/store.js server/store.test.js
git commit -m "feat: store grows reports + hiddenPics, keeper/banned user fields, capped addReport

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Game accessor + persisted jury comments

**Files:**
- Modify: `server/game.js`
- Modify: `server/game.test.js` (flip 1 assertion, append 1 test)

**Interfaces:**
- Consumes: nothing new.
- Produces: `game.matchParticipants(matchId) -> { aUserId, bUserId, criticIds } | null` (live matches only; null once finalized/cleaned); stored match summaries keep `commentA`/`commentB` on each critic entry.

- [x] **Step 1: Update + write the failing tests**

In `server/game.test.js`, find the stored-match assertion

```js
  assert.equal(m.critics[0].commentA, undefined);
```

and replace it with:

```js
  assert.equal(m.critics[0].commentA, "bold lines");
```

Then append:

```js
test("matchParticipants answers for live matches and null after cleanup", () => {
  const { game, last } = harness();
  game.joinQueue("d1", "paint");
  game.joinQueue("d2", "paint");
  const id = last("d1", "match:start").matchId;
  game.joinQueue("c1", "judge");
  game.submitDrawing("d1", "data:image/png;base64,AAAA");
  game.submitDrawing("d2", "data:image/png;base64,BBBB");
  assert.deepEqual(game.matchParticipants(id), { aUserId: "d1", bUserId: "d2", criticIds: ["c1"] });
  assert.equal(game.matchParticipants("nope"), null);
});
```

- [x] **Step 2: Run tests to verify they fail**

Run: `node --test server/game.test.js`
Expected: FAIL — the flipped assertion (comments are currently stripped) and `game.matchParticipants is not a function`.

- [x] **Step 3: Implement**

In `server/game.js`:

3a. In `finalize`, inside the `store.addMatch({ ... })` call, replace the line

```js
      critics: criticResults.map(({ commentA, commentB, ...keep }) => keep),
```

with:

```js
      critics: criticResults,
```

3b. Add next to `matchOf`:

```js
  // Moderation peeks at live rooms: who painted which side, who judged.
  function matchParticipants(matchId) {
    const match = matches.get(matchId);
    if (!match) return null;
    return {
      aUserId: match.a.userId, bUserId: match.b.userId,
      criticIds: match.critics.map((c) => c.userId),
    };
  }
```

3c. Add `matchParticipants,` to the returned API object (next to `identifySnapshot, publicUser`).

- [x] **Step 4: Run tests to verify they pass**

Run: `node --test server/game.test.js`
Expected: PASS — 43 tests, 0 fail.

- [x] **Step 5: Full suite stays green, commit**

Run: `npm test`
Expected: 208 tests, 0 fail. Then:

```bash
git add server/game.js server/game.test.js
git commit -m "feat: matchParticipants accessor + jury comments persist in stored matches

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: Pure moderation module

**Files:**
- Create: `server/moderation.js`
- Create: `server/moderation.test.js`

**Interfaces:**
- Consumes: `store` (Task 1 shape incl. `addReport`), optional `matchParticipants` (Task 2 signature), injected `now`.
- Produces (later tasks rely on these exact names):
  - `createModeration({ store, now = Date.now, matchParticipants = () => null })` returning:
    - `submitReport(reporterUser, { target?, matchId?, side?, context, note? }) -> { ok: true, report } | { ok: false, status, error }`
    - `resolveReport(keeperUser, id, action) -> { ok, ... }` (`action: "dismiss" | "uphold"`)
    - `ban(keeperUser, username, reason?) -> { ok: true, userId, username } | fail`
    - `unban(username) -> { ok: true, userId } | fail`
    - `isHidden(key) -> boolean`, `picKey(matchId, side) -> string`
    - `scrubPics(entry) -> entry` (nulls hidden sides, adds `taped: { A?: true, B?: true }`)
    - `listReports(limitResolved = 20) -> enriched[]`, `bannedList() -> [{ username, at, by, reason }]`
  - `parseKeepers(env) -> string[]` (lowercased names), `applyKeepers(store, names)` (additive)
  - Constants: `OPEN_REPORT_CAP = 10`, `AUTO_TAPE_REPORTERS = 2`, `NOTE_MAX = 140`

- [x] **Step 1: Write the failing tests**

Create `server/moderation.test.js`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createModeration, applyKeepers, parseKeepers, OPEN_REPORT_CAP } from "./moderation.js";

function makeUser(id, over = {}) {
  return { id, username: id, keeper: false, banned: null, ...over };
}

function makeStore({ users = {}, matches = [], tokens = {} } = {}) {
  const data = { users, tokens, matches, reports: [], hiddenPics: [] };
  return {
    data,
    save() {},
    addReport(report) { data.reports.unshift(report); },
  };
}

function seed() {
  const users = {
    rita: makeUser("rita"), rob: makeUser("rob"), rex: makeUser("rex"),
    tina: makeUser("tina"), cara: makeUser("cara"),
    keep: makeUser("keep", { keeper: true }),
  };
  const matches = [{
    id: "m1", prompt: "a haunted lighthouse",
    a: { userId: "tina", username: "tina" },
    b: { userId: "rob", username: "rob" },
    critics: [{ userId: "cara", username: "cara", commentA: "wobbly", commentB: "" }],
    pics: { A: "/pics/m1-A.png", B: "/pics/m1-B.png" },
  }];
  const store = makeStore({ users, matches, tokens: { t1: "tina", t2: "tina", t3: "rob" } });
  const mod = createModeration({ store, now: () => 1_700_000_000_000 });
  return { store, mod };
}

test("a drawing flag names a side and the keepers get the painter", () => {
  const { store, mod } = seed();
  const r = mod.submitReport(store.data.users.rita, { matchId: "m1", side: "A", context: "drawing", note: " rude! " });
  assert.equal(r.ok, true);
  const saved = store.data.reports[0];
  assert.equal(saved.targetId, "tina");
  assert.equal(saved.side, "A");
  assert.equal(saved.matchId, "m1");
  assert.equal(saved.note, "rude!");
  assert.equal(saved.status, "open");
});

test("flags that make no sense bounce with the right status", () => {
  const { store, mod } = seed();
  const rita = store.data.users.rita;
  assert.equal(mod.submitReport(rita, { context: "nope" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "profile", target: "ghost" }).status, 404);
  assert.equal(mod.submitReport(rita, { context: "profile", target: "rita" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "profile", target: "rob", matchId: "m1" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "profile", target: "rob", note: "x".repeat(141) }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "drawing", matchId: "m1", side: "C" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "drawing", matchId: "nope", side: "A" }).status, 404);
  assert.equal(mod.submitReport(store.data.users.tina, { context: "drawing", matchId: "m1", side: "A" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "comment", matchId: "m1", target: "rob" }).status, 400);
  assert.equal(mod.submitReport(rita, { context: "comment", matchId: "m1", target: "cara" }).ok, true);
});

test("live matches count: the accessor answers before the store does", () => {
  const users = { p1: makeUser("p1"), p2: makeUser("p2"), r1: makeUser("r1") };
  const store = makeStore({ users });
  const mod = createModeration({
    store,
    matchParticipants: (id) => (id === "live1" ? { aUserId: "p1", bUserId: "p2", criticIds: [] } : null),
  });
  const r = mod.submitReport(users.r1, { matchId: "live1", side: "B", context: "drawing" });
  assert.equal(r.ok, true);
  assert.equal(store.data.reports[0].targetId, "p2");
});

test("the same flag twice is a 409; a different context is its own flag", () => {
  const { store, mod } = seed();
  const rita = store.data.users.rita;
  assert.equal(mod.submitReport(rita, { matchId: "m1", side: "A", context: "drawing" }).ok, true);
  assert.equal(mod.submitReport(rita, { matchId: "m1", side: "A", context: "drawing" }).status, 409);
  assert.equal(mod.submitReport(rita, { context: "profile", target: "tina" }).ok, true);
});

test("a reporter with a full stack gets a 429", () => {
  const { store, mod } = seed();
  const rita = store.data.users.rita;
  for (let i = 0; i < OPEN_REPORT_CAP; i++) {
    store.data.users[`t${i}`] = makeUser(`t${i}`);
    assert.equal(mod.submitReport(rita, { context: "profile", target: `t${i}` }).ok, true);
  }
  assert.equal(mod.submitReport(rita, { context: "profile", target: "rob" }).status, 429);
});

test("two distinct flags tape a canvas; one voice does not", () => {
  const { store, mod } = seed();
  mod.submitReport(store.data.users.rita, { matchId: "m1", side: "A", context: "drawing" });
  assert.equal(mod.isHidden("m1-A"), false);
  mod.submitReport(store.data.users.rex, { matchId: "m1", side: "A", context: "drawing" });
  assert.equal(mod.isHidden("m1-A"), true);
  assert.equal(mod.isHidden("m1-B"), false);
});

test("dismissing the last open flag pulls the tape; upholding leaves it", () => {
  const { store, mod } = seed();
  const keep = store.data.users.keep;
  mod.submitReport(store.data.users.rita, { matchId: "m1", side: "A", context: "drawing" });
  mod.submitReport(store.data.users.rex, { matchId: "m1", side: "A", context: "drawing" });
  const [second, first] = store.data.reports; // newest first
  assert.equal(mod.resolveReport(keep, second.id, "dismiss").ok, true);
  assert.equal(mod.isHidden("m1-A"), true); // first is still open
  assert.equal(mod.resolveReport(keep, first.id, "dismiss").ok, true);
  assert.equal(mod.isHidden("m1-A"), false);

  mod.submitReport(store.data.users.rita, { matchId: "m1", side: "B", context: "drawing" });
  mod.submitReport(store.data.users.rex, { matchId: "m1", side: "B", context: "drawing" });
  const upheld = store.data.reports[0];
  assert.equal(mod.resolveReport(keep, upheld.id, "uphold").ok, true);
  assert.equal(mod.isHidden("m1-B"), true);
  assert.equal(upheld.resolvedBy, "keep");
});

test("resolution guards: unknown, bad action, double resolve", () => {
  const { store, mod } = seed();
  const keep = store.data.users.keep;
  assert.equal(mod.resolveReport(keep, "zz", "dismiss").status, 404);
  mod.submitReport(store.data.users.rita, { context: "profile", target: "rob" });
  const r = store.data.reports[0];
  assert.equal(mod.resolveReport(keep, r.id, "shred").status, 400);
  mod.resolveReport(keep, r.id, "dismiss");
  assert.equal(mod.resolveReport(keep, r.id, "dismiss").status, 409);
});

test("a ban confiscates brushes and every token; keepers are unbannable", () => {
  const { store, mod } = seed();
  const keep = store.data.users.keep;
  const r = mod.ban(keep, "tina", "slurs on the wall");
  assert.equal(r.ok, true);
  assert.equal(store.data.users.tina.banned.by, "keep");
  assert.equal(store.data.users.tina.banned.reason, "slurs on the wall");
  assert.deepEqual(Object.keys(store.data.tokens), ["t3"]);
  assert.equal(mod.ban(keep, "tina").status, 409);
  assert.equal(mod.ban(keep, "keep").status, 400);
  assert.equal(mod.ban(keep, "ghost").status, 404);
});

test("unban puts the brushes back", () => {
  const { store, mod } = seed();
  const keep = store.data.users.keep;
  assert.equal(mod.unban("tina").status, 409);
  mod.ban(keep, "tina");
  assert.deepEqual(mod.bannedList().map((b) => b.username), ["tina"]);
  assert.equal(mod.unban("tina").ok, true);
  assert.equal(store.data.users.tina.banned, null);
  assert.deepEqual(mod.bannedList(), []);
});

test("scrubPics tapes hidden sides; listReports carries the evidence", () => {
  const { store, mod } = seed();
  mod.submitReport(store.data.users.rita, { matchId: "m1", side: "A", context: "drawing" });
  mod.submitReport(store.data.users.rex, { matchId: "m1", side: "A", context: "drawing" });
  const scrubbed = mod.scrubPics({ id: "m1", pics: { A: "/pics/m1-A.png", B: "/pics/m1-B.png" } });
  assert.equal(scrubbed.pics.A, null);
  assert.equal(scrubbed.taped.A, true);
  assert.equal(scrubbed.pics.B, "/pics/m1-B.png");
  assert.equal(mod.scrubPics({ id: "m9", pics: { A: "/pics/m9-A.png" } }).taped, undefined);

  mod.submitReport(store.data.users.rita, { matchId: "m1", target: "cara", context: "comment" });
  const list = mod.listReports();
  const drawing = list.find((x) => x.context === "drawing" && x.reporter === "rita");
  assert.equal(drawing.target, "tina");
  assert.equal(drawing.prompt, "a haunted lighthouse");
  assert.equal(drawing.pic.key, "m1-A");
  const comment = list.find((x) => x.context === "comment");
  assert.equal(comment.comments.A, "wobbly");
});

test("KEEPERS parsing and additive appointment", () => {
  const { store } = seed();
  assert.deepEqual(parseKeepers(" Rita, ghost ,rob "), ["rita", "ghost", "rob"]);
  applyKeepers(store, parseKeepers("RITA,rob"));
  assert.equal(store.data.users.rita.keeper, true);
  assert.equal(store.data.users.rob.keeper, true);
  assert.equal(store.data.users.keep.keeper, true);
  applyKeepers(store, []);
  assert.equal(store.data.users.rita.keeper, true); // additive only
});
```

- [x] **Step 2: Run tests to verify they fail**

Run: `node --test server/moderation.test.js`
Expected: FAIL to load — `Cannot find module .../server/moderation.js`.

- [x] **Step 3: Write the implementation**

Create `server/moderation.js`:

```js
import { randomUUID } from "node:crypto";

// Red flags & studio keepers: automation only tapes (reversible); humans ban.
export const REPORT_CONTEXTS = new Set(["drawing", "comment", "profile"]);
export const OPEN_REPORT_CAP = 10;
export const AUTO_TAPE_REPORTERS = 2;
export const NOTE_MAX = 140;

export function parseKeepers(env) {
  return String(env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

// Additive: the env can appoint keepers, only a data-file edit demotes one.
export function applyKeepers(store, names) {
  if (!names.length) return;
  for (const u of Object.values(store.data.users)) {
    if (names.includes(u.username.toLowerCase())) u.keeper = true;
  }
  store.save();
}

export function createModeration({ store, now = Date.now, matchParticipants = () => null }) {
  const fail = (status, error) => ({ ok: false, status, error });

  const userByName = (name) => {
    const lower = String(name ?? "").toLowerCase();
    return Object.values(store.data.users).find((u) => u.username.toLowerCase() === lower);
  };

  function participants(matchId) {
    const live = matchParticipants(matchId);
    if (live) return live;
    const m = store.data.matches.find((x) => x.id === matchId);
    if (!m) return null;
    return {
      aUserId: m.a.userId, bUserId: m.b.userId,
      criticIds: (m.critics ?? []).map((c) => c.userId),
    };
  }

  const picKey = (matchId, side) => `${matchId}-${side}`;
  const isHidden = (key) => store.data.hiddenPics.includes(key);

  function tape(key) {
    if (!isHidden(key)) {
      store.data.hiddenPics.push(key);
      store.save();
    }
  }

  function untapeIfClear(matchId, side) {
    const stillOpen = store.data.reports.some((r) =>
      r.status === "open" && r.context === "drawing" && r.matchId === matchId && r.side === side);
    if (!stillOpen) {
      store.data.hiddenPics = store.data.hiddenPics.filter((k) => k !== picKey(matchId, side));
      store.save();
    }
  }

  function submitReport(reporter, { target, matchId = null, side = null, context, note = "" } = {}) {
    if (!REPORT_CONTEXTS.has(context)) return fail(400, "Bad context");
    const trimmed = String(note ?? "").trim();
    if (trimmed.length > NOTE_MAX) return fail(400, `Notes cap at ${NOTE_MAX} characters`);

    let targetUser = null;
    if (context === "drawing") {
      if (side !== "A" && side !== "B") return fail(400, "Flag a side: A or B");
      const p = matchId && participants(matchId);
      if (!p) return fail(404, "That wall has come down");
      targetUser = store.data.users[side === "A" ? p.aUserId : p.bUserId];
      if (!targetUser) return fail(404, "That painter left the studio");
    } else {
      targetUser = userByName(target);
      if (!targetUser) return fail(404, "No artist by that name");
      if (context === "comment") {
        const p = matchId && participants(matchId);
        if (!p) return fail(404, "That wall has come down");
        if (!p.criticIds.includes(targetUser.id)) return fail(400, "They did not judge that duel");
      } else if (matchId) {
        return fail(400, "Profile flags carry no match");
      }
    }
    if (targetUser.id === reporter.id) return fail(400, "You cannot flag yourself");

    const open = store.data.reports.filter((r) => r.status === "open");
    const keptMatchId = context === "profile" ? null : matchId;
    if (open.some((r) => r.reporterId === reporter.id && r.targetId === targetUser.id
        && r.matchId === keptMatchId && r.context === context)) {
      return fail(409, "Already flagged — the keepers have it");
    }
    if (open.filter((r) => r.reporterId === reporter.id).length >= OPEN_REPORT_CAP) {
      return fail(429, "The keepers already have a stack from you");
    }

    const report = {
      id: randomUUID().slice(0, 8),
      reporterId: reporter.id, targetId: targetUser.id,
      matchId: keptMatchId, side: context === "drawing" ? side : null,
      context, note: trimmed,
      createdAt: new Date(now()).toISOString(),
      status: "open", resolvedBy: null, resolvedAt: null,
    };
    store.addReport(report);

    if (context === "drawing") {
      const reporters = new Set(store.data.reports
        .filter((r) => r.status === "open" && r.context === "drawing"
          && r.matchId === matchId && r.side === side)
        .map((r) => r.reporterId));
      if (reporters.size >= AUTO_TAPE_REPORTERS) tape(picKey(matchId, side));
    }
    return { ok: true, report };
  }

  function resolveReport(keeper, id, action) {
    const report = store.data.reports.find((r) => r.id === id);
    if (!report) return fail(404, "No such flag");
    if (action !== "dismiss" && action !== "uphold") return fail(400, "Bad action");
    if (report.status !== "open") return fail(409, "Already resolved");
    report.status = action === "dismiss" ? "dismissed" : "upheld";
    report.resolvedBy = keeper.username;
    report.resolvedAt = new Date(now()).toISOString();
    if (report.status === "dismissed" && report.context === "drawing" && report.matchId) {
      untapeIfClear(report.matchId, report.side);
    }
    store.save();
    return { ok: true, report };
  }

  function ban(keeper, username, reason = "") {
    const target = userByName(username);
    if (!target) return fail(404, "No artist by that name");
    if (target.banned) return fail(409, "Their brushes are already with the keepers");
    if (target.keeper) return fail(400, "Keepers cannot ban keepers");
    target.banned = {
      at: new Date(now()).toISOString(),
      by: keeper.username,
      reason: String(reason ?? "").trim().slice(0, NOTE_MAX),
    };
    for (const [token, uid] of Object.entries(store.data.tokens)) {
      if (uid === target.id) delete store.data.tokens[token];
    }
    store.save();
    return { ok: true, userId: target.id, username: target.username };
  }

  function unban(username) {
    const target = userByName(username);
    if (!target) return fail(404, "No artist by that name");
    if (!target.banned) return fail(409, "Their brushes are on the shelf already");
    target.banned = null;
    store.save();
    return { ok: true, userId: target.id };
  }

  // Null a hidden side's pic and mark it taped; callers pass match-shaped
  // entries ({ id, pics }). Untouched entries come back as-is.
  function scrubPics(entry) {
    if (!entry?.pics) return entry;
    const taped = {};
    const pics = { ...entry.pics };
    for (const side of ["A", "B"]) {
      if (pics[side] && isHidden(picKey(entry.id, side))) {
        pics[side] = null;
        taped[side] = true;
      }
    }
    return Object.keys(taped).length ? { ...entry, pics, taped } : entry;
  }

  function describe(report) {
    const target = store.data.users[report.targetId];
    const reporter = store.data.users[report.reporterId];
    const m = report.matchId ? store.data.matches.find((x) => x.id === report.matchId) : null;
    const critic = report.context === "comment" && m
      ? (m.critics ?? []).find((c) => c.userId === report.targetId) : null;
    return {
      ...report,
      target: target?.username ?? "?",
      targetBanned: Boolean(target?.banned),
      reporter: reporter?.username ?? "?",
      prompt: m?.prompt ?? null,
      pic: report.side && m?.pics?.[report.side]
        ? { key: picKey(report.matchId, report.side), url: m.pics[report.side] }
        : null,
      comments: critic ? { A: critic.commentA ?? null, B: critic.commentB ?? null } : null,
    };
  }

  function listReports(limitResolved = 20) {
    const open = store.data.reports.filter((r) => r.status === "open");
    const resolved = store.data.reports.filter((r) => r.status !== "open").slice(0, limitResolved);
    return [...open, ...resolved].map(describe);
  }

  function bannedList() {
    return Object.values(store.data.users)
      .filter((u) => u.banned)
      .map((u) => ({ username: u.username, ...u.banned }));
  }

  return {
    submitReport, resolveReport, ban, unban,
    isHidden, picKey, scrubPics, listReports, bannedList,
  };
}
```

- [x] **Step 4: Run tests to verify they pass**

Run: `node --test server/moderation.test.js`
Expected: PASS — 12 tests, 0 fail.

- [x] **Step 5: Full suite stays green, commit**

Run: `npm test`
Expected: 220 tests, 0 fail. Then:

```bash
git add server/moderation.js server/moderation.test.js
git commit -m "feat: pure moderation module — red flags, auto-tape, keeper resolution, bans

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Server wiring — routes, tape gate, banned sessions, profiles

**Files:**
- Modify: `server.js`
- Modify: `server/profiles.js`
- Modify: `server/profiles.test.js` (append 2 tests)

**Interfaces:**
- Consumes: everything Tasks 1–3 produce; `sockets` map and `picsDir` already in `server.js`.
- Produces REST: `POST /api/report`; `GET /api/keeper/reports`, `POST /api/keeper/reports/:id`, `POST /api/keeper/ban`, `POST /api/keeper/unban`, `GET /api/keeper/banned`, `GET /api/keeper/pic/:key`; 410 tape gate on `/pics`; 403s for banned login/me/identify; self-only `keeper` flag on register/login/me/identified. `profileFor(store, username, scrub?)` third parameter; banned users invisible to `searchUsers`, stub `{ user: { username, banned: true }, games: [] }` from `profileFor`.

- [x] **Step 1: Write the failing profile tests**

Append to `server/profiles.test.js`:

```js
test("banned artists vanish from search and show a taped stub profile", () => {
  const store = seedStore();
  store.data.users.u2.banned = { at: "2026-07-24T00:00:00.000Z", by: "keeper", reason: "trolling" };
  // "bob" also matches TurboBot; only the banned bobby drops out
  assert.deepEqual(searchUsers(store, "bob").map((u) => u.username), ["bob", "TurboBot"]);
  assert.deepEqual(profileFor(store, "bobby"), { user: { username: "bobby", banned: true }, games: [] });
});

test("profileFor scrubs pics through the provided scrub", () => {
  const store = seedStore();
  const scrub = (game) => (game.id === "m3" ? { ...game, pics: { ...game.pics, A: null }, taped: { A: true } } : game);
  const g = profileFor(store, "alice", scrub).games.find((x) => x.id === "m3");
  assert.equal(g.pics.A, null);
  assert.equal(g.taped.A, true);
});
```

Run: `node --test server/profiles.test.js`
Expected: the 2 new tests FAIL (bobby's full profile returns; no scrub parameter).

- [x] **Step 2: profiles.js — banned filter, stub, scrub parameter**

In `searchUsers`, the filter line becomes:

```js
    .filter((u) => !u.banned && u.username.toLowerCase().includes(q))
```

`profileFor` gains the scrub parameter and the stub; the two `games.push(...)` calls wrap their object in `scrub(...)`:

```js
export function profileFor(store, username, scrub = (game) => game) {
  const lower = String(username ?? "").toLowerCase();
  const u = Object.values(store.data.users).find((x) => x.username.toLowerCase() === lower);
  if (!u) return null;
  if (u.banned) return { user: { username: u.username, banned: true }, games: [] };
```

…and `games.push({ ...base, role: "painter", ... })` → `games.push(scrub({ ...base, role: "painter", ... }))`, same for the critic push.

Run: `node --test server/profiles.test.js` → PASS, 10 tests.

- [x] **Step 3: server.js — moderation wiring**

3a. Imports:

```js
import { createModeration, applyKeepers, parseKeepers } from "./server/moderation.js";
```

3b. After the `pics.prune(...)` call:

```js
const keeperNames = parseKeepers(process.env.KEEPERS);
applyKeepers(store, keeperNames);
```

3c. After `const game = createGame(...)`:

```js
const moderation = createModeration({ store, matchParticipants: (id) => game.matchParticipants(id) });
const bannedMessage = (u) => `Your brushes are with the keepers${u.banned?.reason ? ` — ${u.banned.reason}` : ""}`;
const selfUser = (u) => ({ ...game.publicUser(u.id), keeper: Boolean(u.keeper) });
```

3d. Register: the new-user object gains (after the `trophies: [],` line):

```js
    keeper: keeperNames.includes(username.toLowerCase()),
    banned: null,
```

and the response line becomes:

```js
  res.status(201).json({ token, user: selfUser(store.data.users[id]) });
```

3e. Login: after the password check, add the ban gate and switch the response to `selfUser`:

```js
  if (u.banned) return res.status(403).json({ error: bannedMessage(u) });
  const token = issueToken(u.id);
  res.json({ token, user: selfUser(u) });
```

3f. `/api/me` becomes:

```js
app.get("/api/me", (req, res) => {
  const u = userFromReq(req);
  if (!u) return res.status(401).json({ error: "Not logged in" });
  if (u.banned) return res.status(403).json({ error: bannedMessage(u) });
  res.json({ user: selfUser(u) });
});
```

3g. Leaderboards: `const all = Object.values(store.data.users).filter((u) => !u.banned);`

3h. Recent: scrub pics —

```js
app.get("/api/recent", (_req, res) => {
  res.json({
    matches: store.data.matches
      .filter((match) => match.mode !== "friend")
      .slice(0, 10)
      .map((match) => moderation.scrubPics(match)),
  });
});
```

3i. Profile route: `profileFor(store, req.params.username, moderation.scrubPics)`.

3j. Report + keeper routes (insert after the `/api/users/:username` route):

```js
app.post("/api/report", (req, res) => {
  const u = userFromReq(req);
  if (!u) return res.status(401).json({ error: "Not logged in" });
  if (u.banned) return res.status(403).json({ error: bannedMessage(u) });
  const r = moderation.submitReport(u, req.body ?? {});
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.status(201).json({ report: { id: r.report.id, status: r.report.status } });
});

function keeperFromReq(req, res) {
  const u = userFromReq(req);
  if (!u) { res.status(401).json({ error: "Not logged in" }); return null; }
  if (!u.keeper) { res.status(403).json({ error: "Keepers only" }); return null; }
  return u;
}

app.get("/api/keeper/reports", (req, res) => {
  if (!keeperFromReq(req, res)) return;
  res.json({ reports: moderation.listReports() });
});

app.post("/api/keeper/reports/:id", (req, res) => {
  const keeper = keeperFromReq(req, res);
  if (!keeper) return;
  const r = moderation.resolveReport(keeper, req.params.id, req.body?.action);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.json({ report: { id: r.report.id, status: r.report.status } });
});

app.post("/api/keeper/ban", (req, res) => {
  const keeper = keeperFromReq(req, res);
  if (!keeper) return;
  const { username, reason } = req.body ?? {};
  const r = moderation.ban(keeper, username, reason);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  const ws = sockets.get(r.userId);
  if (ws) {
    ws.send(JSON.stringify({ type: "banned", message: "Your brushes are with the keepers" }));
    ws.close();
  }
  res.json({ banned: r.username });
});

app.post("/api/keeper/unban", (req, res) => {
  if (!keeperFromReq(req, res)) return;
  const r = moderation.unban(req.body?.username);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.json({ unbanned: true });
});

app.get("/api/keeper/banned", (req, res) => {
  if (!keeperFromReq(req, res)) return;
  res.json({ banned: moderation.bannedList() });
});

app.get("/api/keeper/pic/:key", (req, res) => {
  if (!keeperFromReq(req, res)) return;
  if (!/^[\w-]+-[AB]$/.test(req.params.key)) return res.status(400).json({ error: "Bad pic key" });
  const file = join(picsDir, `${req.params.key}.png`);
  if (!existsSync(file)) return res.status(404).json({ error: "That canvas is gone" });
  res.sendFile(file);
});
```

3k. Tape gate — insert **directly above** the existing `app.use("/pics", express.static(...))` line:

```js
app.use("/pics", (req, res, next) => {
  const key = req.path.replace(/^\//, "").replace(/\.png$/i, "");
  if (moderation.isHidden(key)) return res.status(410).json({ error: "Taped over — under keeper review" });
  next();
});
```

3l. WS identify — replace the token-check block so banned tokens die and the payload uses `selfUser`:

```js
    if (msg.type === "identify") {
      const uid = store.data.tokens[msg.token];
      const u = uid && store.data.users[uid];
      if (!u) {
        ws.send(JSON.stringify({ type: "error", message: "Bad token" }));
        return ws.close();
      }
      if (u.banned) {
        ws.send(JSON.stringify({ type: "error", message: bannedMessage(u) }));
        return ws.close();
      }
      userId = uid;
      const old = sockets.get(userId);
      if (old && old !== ws) old.close();
      sockets.set(userId, ws);
      ws.send(JSON.stringify({ type: "identified", user: selfUser(u) }));
      game.identifySnapshot(userId);
      tourney.identifySnapshot(userId);
      return;
    }
```

- [x] **Step 4: Full suite stays green, commit**

Run: `npm test`
Expected: 222 tests, 0 fail. Then:

```bash
git add server.js server/profiles.js server/profiles.test.js
git commit -m "feat: moderation REST + tape gate + banned sessions + keeper-only desk API

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: Client — flags everywhere, taped canvases, banned handling

**Files:**
- Create: `src/components/ReportModal.jsx`
- Modify: `src/App.jsx`
- Modify: `src/components/RatingPanel.jsx`
- Modify: `src/components/ResultsScreen.jsx`
- Modify: `src/components/ProfileScreen.jsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `POST /api/report` (Task 4), scrubbed `pics`/`taped` in profile games and recent feed.
- Produces: `onFlag(flagDescriptor)` prop threaded to `RatingPanel`, `ResultsScreen`, `ProfileScreen`; a flag descriptor is `{ context, matchId?, side?, target?, label }`. Task 6 reuses `.btn-flag` styles and App's toast plumbing.

- [x] **Step 1: ReportModal.jsx**

```jsx
import { useState } from "react";
import { Flag, X } from "lucide-react";
import { api } from "../lib/api.js";
import { Tape } from "./paint.jsx";

export default function ReportModal({ flag, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("report", {
        method: "POST",
        body: {
          context: flag.context,
          ...(flag.matchId ? { matchId: flag.matchId } : {}),
          ...(flag.side ? { side: flag.side } : {}),
          ...(flag.target ? { target: flag.target } : {}),
          note,
        },
      });
      onDone("Flag handed to the keepers");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-veil" role="dialog" aria-modal="true" aria-label="Red-flag something">
      <form className="blob blob-pop report-card" onSubmit={submit}>
        <Tape pos="c" tone="strawberry" />
        <span className="eyebrow">hand the keepers a red flag</span>
        <h2>Flag {flag.label}</h2>
        <p>The studio keepers review every flag. Two independent flags tape a canvas over until they do.</p>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={140}
          rows={3}
          placeholder="what's wrong here? (optional)"
          aria-label="Optional note for the keepers"
        />
        {error && <p className="report-error">{error}</p>}
        <div className="friend-form-actions">
          <button className="btn btn-strawberry" type="submit" disabled={busy}>
            <Flag size={16} /> Hand the flag over
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose}><X size={16} /> Never mind</button>
        </div>
      </form>
    </div>
  );
}
```

- [x] **Step 2: App.jsx — flag state, modal, banned kick**

Add the import `import ReportModal from "./components/ReportModal.jsx";` and state `const [flag, setFlag] = useState(null);` next to `toast`.

In `handleMessage`, add a case (before `case "error"`):

```js
      case "banned":
        showToast(msg.message);
        logout();
        break;
```

Inside the shell (`<div className="site-shell">`), directly after the toast div, render:

```jsx
      {flag && (
        <ReportModal
          flag={flag}
          onClose={() => setFlag(null)}
          onDone={(message) => { setFlag(null); showToast(message); }}
        />
      )}
```

Thread the callback: `RatingPanel` gains `onFlag={setFlag}`, `ResultsScreen` gains `onFlag={setFlag}`, `ProfileScreen` gains `onFlag={setFlag}`.

- [x] **Step 3: RatingPanel.jsx — flag the canvas you're staring at**

Import `Flag` from lucide (`import { Flag } from "lucide-react";`), accept `onFlag` in the props (`export default function RatingPanel({ reveal, progress, onRate, onFlag })`), and insert directly after the `<ScoreCards ... />` element:

```jsx
      <div className="flag-row">
        {["A", "B"].map((side) =>
          reveal.side !== side && (
            <button
              key={side} type="button" className="btn btn-ghost btn-flag"
              onClick={() => onFlag({ context: "drawing", matchId: reveal.matchId, side, label: `canvas ${side}` })}
            >
              <Flag size={14} /> flag canvas {side}
            </button>
          ))}
      </div>
```

- [x] **Step 4: ResultsScreen.jsx — flag canvases and jury notes**

Add `Flag` to the lucide import; signature gains `onFlag`:

```js
export default function ResultsScreen({ results, user, onQueueAgain, onFriendAgain, onLobby, onFlag }) {
```

In the gallery loop, after the `.artist-strip` div (inside the same `<section>`), add:

```jsx
            {mySide !== side && (
              <button
                type="button" className="btn btn-ghost btn-flag"
                onClick={() => onFlag({ context: "drawing", matchId, side, label: `canvas ${side}` })}
              >
                <Flag size={14} /> red-flag this canvas
              </button>
            )}
```

Replace the jury-comments list so each note carries an inline flag (skipping your own):

```jsx
            <ul className="jury-comments">
              {critics.flatMap((critic) => ["A", "B"].map((side) => {
                const comment = side === "A" ? critic.commentA : critic.commentB;
                if (!comment) return null;
                return (
                  <li key={`${critic.userId}${side}`}>
                    <strong>{critic.username} on {side}:</strong> “{comment}”
                    {critic.userId !== user.id && (
                      <button
                        type="button" className="btn-flag-inline"
                        aria-label={`Flag ${critic.username}'s comment`}
                        onClick={() => onFlag({ context: "comment", matchId, target: critic.username, label: `${critic.username}'s jury note` })}
                      >
                        <Flag size={12} />
                      </button>
                    )}
                  </li>
                );
              })).filter(Boolean)}
            </ul>
```

- [x] **Step 5: ProfileScreen.jsx — taped minis, gallery flags, artist flag, banned stub**

Add `Flag` to the lucide import. `MiniCanvas` gains a `taped` prop and branch:

```jsx
function MiniCanvas({ src, side, artist, mine, winner, taped }) {
  return (
    <figure className={`mini-frame ${mine ? "mini-frame-mine" : ""}`}>
      {src ? (
        <img src={withBase(src)} alt={`Canvas ${side} by ${artist}`} loading="lazy" />
      ) : taped ? (
        <span className="mini-blank mini-taped" aria-label={`Canvas ${side} is under keeper review`}>taped over 🩹</span>
      ) : (
        <span className="mini-blank" aria-label={`Canvas ${side} was not kept`}>gone dry</span>
      )}
      {winner && <span className="mini-win" aria-label="winning canvas">★</span>}
    </figure>
  );
}
```

`GameCard` gains `viewer` and `onFlag` props (`function GameCard({ game, viewer, onFlag, onOpen })`), passes `taped={game.taped?.A}` / `taped={game.taped?.B}` to its two `MiniCanvas` elements, and gets a flag strip inserted directly after the `.game-pics` div:

```jsx
      <div className="game-flags">
        {["A", "B"].map((side) => {
          const artist = side === "A" ? game.a.username : game.b.username;
          if (artist === viewer?.username) return null;
          if (!game.pics?.[side] && !game.taped?.[side]) return null;
          return (
            <button
              key={side} type="button" className="btn-flag-inline"
              aria-label={`Flag canvas ${side} by ${artist}`}
              onClick={() => onFlag({ context: "drawing", matchId: game.id, side, label: `canvas ${side} by ${artist}` })}
            >
              <Flag size={12} /> {side}
            </button>
          );
        })}
      </div>
```

`ProfileScreen` itself: signature gains `onFlag`; the `GameCard` render becomes
`<GameCard key={...} game={game} viewer={viewer} onFlag={onFlag} onOpen={onOpen} />`.
Directly after the loading/error early-return, add the banned stub:

```jsx
  if (state.user?.banned) {
    return (
      <main className="queue-stage">
        <section className="blob blob-pop queue-card">
          <Tape pos="c" tone="strawberry" />
          <Blobby mood="sad" color={PAINTS.strawberry} size={96} />
          <h1>Brushes with the keepers</h1>
          <p>This artist’s wall is taped over.</p>
          <div>
            <button className="btn btn-ghost" onClick={onBack}><ArrowLeft size={17} /> Back to the studio</button>
          </div>
        </section>
      </main>
    );
  }
```

In the artist header, after the `marker-tag` "splashing paint since" line, add:

```jsx
          {!self && (
            <button
              type="button" className="btn btn-ghost btn-flag artist-flag"
              onClick={() => onFlag({ context: "profile", target: user.username, label: `${user.username}’s studio conduct` })}
            >
              <Flag size={14} /> red-flag this artist
            </button>
          )}
```

- [x] **Step 6: styles.css — flags, modal, tape**

Append after the `.any-door` rules:

```css
.btn-flag { font-size: .72rem; padding: .35rem .7rem; min-height: 0; }
.btn-flag-inline { border: none; background: none; cursor: pointer; color: var(--muted); padding: .1rem .3rem; font: inherit; font-size: .72rem; }
.btn-flag-inline:hover { color: var(--ink); }
.flag-row { display: flex; justify-content: center; gap: .8rem; margin-top: .4rem; }
.modal-veil { position: fixed; inset: 0; background: rgba(30, 18, 28, .45); display: grid; place-items: center; z-index: 60; padding: 1rem; }
.report-card { display: grid; gap: .7rem; max-width: 420px; width: 100%; padding: 1.6rem 1.5rem; }
.report-card textarea { border: 2.5px dashed var(--ink); border-radius: 14px; padding: .6rem .75rem; font: inherit; background: #fff8e2; resize: vertical; }
.report-error { color: var(--pen-bad); font-size: .8rem; font-weight: 700; }
.mini-taped { background: repeating-linear-gradient(-45deg, #f6e6b8 0 10px, #efd9a0 10px 20px); }
.game-flags { display: flex; gap: .4rem; justify-content: flex-end; }
.artist-flag { justify-self: start; }
```

- [x] **Step 7: Verify build + suite, commit**

Run: `npm test && npm run build`
Expected: 222 tests, 0 fail; vite build succeeds. Then:

```bash
git add src/components/ReportModal.jsx src/App.jsx src/components/RatingPanel.jsx src/components/ResultsScreen.jsx src/components/ProfileScreen.jsx src/styles.css
git commit -m "feat: red-flag buttons, report modal, taped canvases, banned-session handling

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: Keeper's desk screen

**Files:**
- Create: `src/components/KeeperDesk.jsx`
- Modify: `src/App.jsx`
- Modify: `src/components/Lobby.jsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: keeper REST from Task 4 (`keeper/reports`, `keeper/banned`, `keeper/ban`, `keeper/unban`, `keeper/pic/:key`), `user.keeper` self flag, `.btn-flag` styles from Task 5.
- Produces: screen `"keeper"` in App; `Lobby` prop `onKeeperDesk`.

- [x] **Step 1: KeeperDesk.jsx**

```jsx
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Ban, Check, Flag, RotateCcw, X } from "lucide-react";
import { api, getToken } from "../lib/api.js";
import { withBase } from "../lib/base.js";
import { Blobby, PAINTS, Tape } from "./paint.jsx";

function since(iso) {
  const ms = Date.now() - Date.parse(iso);
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60_000))}m ago`;
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/* Keepers see through tape: the authed pic route needs a Bearer header, which
   an <img src> cannot send — so fetch the blob and hang an object URL. */
function KeeperPic({ picKey }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url = null;
    let alive = true;
    fetch(withBase(`api/keeper/pic/${picKey}`), { headers: { authorization: `Bearer ${getToken()}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob && alive) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [picKey]);
  return src
    ? <img className="keeper-pic" src={src} alt="flagged canvas" />
    : <span className="keeper-pic keeper-pic-blank">fetching…</span>;
}

const CONTEXT_WORDS = { drawing: "a canvas", comment: "a jury note", profile: "studio conduct" };

export default function KeeperDesk({ onBack, onOpenProfile, onToast }) {
  const [reports, setReports] = useState(null);
  const [banned, setBanned] = useState([]);

  const load = useCallback(() => {
    api("keeper/reports").then((r) => setReports(r.reports)).catch((err) => { setReports([]); onToast(err.message); });
    api("keeper/banned").then((r) => setBanned(r.banned)).catch(() => {});
  }, [onToast]);
  useEffect(() => { load(); }, [load]);

  async function act(fn) {
    try { await fn(); } catch (err) { onToast(err.message); }
    load();
  }
  const resolve = (id, action) => act(() => api(`keeper/reports/${id}`, { method: "POST", body: { action } }));
  const doBan = (username) => {
    const reason = window.prompt(`Confiscate ${username}'s brushes — reason?`);
    if (reason === null) return;
    act(() => api("keeper/ban", { method: "POST", body: { username, reason } }));
  };
  const doUnban = (username) => act(() => api("keeper/unban", { method: "POST", body: { username } }));

  const open = (reports ?? []).filter((r) => r.status === "open");
  const resolved = (reports ?? []).filter((r) => r.status !== "open");

  return (
    <main className="studio-page keeper-page">
      <div className="profile-top">
        <button className="btn btn-ghost" onClick={onBack}><ArrowLeft size={17} /> Studio lobby</button>
        <span className="eyebrow">the keeper’s desk</span>
      </div>

      <section className="blob blob-b keeper-card">
        <Tape pos="c" tone="strawberry" />
        <div className="board-head">
          <div>
            <span className="eyebrow">red flags awaiting review</span>
            <h2>Open flags</h2>
          </div>
          <span className="board-icon" aria-hidden><Flag size={17} /></span>
        </div>
        {reports === null ? (
          <p className="board-empty"><Blobby mood="stir" color={PAINTS.sky} size={52} drips={false} /> Fetching the stack…</p>
        ) : open.length === 0 ? (
          <p className="board-empty"><Blobby mood="happy" color={PAINTS.lime} size={52} drips={false} /> The desk is clear. Lovely.</p>
        ) : (
          <ul className="keeper-list">
            {open.map((r) => (
              <li key={r.id} className="blob blob-a keeper-row">
                <div className="keeper-meta">
                  <span className="swatch">{CONTEXT_WORDS[r.context] ?? r.context}</span>
                  <button type="button" className="name-link" onClick={() => onOpenProfile(r.target)}>{r.target}</button>
                  {r.targetBanned && <span className="marker-tag">already banned</span>}
                  <small>flagged by {r.reporter} · {since(r.createdAt)}</small>
                </div>
                {r.prompt && <p className="keeper-prompt">“{r.prompt}”</p>}
                {r.pic && <KeeperPic picKey={r.pic.key} />}
                {r.context === "comment" && (
                  <p className="keeper-quote">
                    {r.comments?.A && <>on A: “{r.comments.A}” </>}
                    {r.comments?.B && <>on B: “{r.comments.B}”</>}
                    {!r.comments?.A && !r.comments?.B && <em>comment not on file (old match)</em>}
                  </p>
                )}
                {r.note && <p className="keeper-note">reporter’s note: “{r.note}”</p>}
                <div className="friend-form-actions">
                  <button className="btn btn-sky" onClick={() => resolve(r.id, "dismiss")}><X size={15} /> Pull the tape off</button>
                  <button className="btn btn-strawberry" onClick={() => resolve(r.id, "uphold")}><Check size={15} /> Uphold</button>
                  {!r.targetBanned && (
                    <button className="btn btn-ink" onClick={() => doBan(r.target)}><Ban size={15} /> Ban {r.target}</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {resolved.length > 0 && (
          <details className="keeper-resolved">
            <summary>{resolved.length} recently resolved</summary>
            <ul>
              {resolved.map((r) => (
                <li key={r.id}>
                  <span className="swatch">{r.status}</span> {CONTEXT_WORDS[r.context]} · {r.target} · by {r.resolvedBy}{r.resolvedAt ? ` · ${since(r.resolvedAt)}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="blob blob-b keeper-card">
        <div className="board-head">
          <div>
            <span className="eyebrow">brushes in the cupboard</span>
            <h2>Banned artists</h2>
          </div>
          <span className="board-icon" aria-hidden><Ban size={17} /></span>
        </div>
        {banned.length === 0 ? (
          <p className="board-empty">Nobody. The studio behaves.</p>
        ) : (
          <ul className="keeper-list">
            {banned.map((b) => (
              <li key={b.username} className="keeper-banned-row">
                <strong>{b.username}</strong>
                <small>{b.reason || "no reason on file"} · by {b.by} · {since(b.at)}</small>
                <button className="btn btn-ghost" onClick={() => doUnban(b.username)}><RotateCcw size={14} /> Hand the brushes back</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
```

- [x] **Step 2: App.jsx — keeper screen**

Import: `import KeeperDesk from "./components/KeeperDesk.jsx";`
Lobby render gains `onKeeperDesk={() => setScreen("keeper")}`.
Next to the profile screen render, add:

```jsx
      {screen === "keeper" && (
        <KeeperDesk onBack={backToLobby} onOpenProfile={openProfile} onToast={showToast} />
      )}
```

- [x] **Step 3: Lobby.jsx — the desk chip**

Add `Flag` to the lucide import list. Signature gains `onKeeperDesk` (after `onOpenProfile`). In the `.user-cluster` div, before the logout button:

```jsx
          {user.keeper && (
            <button className="btn btn-ink" onClick={onKeeperDesk} aria-label="Open the keeper's desk">
              <Flag size={16} /> Keeper’s desk
            </button>
          )}
```

- [x] **Step 4: styles.css — the desk**

Append:

```css
.keeper-page { max-width: 880px; }
.keeper-card { display: grid; gap: .8rem; }
.keeper-list { display: grid; gap: .8rem; list-style: none; padding: 0; margin: 0; }
.keeper-row { display: grid; gap: .5rem; padding: 1rem 1.1rem; }
.keeper-meta { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
.keeper-meta small, .keeper-banned-row small { color: var(--muted); }
.keeper-prompt { font-weight: 700; }
.keeper-pic { width: 180px; border-radius: 12px; border: 2.5px solid var(--ink); }
.keeper-pic-blank { display: grid; place-items: center; width: 180px; height: 120px; color: var(--muted); border: 2.5px dashed var(--muted); border-radius: 12px; font-size: .75rem; }
.keeper-quote, .keeper-note { font-size: .85rem; }
.keeper-resolved summary { cursor: pointer; color: var(--muted); font-weight: 700; font-size: .8rem; }
.keeper-resolved ul { list-style: none; padding: .5rem 0 0; display: grid; gap: .3rem; font-size: .8rem; }
.keeper-banned-row { display: flex; align-items: center; gap: .7rem; flex-wrap: wrap; }
```

- [x] **Step 5: Verify build + suite, commit**

Run: `npm test && npm run build`
Expected: 222 tests, 0 fail; vite build succeeds. Then:

```bash
git add src/components/KeeperDesk.jsx src/App.jsx src/components/Lobby.jsx src/styles.css
git commit -m "feat: the keeper's desk — open flags with evidence, resolve, ban/unban

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: README, live moderation check, final commits

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: everything. Nothing new produced.

- [x] **Step 1: README — a "Red flags & keepers" section**

Insert after the "Profiles, search & kept paintings" section:

```
## Red flags & studio keepers

Anything you can see, you can 🚩 **red-flag**: a canvas (while judging, on
the results wall, or in a portfolio), a jury note, or an artist's conduct.
Two independent flags **tape a canvas over** automatically until a keeper
reviews it; everything else waits for human eyes.

**Keepers** are appointed with an env var — `KEEPERS=alice,bob node
server.js` (case-insensitive; also applies to those names when they
register later; removal is a data-file edit). Keepers get a desk in the
lobby: review open flags with the evidence inline, pull the tape off or
uphold it, and **ban** (or unban) an artist — bans revoke every session,
refuse login with the reason, and hide the account from leaderboards and
search. MMR, match history, and opponents' records are never touched;
automation only ever tapes, only humans ban.
```

- [x] **Step 2: Full suite + build + live smoke**

```bash
npm test
npm run build
node server.js &
sleep 1
node e2e-smoke.js
kill %1
```

Expected: 222 tests 0 fail; build clean; e2e-smoke passes untouched (moderation is additive).

- [x] **Step 3: Live moderation round-trip**

```bash
KEEPERS=keeper_k node server.js &
sleep 1
node --input-type=module -e '
const B = "http://localhost:8788/api";
const post = async (path, body, token) => {
  const res = await fetch(`${B}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const get = async (path, token) => {
  const res = await fetch(`${B}/${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const ok = (cond, msg) => { if (!cond) { console.error("LIVE FAIL:", msg); process.exit(1); } console.log("ok:", msg); };

const suffix = Math.random().toString(36).slice(2, 6);
const reg = async (username) => (await post("register", { username, password: "test1" })).data.token;
const keeper = await reg("keeper_k");
ok(keeper, "keeper registered (env-listed name)");
const troll = await reg(`troll_${suffix}`);
const r1 = await reg(`flag1_${suffix}`);

const me = await get("me", keeper);
ok(me.data.user.keeper === true, "keeper flag stamped at registration");
ok((await get("me", r1)).data.user.keeper === undefined || (await get("me", r1)).data.user.keeper === false, "civilians are not keepers");

ok((await post("report", { context: "profile", target: `troll_${suffix}`, note: "rude name" }, r1)).status === 201, "profile flag accepted");
ok((await post("report", { context: "profile", target: `troll_${suffix}` }, r1)).status === 409, "duplicate flag bounced");

const list = await get("keeper/reports", keeper);
ok(list.data.reports.some((r) => r.target === `troll_${suffix}` && r.status === "open"), "keeper sees the open flag");
ok((await get("keeper/reports", troll)).status === 403, "non-keepers are locked out of the desk");

ok((await post("keeper/ban", { username: `troll_${suffix}`, reason: "conduct" }, keeper)).status === 200, "ban lands");
// revocation deletes the token, so a dead session reads as 401 (no token),
// not 403 — the 403 gate only fires for a token that somehow survives
ok((await get("me", troll)).status === 401, "banned token is revoked (dead session)");
const login = await post("login", { username: `troll_${suffix}`, password: "test1" });
ok(login.status === 403 && /keepers/.test(login.data.error), "banned login refused with keeper copy");
ok((await post("keeper/unban", { username: `troll_${suffix}` }, keeper)).status === 200, "unban restores");
ok((await post("login", { username: `troll_${suffix}`, password: "test1" })).status === 200, "unbanned login works");
console.log("LIVE MODERATION PASS");
'
kill %1
```

Expected: every `ok:` line prints, ending `LIVE MODERATION PASS`. (Tape + scrub behaviour is pinned by unit tests; the round trip covers registration-stamped keepers, flag → desk → ban → dead tokens → refused login → unban.)

Re-runs: `keeper_k` already exists after the first pass — either delete `data/pvpaint.json` first or expect the keeper registration to 409 (in which case log in instead: the flag was stamped on the first run).

- [x] **Step 4: Commit (inner), then outer plan + pointer**

```bash
git add README.md
git commit -m "docs: red flags & studio keepers README section

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

Tick every completed checkbox in this plan file, then from `/workspaces/Contracts`:

```bash
git add docs/superpowers/plans/2026-07-24-pvpaint2-report-ban.md pvpaint2
git commit -m "docs(pvpaint2): report-ban plan executed — all steps checked; bump studio pointer

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
