# PvPaint 2 Daily Doodle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One prompt a day; ten scrandle face-off ballots gate your own submission; live rank all day; at UTC midnight the top doodle is crowned into a top-ten hall of fame with a portfolio trophy.

**Architecture:** A pure `server/daily.js` module (no Express/WS imports) owns the day record, deals, elo, gate, rank, and hall inside the existing JSON store; `server.js` adds five REST routes; the client adds one `DailyScreen` plus a lobby door. Rollover is lazy on API touch. Moderation reuses tape keys `<doodleId>-A` via an injected lookup.

**Tech Stack:** Node 22+ ESM, express, node:test, React 18 + Vite + Tailwind 4, framer-motion, lucide-react. All inside the pvpaint2 **inner** git repo.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-06-pvpaint2-daily-doodle-design.md` (outer repo).
- No WebSocket protocol changes; daily is REST + polling.
- No scheduled jobs; `rollIfNeeded()` on every daily entry point.
- Elo starts 1000, K=32; rank = elo desc, wins desc, submittedAt asc; eligible = untaped and painter unbanned.
- Gate: `ballots >= voteGate` OR fewer than two eligible doodles by others. Default `DAILY_VOTE_GATE=10` (0 disables); `DAILY_HALL_CAP=0` keeps every day.
- Image rules match duels: ≤ 2,500,000 chars, PNG signature enforced by the pic store; pics live at `/pics/<doodleId>-A.png`.
- Copy in house voice ("the wall", "taped over", "That deal dissolved — take a fresh one").
- Commits in the inner repo per task, house style (`feat(daily): …`, lowercase, poetic-but-precise).
- Every task: run `npm test` (fast) before commit; full `npm run check` in Task 8.

---

### Task 1: Store fields for the daily wall

**Files:**
- Modify: `server/store.js` (EMPTY, ARRAY_FIELDS, normalizeData)
- Test: `server/store.test.js`

**Interfaces:**
- Produces: `store.data.daily` — `null` or `{day, prompt, doodles: [], ballots: {}}`; `store.data.dailyHall` — array, newest first. Old stores load with `daily: null, dailyHall: []`.

- [ ] **Step 1: Failing tests** — in `store.test.js` add:

```js
test("old stores gain a null daily wall and an empty hall", () => {
  const file = join(dir, "old-daily.json");
  writeFileSync(file, JSON.stringify({ users: {}, matches: [] }));
  const store = createStore(file);
  assert.equal(store.data.daily, null);
  assert.deepEqual(store.data.dailyHall, []);
});

test("a saved daily wall and hall round-trip", () => {
  const file = join(dir, "keep-daily.json");
  const store = createStore(file);
  store.data.daily = { day: "2026-08-06", prompt: "a cat", doodles: [], ballots: {} };
  store.data.dailyHall = [{ day: "2026-08-05", prompt: "x", winner: null, top: [] }];
  store.flush();
  const again = createStore(file);
  assert.equal(again.data.daily.day, "2026-08-06");
  assert.equal(again.data.dailyHall.length, 1);
});

test("a corrupt daily field is discarded, a corrupt hall throws", () => {
  const file = join(dir, "bad-daily.json");
  writeFileSync(file, JSON.stringify({ daily: 7, dailyHall: {} }));
  assert.throws(() => createStore(file), /dailyHall/);
  writeFileSync(file, JSON.stringify({ daily: 7 }));
  assert.equal(createStore(file).data.daily, null);
});
```

- [ ] **Step 2: Run** `node --test server/store.test.js` — expect the three to FAIL.
- [ ] **Step 3: Implement** — `EMPTY` gains `daily: null, dailyHall: []`; `ARRAY_FIELDS` gains `"dailyHall"`; in `normalizeData`, after field loops: `if (data.daily !== null && !isRecord(data.daily)) data.daily = null;`
- [ ] **Step 4: Run** `node --test server/store.test.js` — PASS, no other test broken.
- [ ] **Step 5: Commit** `git add server/store.js server/store.test.js && git commit -m "feat(daily): the store learns a daily wall and a hall"`

### Task 2: Config knobs

**Files:**
- Modify: `server/config.js`
- Test: `server/config.test.js`

**Interfaces:**
- Produces: `config.dailyVoteGate` (int, default 10, 0–100), `config.dailyHallCap` (int, default 0, 0–10_000).

- [ ] **Step 1: Failing tests** — in `config.test.js` add:

```js
test("daily knobs default to a ten-ballot gate and a hall that keeps every day", () => {
  const c = readConfig({ env: {}, rootDir: "/r" });
  assert.equal(c.dailyVoteGate, 10);
  assert.equal(c.dailyHallCap, 0);
});

