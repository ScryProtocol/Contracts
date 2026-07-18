# PvPaint 2 — One Wall (taped walls only, drop MegaWall) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tournaments hang only the taped walls (BracketWall / DoubleWall / Standings Shelf) at every room size; MegaWall and its pager protocol are removed.

**Architecture:** The server stops withholding inline `rounds` from big rooms (`sharedView` drops its `!big` gate), which makes the pager wall sections (`minimap`, `district:*`, `stack`, `pairings`) and the client's MegaWall fallback dead code — all of it is deleted. Flood capacity, coalesced broadcasts, ticks, marquee, `standings:N`/`roster:N` paging all stay.

**Tech Stack:** Node 20+ (`node --test`), Express + ws server, React 18 + Vite client. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-07-18-pvpaint2-taped-walls-only-design.md`

## Global Constraints

- Working dir for all commands: `/workspaces/Contracts/pvpaint2` (repo root is `/workspaces/Contracts`; commit paths below are repo-relative).
- The snapshot diet is redefined as **under 8KB excluding `rounds`** — flood tests assert `JSON.stringify({ ...snap, rounds: null }).length < 8192`.
- Retired wall sections must answer with the existing error copy "That wall section is not taped up" (no new error surface).
- `standings:N` and `roster:N` wall sections, `tourney:wall` plumbing, `big` snapshot flag, ticker, marquee, and flood bots stay untouched.
- House copy style: comments stay in the product's wet-paint voice (match neighboring comments).

---

### Task 1: Server — the wall hangs inline at every size; the pager protocol retires

**Files:**
- Modify: `pvpaint2/server/tourney.test.js` (flood block, lines ~1014–1111)
- Modify: `pvpaint2/server/tourney.js` (const at line 31; `sharedView` ~1074–1099; `wallSections` + `wallData` ~1288–1409)

**Interfaces:**
- Consumes: existing test harness `floodHarness(n)` / `floodRoom(h, painters, judges)` / `h.state(uid)` / `h.t.wall(uid, section)` / `h.last(uid, type)` / `h.of(uid, type)` / `PNG` / `sleep`.
- Produces: snapshots where `rounds` is always the inline taped wall (played waves via `publicDuel` + future columns via `publicFutureDuel`) whenever `room.rounds` exists, at any seat count. `wallData` serves only `standings:N` and `roster:N`. Task 2's client relies on `snap.rounds` being present in every post-start phase.

- [ ] **Step 1: Re-cut the two flood tests to the new contract (failing first)**

In `pvpaint2/server/tourney.test.js`, replace the test `"flood room: dieted snapshots, paged walls, ticks, rate acks"` (starts ~line 1014) in full with:

```js
test("flood room: dieted snapshots, inline taped wall, ticks, rate acks", async () => {
  const h = floodHarness(44);
  floodRoom(h, 40, 4);
  await sleep(4); // trailing coalesced flush
  let s = h.state("u1");
  assert.equal(s.big, true);
  assert.equal(s.roster, null, "big rooms carry no per-seat roster");
  assert.equal(s.marquee.length, 16);
  assert.equal(s.counts.painters, 40);
  assert.equal(s.counts.judges, 4);

  // The first 32 joins broadcast v1-style; every join past the threshold
  // coalesced into a leading edge plus one trailing flush.
  assert.ok(h.of("u1", "tourney:state").length < 38,
    `coalesced gathering, got ${h.of("u1", "tourney:state").length}`);

  h.t.start("u0");
  await sleep(4);
  s = h.state("u1");
  assert.equal(s.phase, "drawing");
  assert.equal(s.wave.name, "First Splash");
  assert.equal(s.counts.duels, 32, "40 painters tape a 64 wall");

  // The taped wall hangs inline at every size: played waves + future columns.
  assert.equal(s.rounds.length, 6, "a size-64 wall tapes 6 columns");
  assert.equal(s.rounds[0].duels.length, 32);
  assert.equal(s.rounds.at(-1).name, "The Grand Finale");
  assert.ok(JSON.stringify({ ...s, rounds: null }).length < 8192,
    "the diet holds around the wall");

  // The pager protocol is retired; the shelf and roster pages stay.
  for (const gone of ["minimap", "district:main:0:0", "stack", "pairings", "standings:0", "nonsense"]) {
    h.t.wall("u1", gone);
    assert.match(h.last("u1", "tourney:error").message, /not taped up/i, gone);
  }
  h.t.wall("u1", "roster:0");
  assert.equal(h.last("u1", "tourney:wallData").data.seats.length, 44);

  // Ticks flow while the wall is live.
  await sleep(6);
  const tick = h.last("u1", "tourney:tick");
  assert.ok(tick, "the flood ticker runs");
  assert.equal(tick.duelsTotal, 32);

  // Brushes down; judging opens; rate acks without a global broadcast.
  for (const uid of h.ids.slice(0, 40)) {
    if (h.state(uid)?.you.duelId) h.t.submit(uid, PNG);
  }
  await sleep(4);
  s = h.state("u40");
  assert.equal(s.phase, "judging");
  assert.ok(JSON.stringify({ ...s, rounds: null }).length < 8192,
    "the judging diet holds around the wall");
  const versionBefore = s.wallVersion;
  const queue = s.you.judgeQueue;
  assert.ok(queue.length >= 1, "the judge holds clipboards");
  const dealt = s.rounds[0].duels.find((d) => d.id === queue[0]);
  assert.ok(dealt, "clipboard duels hang right on the inline wall");
  assert.ok(dealt.pics.A, "the wall carries the canvases to judge");
  const before = h.of("u1", "tourney:state").length;
  h.t.rate("u40", { duelId: queue[0], scoreA: 8, scoreB: 4 });
  assert.equal(h.last("u40", "tourney:rated").duelId, queue[0]);
  assert.equal(h.of("u1", "tourney:state").length, before, "no broadcast per rate in a flood");
  assert.ok(versionBefore >= 1, "wall version advances with the night");
});
```

(Note: `"standings:0"` moves into the error loop — it already errored on non-swiss rooms; this single-elim room keeps that behavior.)

Then replace the test `"a 1024-painter wall keeps every snapshot under 8KB"` (starts ~line 1093) in full with:

```js
test("a 1024-painter flood hangs the taped wall inline, dieted around it", async () => {
  const h = floodHarness(1024);
  floodRoom(h, 1024);
  h.t.start("u0");
  await sleep(4);
  const s = h.state("u0");
  assert.equal(s.phase, "drawing");
  assert.equal(s.counts.duels, 512);
  assert.equal(s.counts.painters, 1024);
  assert.equal(s.rounds.length, 10, "ten waves to a champion");
  assert.equal(s.rounds[0].duels.length, 512);
  for (const uid of ["u0", "u17", "u1023"]) {
    const snap = h.state(uid);
    assert.ok(snap.rounds, `${uid} sees the wall`);
    assert.ok(JSON.stringify({ ...snap, rounds: null }).length < 8192,
      `${uid} snapshot diet holds around the wall`);
  }
});
```

- [ ] **Step 2: Run the flood tests, confirm they fail on the old behavior**

Run: `cd /workspaces/Contracts/pvpaint2 && node --test server/tourney.test.js 2>&1 | tail -20`
Expected: FAIL — `"flood room: …"` dies on `s.rounds.length` (rounds is `null` over 32 seats), and the 1024 test dies the same way. All non-flood tests still pass.

- [ ] **Step 3: Ungate the inline wall and retire the pager sections in `tourney.js`**

Three edits:

(a) Delete line 31:
```js
const DISTRICT_DUELS = 8; // wall page size
```

(b) In `sharedView` (~line 1074): update the comment and drop the `!big` gate. Replace:
```js
  /* Everything in a snapshot that is identical for every seat, computed once
     per broadcast. Big rooms (over BIG_SEATS live seats) drop the per-seat
     roster and the inline wall — the client pages those via tourney:wall. */