test("daily knobs read from the environment and reject nonsense", () => {
  const c = readConfig({ env: { DAILY_VOTE_GATE: "2", DAILY_HALL_CAP: "60" }, rootDir: "/r" });
  assert.equal(c.dailyVoteGate, 2);
  assert.equal(c.dailyHallCap, 60);
  assert.throws(() => readConfig({ env: { DAILY_VOTE_GATE: "101" }, rootDir: "/r" }));
});
```

- [ ] **Step 2: Run** `node --test server/config.test.js` — FAIL.
- [ ] **Step 3: Implement** — in `readConfig` return: `dailyVoteGate: integer(env, "DAILY_VOTE_GATE", 10, { min: 0, max: 100 }), dailyHallCap: integer(env, "DAILY_HALL_CAP", 0, { min: 0, max: 10_000 }),`
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(daily): gate and hall knobs on the config shelf" server/config.js server/config.test.js`

### Task 3: daily.js — the day, the gate, the wall

**Files:**
- Create: `server/daily.js`
- Test: `server/daily.test.js`

**Interfaces:**
- Consumes: `store` (Task 1 fields), `savePics(id, {A}) → {A: "/pics/<id>-A.png"|null}`, `removePic(id)`, `isHidden(key) → bool`, `now() → ms`, `voteGate`, `hallCap`.
- Produces: `createDaily({store, savePics, removePic, isHidden, now, voteGate, hallCap, prompts})` returning:
  - `state(user) → {day, prompt, endsAt, count, topTen, dealable, you}` — `you = {ballots, needed, gateOpen, doodle: null|{id, pic, rank, of, wins, losses, taped}}`
  - `submit(user, imageDataUrl, day) → {ok, doodle}|{ok:false, status, error}`
  - `dayKey(t)`, `promptFor(day)`, `rollIfNeeded()` (exported on the instance for tests)
  - `lookup(id) → {userId, pic, prompt}|null`
  - test seam: `_doodles()` returns live day doodles array.
- Elo/deal/vote/hall arrive in Tasks 4–5 on the same instance.

Store-stub pattern for the test file (top of `daily.test.js`):

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createDaily } from "./daily.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAA"; // pic store is stubbed, content unchecked
function makeStore() {
  const data = { users: {}, daily: null, dailyHall: [] };
  return { data, save() {}, flush() {} };
}
function makeUser(store, id, over = {}) {
  store.data.users[id] = { id, username: id, banned: null, trophies: [], ...over };
  return store.data.users[id];
}
function makeDaily(store, over = {}) {
  const removed = [];
  const hidden = new Set(over.hiddenKeys ?? []);
  const daily = createDaily({
    store,
    savePics: (id, images) => ({ A: images.A ? `/pics/${id}-A.png` : null }),
    removePic: (id) => removed.push(id),
    isHidden: (k) => hidden.has(k),
    now: over.now ?? (() => Date.UTC(2026, 7, 6, 12)), // 2026-08-06 noon UTC
    voteGate: over.voteGate ?? 2,
    hallCap: over.hallCap ?? 0,
    prompts: over.prompts ?? ["a cat", "a dog", "a moon"],
  });
  return { daily, removed, hidden };
}
```

- [ ] **Step 1: Failing tests** — behaviors to pin, each its own `test()` with real asserts:
  - `dayKey`/`endsAt`: `state(u).day === "2026-08-06"`, `endsAt === Date.UTC(2026,7,7)`.
  - prompt is stable for a day and stored: same prompt from two `state()` calls; mutate `store.data.daily.prompt = "painted over"` → `state()` echoes the stored one.
  - first touch opens the day: `store.data.daily` null before, `{day, prompt, doodles: [], ballots: {}}` after.
  - empty wall waives the gate: with no doodles, `you.gateOpen === true`, `needed === 2`, `dealable === false`.
  - submit hangs one doodle: `submit(alice, PNG, "2026-08-06")` → `ok`, doodle `{pic: "/pics/<id>-A.png", wins: 0, losses: 0}`, elo 1000 on the stored record, `state(alice).you.doodle.rank === 1`, `of === 1`.
  - one per day: second `submit(alice, …)` → `{ok: false, status: 409}`.
  - wrong day 410s: `submit(bob, PNG, "2026-08-05")` → `{ok: false, status: 410}`.
  - oversized 413s: `submit(bob, "data:image/png;base64," + "a".repeat(2_500_001), day)` → 413.
  - not a PNG 400s: `submit(bob, "data:image/jpeg;base64,xx", day)` → 400 (stub returns `{A: null}` for non-PNG prefix — mirror the real store's refusal).
  - the gate closes once two others hang: alice+bob hang; `state(cara).you.gateOpen === false`, `dealable === true`, `needed === 2`; after `ballots` bumped to 2 (via Task 4 votes; here pre-seed `store.data.daily.ballots.cara = 2`) `gateOpen === true`.
  - gate zero always open: `makeDaily(store, {voteGate: 0})` → gateOpen true with a full wall.
  - a gated painter cannot hang: `submit(cara, PNG, day)` with gate shut → `{ok: false, status: 403}`.
  - rank orders elo desc, wins desc, then first-hung: seed three doodles with elos/wins via direct store mutation; assert `topTen` order and `you.doodle.rank`.
  - taped doodles leave the count and rank: hide `<aliceDoodle>-A` → alice `you.doodle.taped === true`, `rank === null`, `of` drops, topTen omits her.
  - a banned painter's doodle leaves the wall: ban bob → topTen omits, `of` drops.
  - `lookup` answers `{userId, pic, prompt}` for a hung doodle and null for strangers.
  - rollover: `now` advanced a day → first `state()` moves the old day out (hall assertions land in Task 5; here assert `store.data.daily.day` becomes `"2026-08-07"` and doodles reset).
- [ ] **Step 2: Run** `node --test server/daily.test.js` — FAIL (module missing).
- [ ] **Step 3: Implement `server/daily.js`** — shape:

```js
import { randomUUID } from "node:crypto";

export const DOODLE_ELO_START = 1000;
export const DOODLE_ELO_K = 32;
const MAX_IMAGE_CHARS = 2_500_000; // same ceiling as a duel canvas