```
with:
```js
  /* Everything in a snapshot that is identical for every seat, computed once
     per broadcast. Big rooms (over BIG_SEATS live seats) drop the per-seat
     roster (marquee + counts instead); the taped wall always ships inline. */
```
and replace:
```js
    const publicRounds = !big && room.rounds
```
with:
```js
    const publicRounds = room.rounds
```

(c) Delete the whole `wallSections(room)` helper and its comment block (~lines 1288–1313, the function feeding the pager), and inside `wallData` delete four branches: the `if (section === "minimap") { … }` block, the `const district = /^district:…/` block, the `if (section === "pairings" && …) { … }` block, and the `if (section === "stack") { … }` block. `wallData` keeps only the `!room.rounds` guard, the `standings:N` branch, the `roster:N` branch, and the trailing `return undefined;` — retired sections now fall through to the existing "That wall section is not taped up" error in `wall()`.

- [ ] **Step 4: Run the full server suite**

Run: `cd /workspaces/Contracts/pvpaint2 && npm test 2>&1 | tail -15`
Expected: PASS — all suites (auth, doodle, game, mmr, pics, profiles, store, tourney-formats, tourney-jury, tourney) green, including the re-cut flood tests and the untouched 80-painter featured-archive / swiss / double flood runs.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/server/tourney.js pvpaint2/server/tourney.test.js && git commit -m "feat(pvpaint2): tape the wall inline at every size, retire the pager sections"
```