export function createDaily({ store, savePics, removePic, isHidden, now = Date.now,
  voteGate = 10, hallCap = 0, prompts }) {
  const deals = new Map(); // userId -> {id, aId, bId, day}
  const lastPair = new Map(); // userId -> "aId:bId" sorted key
  const fail = (status, error) => ({ ok: false, status, error });

  const dayKey = (t = now()) => new Date(t).toISOString().slice(0, 10);
  const endOf = (day) => Date.parse(`${day}T00:00:00Z`) + 86_400_000;
  function promptFor(day) { /* fnv-ish hash of day string % prompts.length */ }
  function rollIfNeeded() { /* close stored day into hall (Task 5), open today, clear deals+lastPair+per-day state */ }
  function eligible(d) { /* !isHidden(`${d.id}-A`) && user exists && !user.banned */ }
  function ranked() { /* eligible doodles sorted elo desc, wins desc, submittedAt asc */ }
  function othersEligible(userId) { /* eligible().filter(d => d.userId !== userId) */ }
  function gateFor(userId) { /* {ballots, needed, gateOpen, dealable} */ }
  function summary(d, rank) { /* {rank, id, username, pic, wins, losses} */ }
  function state(user) { /* rollIfNeeded(); topTen = ranked().slice(0,10).map(summary); you {...} */ }
  function submit(user, imageDataUrl, day) { /* gate, one-per-day, day match, size, savePics; push {id: randomUUID(), userId, username, pic, elo: DOODLE_ELO_START, wins: 0, losses: 0, submittedAt: new Date(now()).toISOString()}; store.save() */ }
  function lookup(id) { /* search today's doodles AND hall tops (hall pics stay flaggable) */ }
  return { state, submit, lookup, dayKey, promptFor, rollIfNeeded, _doodles: () => store.data.daily?.doodles ?? [] };
}
```

- [ ] **Step 4: Run** `node --test server/daily.test.js` then `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(daily): one prompt a day, a gate of ballots, a wall that ranks itself" server/daily.js server/daily.test.js`

### Task 4: daily.js — deals and ballots

**Files:**
- Modify: `server/daily.js`
- Test: `server/daily.test.js`

**Interfaces:**
- Produces on the same instance:
  - `deal(user) → {ok, deal: {id, a: {id, pic}, b: {id, pic}}}|{ok:false, status, error}` — one open deal per user; repeat call answers the identical deal id.
  - `vote(user, {dealId, pick}) → {ok, reveal: {a, b}, you}|{ok:false,…}` — `reveal.a/b = {id, username, pic, wins, losses, picked: bool}`; elo moves both sides; `ballots[user.id] += 1`; the deal dies.

- [ ] **Step 1: Failing tests:**
  - no deal on a thin wall: one other doodle → `deal(cara)` → 409.
  - never your own canvas: two doodles, one is cara's → 409 for cara; bob (no doodle) gets a deal.
  - the same open deal comes back: two `deal(bob)` calls → same `deal.id`.
  - a ballot moves elo and records: `vote(bob, {dealId, pick: aId})` → winner elo 1016, loser 984 (K=32, even match), wins/losses bumped, `ballots.bob === 1`, reveal names both painters with `picked` flags.
  - vote on a dead or foreign deal 409s: unknown id; deal issued to bob voted by cara; a second vote on the same deal.
  - a pick outside the pair 400s.
  - tape dissolves an open deal: deal bob, hide one side, `vote` → 409 and a fresh `deal(bob)` excludes the taped doodle.
  - deals die at midnight: deal issued, `now` rolls a day, `vote` → 409 (stale day).
  - exposure fairness: with doodles at votes {a: 0, b: 0, c: 9} the dealt pair is a+b (seed votes by direct mutation; selection must prefer the two least-voted; randomness confined to ties so the assert is exact).
  - no immediate repeat pair on a wide wall: four eligible doodles, vote a pair, next deal differs from `lastPair`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** — selection: eligible others sorted by `(votesOn(d), jitter)` where `votesOn = wins + losses`; take the two least-voted, if the resulting pair key equals `lastPair.get(userId)` and a third candidate exists, swap in the third. Elo:

```js
const expected = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));
function settle(winner, loser) {
  const e = expected(winner.elo, loser.elo);
  winner.elo = Math.round((winner.elo + DOODLE_ELO_K * (1 - e)) * 100) / 100;
  loser.elo = Math.round((loser.elo - DOODLE_ELO_K * (1 - e)) * 100) / 100;
  winner.wins += 1; loser.losses += 1;
}
```

  `vote` re-checks day and both sides' eligibility before settling; on any miss it deletes the deal and answers `fail(409, "That deal dissolved — take a fresh one")`.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(daily): scrandle face-offs — dealt pairs, one ballot, elo settles" server/daily.js server/daily.test.js`

### Task 5: daily.js — midnight, the hall, the trophy

**Files:**
- Modify: `server/daily.js`
- Test: `server/daily.test.js`

**Interfaces:**
- Produces: `hall() → {days: [{day, prompt, winner, top}]}` (winner === top[0]); `keepPicIds() → Set<string>`; rollover appends hall entries, pushes trophy `{daily: true, day, prompt, endedAt}` onto the champion's `trophies`, removes non-top-ten pics, trims the hall to `hallCap` days (0 keeps all) removing evicted pics.

- [ ] **Step 1: Failing tests:**
  - midnight crowns the top doodle: seed a day with three ranked doodles, roll a day → `hall().days[0].winner.username` is the leader, `top.length === 3`, champion's `trophies[0]` is `{daily: true, day: "2026-08-06", prompt, endedAt}`.
  - the hall guards a missing winner: roll an empty day and a day whose only doodle is taped → no hall entry either time.
  - non-top-ten pics are swept: seed twelve doodles, roll → `removed` contains exactly the two below tenth.
  - taped doodles never enter the hall: seed three, tape the leader, roll → winner is the runner-up, taped doodle's pic swept.
  - the hall cap evicts oldest days and their pics: `hallCap: 1`, roll two days with doodles → one entry left, evicted day's pics in `removed`.
  - `keepPicIds` holds today and the hall: today's ids + all hall top ids present.
  - `lookup` still answers for a hall pic after rollover.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** — `closeDay(record)` computes `ranked()` on the closing record, takes `top = first 10 summaries with rank`, sweeps `record.doodles` not in top via `removePic(d.id)`, and when `top.length > 0` unshifts `{day, prompt, winner: top[0], top}` and pushes the trophy onto `store.data.users[top[0].id]?.trophies`. Hall trim: `while (hallCap > 0 && store.data.dailyHall.length > hallCap) evict oldest, removePic each top id`. `store.save()` once per rollover.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(daily): midnight crowns the wall — a top-ten hall and a trophy" server/daily.js server/daily.test.js`

### Task 6: Moderation learns the daily wall

**Files:**
- Modify: `server/moderation.js` (createModeration signature, `participants`, `describe`)
- Test: `server/moderation.test.js`

**Interfaces:**
- Consumes: `daily.lookup(id)` from Task 3.
- Produces: `createModeration({store, now, matchParticipants, dailyLookup = () => null})`. A drawing flag whose `matchId` is a doodle id resolves the painter as side A; side "B" on a daily id fails 400 "A doodle has one side"; `describe` carries the doodle's prompt and pic `{key: "<id>-A", url}`.

- [ ] **Step 1: Failing tests:**

```js
test("a daily doodle takes a side-A flag and auto-tapes at two reporters", () => {
  const { store } = seedBase();
  const mod = createModeration({ store, now: () => 0,
    dailyLookup: (id) => (id === "dd1" ? { userId: "tina", pic: "/pics/dd1-A.png", prompt: "a moon" } : null) });
  assert.equal(mod.submitReport(store.data.users.rita, { matchId: "dd1", side: "A", context: "drawing" }).ok, true);
  assert.equal(mod.submitReport(store.data.users.rob, { matchId: "dd1", side: "B", context: "drawing" }).status, 400);
  assert.equal(mod.isHidden("dd1-A"), false);
  mod.submitReport(store.data.users.rex, { matchId: "dd1", side: "A", context: "drawing" });
  assert.equal(mod.isHidden("dd1-A"), true);
  const card = mod.listReports().find((r) => r.matchId === "dd1");
  assert.equal(card.prompt, "a moon");
  assert.deepEqual(card.pic, { key: "dd1-A", url: "/pics/dd1-A.png" });
});
```

  Plus: a dismissed daily flag untapes (`resolveReport` → `isHidden("dd1-A") === false`).