---

### Task 2: Client — taped walls only; MegaWall.jsx comes down

**Files:**
- Modify: `pvpaint2/src/components/TourneyScreen.jsx`
- Modify: `pvpaint2/src/components/TourneyArchive.jsx`
- Modify: `pvpaint2/src/components/StandingsShelf.jsx` (one class rename)
- Delete: `pvpaint2/src/components/MegaWall.jsx`

**Interfaces:**
- Consumes: Task 1's guarantee that `snap.rounds` is non-null in every post-start phase, and archive `tourney.rounds` (always stored, any size).
- Produces: `TheWall({ snap, onWall, live })` and `WallWatch`/`Judging` without a `user` prop (it existed only for MegaWall's find-me). `StandingsShelf` pager uses class `ss-pager` (Task 3 adds the CSS rule).

- [ ] **Step 1: TourneyScreen — pick the wall by format alone; drop the stack fetch**

In `pvpaint2/src/components/TourneyScreen.jsx`:

(a) Delete the import line `import MegaWall from "./MegaWall.jsx";`

(b) Replace `SwissShelfLive` and `TheWall` (and the comment block above `TheWall`) — everything from `function SwissShelfLive({ snap, onWall, pairings }) {` through the end of `TheWall` — with:

```jsx
/* Every tournament hangs a taped wall — the beloved BracketWall for single
   elim, its sunny-over-cellar DoubleWall for double — at any size, living
   room or flood; the server tapes the bracket inline for all of them.
   Swiss hangs the standings shelf instead (no bracket to tape). */
function TheWall({ snap, onWall, live }) {
  if (snap.config.format === "swiss") {
    const round = snap.rounds?.[snap.roundIndex];
    return (
      <StandingsShelf
        wallData={snap.wallData}
        wallVersion={snap.wallVersion}
        onWall={onWall}
        pairings={round ? pairingsFromRound(round) : null}
        title={`${snap.config.title} · the standings shelf`}
      />
    );
  }
  if (snap.config.format === "double") {
    return <DoubleWall {...wallProps(snap, live)} />;
  }
  return <BracketWall {...wallProps(snap, live)} />;
}
```

(c) Drop the now-dead `user` plumbing that existed only for MegaWall's find-me:
- `WallWatch`: signature `({ snap, user, onWall, onLeave, … })` → `({ snap, onWall, onLeave, … })`; its `<TheWall snap={snap} user={user} onWall={onWall} live />` → `<TheWall snap={snap} onWall={onWall} live />`.
- `Judging`: signature loses `user`; its `<WallWatch snap={snap} user={user} …>` → drop `user={user}`.
- `Interlude`: signature loses `user`; `<TheWall snap={snap} user={user} onWall={onWall} live />` → drop `user={user}`.
- `Ceremony`: KEEPS its `user` prop (used for `youWon`); only its `<TheWall snap={snap} user={user} onWall={onWall} live={false} />` drops `user={user}`.
- In the `TourneyScreen` switch at the bottom: `<Judging snap={snap} user={user} …>` → drop `user={user}`; `<Interlude snap={snap} user={user} …>` → drop `user={user}`; the drawing-phase `<WallWatch snap={snap} user={user} …>` → drop `user={user}`. `<Ceremony snap={snap} user={user} …>` stays as is.

(d) In `Judging`, remove the flood clipboard paging. Delete:
```jsx
  // Flood rooms page the clipboards: fetch the stack when the head is missing.
  const stackCache = snap.wallData?.stack;
  const needStack = !round && Boolean(headId)
    && (!stackCache || !stackCache.data.duels.some((d) => d.id === headId));
  useEffect(() => {
    if (needStack && onWall) onWall("stack");
  }, [needStack, headId]);
```
and replace the `current` lookup:
```jsx
  const current = headId
    ? (round
      ? round.duels.find((d) => d.id === headId)
      : stackCache?.data.duels.find((d) => d.id === headId)) ?? null
    : null;
```
with:
```jsx
  const current = headId
    ? round?.duels.find((d) => d.id === headId) ?? null
    : null;
```
and in the `WallWatch` fallback inside `Judging`, change the headline ternary's first arm `headId ? "Fetching your clipboard…"` to `headId ? "Unclipping your clipboard…"` (nothing is fetched anymore; it renders for at most one frame), and in the rack further down replace `{(round?.duels ?? stackCache?.data.duels ?? []).map((d) => {` with `{(round?.duels ?? []).map((d) => {`.

(e) Sanity: `useEffect` is still imported and used (Ceremony's standings effect); `pairingsFromRound` is still defined above `TheWall`; `StandingsShelf` import stays.

- [ ] **Step 2: TourneyArchive — every archive rehangs a taped wall**

In `pvpaint2/src/components/TourneyArchive.jsx`:

(a) Delete the import line `import MegaWall from "./MegaWall.jsx";`

(b) Replace everything from the comment `/* Finished nights hang only the taped walls — …` through the end of `ArchiveWall` (including `const TAPED_MAX_BRACKET = 32;`) with:

```jsx
/* Finished nights rehang the taped walls at any size — BracketWall for
   single elim, the sunny-over-cellar DoubleWall for double; Swiss keeps the
   standings shelf. Flood-night archives dry out early pixels, so early
   columns hang blank art slots — the champion's run stays framed. */
function ArchiveWall({ tourney }) {
  const format = tourney.format ?? "single";
  if (format === "swiss") {
    return (
      <StandingsShelf
        standings={tourney.standings ?? []}
        title={`${tourney.title} · the final shelf`}
      />
    );
  }
  const rounds = rehang(tourney.rounds);
  if (format === "double") {
    return (
      <DoubleWall
        rounds={rounds}
        phase="champion"
        champion={tourney.champion}
        runnerUp={tourney.runnerUp}
        third={tourney.placements?.third}
        title={tourney.title}
      />
    );
  }
  return (
    <BracketWall
      rounds={rounds}
      roundIndex={rounds.length - 1}
      bracketSize={tourney.bracketSize}
      phase="champion"
      champion={tourney.champion}
      runnerUp={tourney.runnerUp}
      title={tourney.title}
    />
  );
}
```

- [ ] **Step 3: StandingsShelf class rename + delete MegaWall.jsx**

In `pvpaint2/src/components/StandingsShelf.jsx`, change `<span className="mw-pager">` to `<span className="ss-pager">`.

Then: `cd /workspaces/Contracts && git rm pvpaint2/src/components/MegaWall.jsx`

- [ ] **Step 4: Build and sweep for stragglers**

Run: `cd /workspaces/Contracts/pvpaint2 && npm run build 2>&1 | tail -5`
Expected: vite build succeeds (no unresolved `./MegaWall.jsx`).

Run: `grep -rn "MegaWall\|wallsFromRounds\|mw-pager\|\"stack\"\|'stack'" pvpaint2/src --include="*.jsx" --include="*.js"`
Expected: no output.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/Contracts && git add -A pvpaint2/src && git commit -m "feat(pvpaint2): tournaments hang only the taped walls — MegaWall comes down"
```

---

### Task 3: CSS + README — peel the megawall off the stylesheet and the docs

**Files:**
- Modify: `pvpaint2/src/styles.css` (banner comment ~2447; `.tw-gf-more` ~2306; megawall block 2556–2699; standings-shelf section 2700+)
- Modify: `pvpaint2/README.md` (wall-scaling passage ~108–124)

**Interfaces:**
- Consumes: Task 2's `ss-pager` class in StandingsShelf.
- Produces: `.ss-pager` rule; `candle-flicker` keyframes.

- [ ] **Step 1: styles.css — re-home the two survivors, delete the block**

(a) In the `.tw-gf-more` rule (~line 2306), change `animation: mw-flicker 1.4s infinite alternate;` to `animation: candle-flicker 1.4s infinite alternate;`, and immediately after that rule's closing brace add:

```css
@keyframes candle-flicker { from { opacity: .75; } to { opacity: 1; } }
```

(b) In the section banner comment (~2447) change `house rules clipboard, megawall + cellar, standings` to `house rules clipboard, taped walls + cellar, standings`.

(c) Delete the entire megawall block: from the line `/* ---- the megawall ---- */` (~2556) down to (but not including) `/* ---- the standings shelf ---- */` (~2700). This removes every `.mw-*` rule plus `@keyframes mw-flicker` and `@keyframes mw-spot`.

(d) Just under `/* ---- the standings shelf ---- */`, add the rescued pager rule with its new name:

```css
.ss-pager { display: inline-flex; align-items: center; gap: .2rem; font-size: .8rem; }
```

- [ ] **Step 2: README — one wall product**

Replace the paragraph starting `The wall itself scales: elimination nights keep the beloved hand-taped walls` and ending `…flood walls stay reachable from trophies and direct links.` with:

```markdown
The wall is one product at every size, living room or flood: single elim
hangs the beloved hand-taped **BracketWall**, double elim the **DoubleWall**
— the Sunny Side bracket taped above the candle-lit Second-Chance Cellar
band, with the Grand Finale strip and the champion's easel at the end — and
swiss nights hang the **Standings Shelf** (paint-tube points, W-T-L dots,
streak flames, Buchholz small print, your row pinned). Finished nights
rehang the same wall in the hall-of-banners archive, and only small nights
(up to 32 painters) hang a lobby banner — flood walls stay reachable from
trophies and direct links.
```

Then in the flood-protocol paragraph, replace `Flood rooms (>32 seats) ride a dieted protocol: tiny personal snapshots, paged wall sections, coalesced broadcasts, and a once-a-second ticker` with `Flood rooms (>32 seats) ride a dieted protocol: lean snapshots around the inline wall, coalesced broadcasts, and a once-a-second ticker` (keep the rest of the sentence and paragraph).

- [ ] **Step 3: Rebuild and sweep**

Run: `cd /workspaces/Contracts/pvpaint2 && npm run build 2>&1 | tail -3`
Expected: build succeeds.

Run: `grep -rn "mw-\|megawall\|MegaWall\|minimap" pvpaint2/src pvpaint2/README.md`
Expected: no output.

- [ ] **Step 4: Commit**

```bash
cd /workspaces/Contracts && git add pvpaint2/src/styles.css pvpaint2/README.md && git commit -m "chore(pvpaint2): peel megawall css off the wall, README tells one-wall story"
```

---

### Task 4: End-to-end verification — a flood night hangs the taped wall

**Files:** none modified (verification only; a follow-up fix task is warranted if anything fails).

- [ ] **Step 1: Full suite + build one more time**

Run: `cd /workspaces/Contracts/pvpaint2 && npm test 2>&1 | tail -8 && npm run build 2>&1 | tail -3`
Expected: every suite green; build clean.

- [ ] **Step 2: Boot the server and run a flood-scale bot night (crosses BIG_SEATS=32)**

```bash
cd /workspaces/Contracts/pvpaint2 && node server.js &   # or run_in_background
sleep 1
npm run flood -- --painters 40 --judges 4
```
Expected: bots register, paint, judge; narration reaches a champion ("👑 … takes the night"), exit code 0. This exercises the full engine path with the pager sections gone.

- [ ] **Step 3: Confirm the flood archive serves inline rounds for the taped wall**

```bash
curl -s http://localhost:8788/api/tourneys | head -c 400   # note: list shows only small nights — fetch the id from the flood output or store
node -e "const s=require('/workspaces/Contracts/pvpaint2/data/pvpaint.json'); const t=s.tourneys[0]; console.log(t.size, t.format, t.rounds.length, t.rounds[0].duels.length, t.champion.username)"
```
Expected: newest tourney has `size 40`, non-null `rounds` (6 columns, 32 first-wave duels) — exactly what `ArchiveWall` now feeds to `BracketWall`. Then stop the background server.

- [ ] **Step 4: Done — hand back for review**

No commit (nothing changed). Summarize verification evidence.