- [ ] **Step 2: Run** `node --test server/moderation.test.js` — FAIL.
- [ ] **Step 3: Implement** — `participants(matchId)`: after the match paths miss, `const d = dailyLookup(matchId); if (d) return { aUserId: d.userId, bUserId: null, criticIds: [], daily: true };` and in `submitReport` drawing branch, when `p.daily && side !== "A"` → `fail(400, "A doodle has one side")`. `describe`: when no match, consult `dailyLookup` for prompt/pic. `untapeIfClear` already keys on reports, untouched.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(daily): red flags reach the daily wall — one side, same tape" server/moderation.js server/moderation.test.js`

### Task 7: server.js routes and wiring

**Files:**
- Modify: `server.js` (imports, createDaily, moderation arg, prune call, five routes after `/api/prompts`)

**Interfaces:**
- Consumes: everything above. Route auth via existing `userFromReq`/`crewUser` pattern.
- Produces (HTTP): `GET /api/daily` (401 without token, else daily.state), `POST /api/daily/deal`, `POST /api/daily/vote`, `POST /api/daily/doodle`, `GET /api/daily/hall` (public). Module answers `{ok:false,status,error}` → `res.status(status).json({error})`.

- [ ] **Step 1: Implement:**

```js
import { createDaily } from "./server/daily.js";
// after moderation exists (daily needs moderation.isHidden; moderation needs daily.lookup —
// create daily first with a forward ref):
const daily = createDaily({
  store, savePics: pics.save, removePic: pics.remove,
  isHidden: (key) => moderation.isHidden(key),
  voteGate: config.dailyVoteGate, hallCap: config.dailyHallCap, prompts: PROMPTS,
});
const moderation = createModeration({ store, matchParticipants: (id) => game.matchParticipants(id), dailyLookup: daily.lookup });
```

  (`isHidden` closes over `moderation` lazily — declaration order: `let moderation` styling is unnecessary because the arrow defers the read; keep `const daily` before `const moderation` and the closure resolves at call time.)
  Routes:

```js
app.get("/api/daily", (req, res) => {
  const u = crewUser(req, res);
  if (!u) return;
  res.json(daily.state(u));
});
app.post("/api/daily/deal", (req, res) => {
  const u = crewUser(req, res);
  if (!u) return;
  const r = daily.deal(u);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.json({ deal: r.deal });
});
app.post("/api/daily/vote", (req, res) => {
  const u = crewUser(req, res);
  if (!u) return;
  const r = daily.vote(u, { dealId: req.body?.dealId, pick: req.body?.pick });
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.json({ reveal: r.reveal, you: r.you });
});
app.post("/api/daily/doodle", (req, res) => {
  const u = crewUser(req, res);
  if (!u) return;
  const r = daily.submit(u, req.body?.imageDataUrl, req.body?.day);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  res.status(201).json({ doodle: r.doodle });
});
app.get("/api/daily/hall", (_req, res) => {
  res.json(daily.hall());
});
```

  Prune keep-set: `pics.prune(new Set([...store.data.matches.map((m) => m.id), ...store.data.tourneys.flatMap(tourneyPicIds), ...daily.keepPicIds()]));` — note `crewUser` is declared later in the file today; move the `crewUser` helper above the daily routes or place daily routes after it (place routes right after `/api/prompts`, and lift `crewUser` + `bannedMessage` above them).
- [ ] **Step 2: Verify by hand** — `DATA_DIR=$(mktemp -d) node server.js` then: register via curl, `GET /api/daily` shows a prompt; `POST /api/daily/doodle` with a tiny PNG data URL hangs it; `GET /api/daily/hall` answers `{days: []}` without a token; kill the server.
- [ ] **Step 3: Run** `npm test` — PASS (no unit tests touch server.js, this guards regressions).
- [ ] **Step 4: Commit** `git commit -m "feat(daily): five doors on the studio wall — state, deal, ballot, hang, hall" server.js`

### Task 8: The client — DailyScreen, lobby door, house rules

**Files:**
- Create: `src/components/DailyScreen.jsx`
- Modify: `src/App.jsx` (import, `screen === "daily"`, `onDaily` prop to Lobby), `src/components/Lobby.jsx` (daily pool section), `src/components/HouseRules.jsx` (short daily section), `src/styles.css` (`.daily-…` classes)
- Test: `scripts/e2e-suite.js` + `e2e-smoke.js` (Task 9 exercises it end-to-end; this task ships the UI)

**Interfaces:**
- Consumes: the five REST routes; `DrawingCanvas` (`prompt, endsAt, submitted, onSubmit(imageDataUrl), onActivity, banner, draftId, opponent: null, mode: "friend"`); `CanvasFrame`, `Tape`, `Blobby`, `PAINTS` from `paint.jsx`; `withBase`; `api`; `Timer`; `onFlag({context: "drawing", matchId, side: "A", label})`.
- Produces: `<DailyScreen user onBack onFlag onOpenProfile />`; `<Lobby … onDaily />`.

- [ ] **Step 1: DailyScreen** — single component file, internal pieces `FaceOff`, `RankCard`, `TopTenWall`, `HallView`. State: `{data, view}` where `view ∈ "judge"|"paint"|"wall"|"hall"` derived from `data.you` (gate shut → judge; gate open, no doodle → paint; doodle hung → wall) with manual overrides ("judge more", "hall" tab, back). Poll `api("daily")` every 8s while mounted (clear on unmount), refetch after every action. FaceOff: fetch a deal on mount/next; two `CanvasFrame` tiles (tones, tilt l/r), tap → `api("daily/vote", {method: "POST", body: {dealId, pick}})` → show reveal strip (names, records, your pick starred) for ~1.4s → next deal; 409 → refetch state + new deal; flag button per tile; progress plaque "ballot 3 of 10" from `you.ballots`/`you.needed`; when `!dealable` show the empty-wall card with a straight-to-paint button when the gate allows. Paint: `DrawingCanvas` with `draftId={\`daily:${data.day}\`}` `endsAt={data.endsAt}` `banner="the daily doodle"` `prompt={data.prompt}`; `onSubmit` → `api("daily/doodle", {method: "POST", body: {imageDataUrl, day: data.day}})` → refetch (410 → toast + refetch). Wall: RankCard ("#4 of 23 · won 6 of 9 face-offs", taped notice when `you.doodle.taped`), TopTenWall (rank chips, winner crown on 1, `onOpenProfile` on names, flag per tile), judge-more button, countdown `Timer endsAt`. HallView: `api("daily/hall")` on open; day cards — winner large in `CanvasFrame`, top-ten strip thumbnails, prompt plaque.
- [ ] **Step 2: Lobby door** — after the `any-door` div: a `pool daily-pool` section fetching `api("daily")` (authed, best-effort catch → hide) showing today's prompt, wall count, `hall.days[0]?.winner` teaser from `api("daily/hall")`, and a `btn btn-sunshine` "Today's doodle" → `onDaily()`.
- [ ] **Step 3: App wiring** — `const [dailyBack] = …` none needed: `{screen === "daily" && <DailyScreen user={user} onBack={backToLobby} onFlag={setFlag} onOpenProfile={openProfile} />}`; pass `onDaily={() => goScreen("daily")}` into Lobby.
- [ ] **Step 4: HouseRules** — one short section: the daily doodle, ten ballots, midnight, hall of fame.
- [ ] **Step 5: Styles** — `.daily-pool`, `.faceoff-grid` (two tiles, stack under 720px), `.faceoff-reveal`, `.rank-card`, `.topten-grid`, `.hall-day`, reusing tokens (`--ink`, tones, `.blob`, `.plaque`, `.sticker`).
- [ ] **Step 6: Verify** — `npm run build` clean; `npm run dev` by hand: lobby door shows prompt; judge/paint/wall/hall all reachable; `npm test` still green.
- [ ] **Step 7: Commit** `git commit -m "feat(daily): the daily wall on screen — face-offs, a live rank, the hall" src/ …`

### Task 9: e2e + prod smoke + full check

**Files:**
- Modify: `e2e-smoke.js` (daily scenario), `scripts/e2e-suite.js` (spawn env `DAILY_VOTE_GATE: "2"`), `scripts/prod-smoke.js` (public hall probe)

**Interfaces:**
- Consumes: HTTP routes only (e2e-smoke already registers users and holds tokens + a tiny PNG data URL helper — reuse its existing `api()` and canvas fixture).

- [ ] **Step 1: e2e scenario** (append to `e2e-smoke.js` before the final summary): register `daisy`, `dot`, `duke`; `GET /api/daily` as daisy → prompt string, `gateOpen === true` (empty wall); daisy hangs; dot hangs (wall of one other — still waived); duke: `gateOpen === false`, `needed === 2`; two `deal`+`vote` rounds as duke (assert reveal names, elo-moved records in the second reveal); duke hangs; `GET /api/daily` as duke → `you.doodle.rank` between 1 and 3, `of === 3`, `topTen.length === 3`; unauthenticated `GET /api/daily/hall` → 200 `{days: []}`; a `vote` replay on the spent deal → 409.
- [ ] **Step 2: prod-smoke** — add one probe alongside the existing route checks: `GET /api/daily/hall` → 200 and `Array.isArray(days)`; `GET /api/daily` without token → 401.
- [ ] **Step 3: Run** `npm run check` — expect PASS across unit, build, prod smoke, e2e.
- [ ] **Step 4: Commit** `git commit -m "test(daily): three painters walk the whole wall — gate, ballots, rank, hall" e2e-smoke.js scripts/`

### Task 10: Ship it

- [ ] **Step 1:** Outer repo: `git add pvpaint2 docs/superpowers/plans/2026-08-06-pvpaint2-daily-doodle.md && git commit --only …` — pointer bump + plan, message `feat(pvpaint2): the daily doodle, fresh — scrandle face-offs, ten-ballot gate, live rank, top-ten hall; deployed` (amend "deployed" claim only after Step 2 actually succeeds — commit after deploy).
- [ ] **Step 2:** `PVP_NGINX_MODE=external PVP_PUBLIC_URL=https://pogchamp.tv/paint/ ./deploy/deploy.sh root@159.223.150.70` (deploy.sh reruns ci+tests+build+smoke, uploads, health-gates, auto-rolls-back on failure).
- [ ] **Step 3:** Live checks: `curl -fsS https://pogchamp.tv/paint/healthz`, `curl -fsS https://pogchamp.tv/paint/api/daily/hall`, register a probe account against the live site? — no: read-only checks only on production; the hall route and a 401 from `/paint/api/daily` prove the wiring.
- [ ] **Step 4:** Mark tasks complete; report.

## Self-review notes

- Spec coverage: day/prompt/rollover (T3), gate (T3), deals+elo (T4), hall+trophy+sweep (T5), moderation (T6), routes+config+prune (T2/T7), client screens+lobby+rules (T8), e2e/smoke (T9), deploy (T10). Store fields (T1). No gaps found.
- Signatures consistent: `createDaily` opts, `state/submit/deal/vote/hall/keepPicIds/lookup`, `{ok:false,status,error}` failure shape, trophy `{daily: true, day, prompt, endedAt}`, config names `dailyVoteGate/dailyHallCap`.
- The `isHidden` forward-closure in T7 is deliberate and documented inline (arrow defers the read past both declarations).
