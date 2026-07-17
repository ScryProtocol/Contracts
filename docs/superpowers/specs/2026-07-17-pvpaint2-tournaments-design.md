# PvPaint 2 — Tournament Nights (design)

**Date:** 2026-07-17 · **Status:** approved for implementation (autonomous session; user granted
creative license: "make tournaments. really custom. make it dope.")

## What we're building

Live, code-joined **party tournaments** for PvPaint 2: a host opens a Tournament Night, friends
pile in with one six-character code, and a hand-painted single-elimination bracket runs to a
champion in one sitting — everyone paints, everyone judges, nobody sits out. The bracket wall is
the visual centerpiece: taped-up mini canvases, color-coded drippy connector paths, SPLAT'D
stamps for the eliminated, a sudden-death spotlight, and a podium ceremony with a golden Blobby.
Finished tournaments hang permanently: an archive wall you can reopen, banners in the lobby, and
trophies on winners' profiles.

"Really custom" is delivered twice over:
1. **Host customization** — title, per-round draw time, prompt source (themed decks, hand-written
   per-round prompts, or surprise), and a Grand Finale flourish.
2. **Custom-built everything** — no bracket library; the wall, ceremony, and flow are bespoke
   extensions of the v2 wet-paint kit (`paint.jsx`).

## Approaches considered

- **A. Live code-joined party brackets (chosen).** Extends the proven friend-room pattern (codes,
  invited jury, no MMR). Playable locally in multiple tabs like the README's 5-user flow. All the
  dopeness lands in one sitting.
- **B. Scheduled public tournaments** (registration, fixed start times). Rejected: needs a real
  concurrent population, can't be demoed locally, entangles ranked MMR with variable-quality
  fields.
- **C. Async season/gauntlet** (aggregate normal matches over a window). Rejected: no bracket
  night, weak visual payoff.

Format: **single elimination** with byes. Round robin (28 duels at 8 painters) and Swiss are far
too long for a party. Single-elim's classic flaw — eliminated players get bored — is erased by
the core mechanic below.

## Core mechanic: everyone judges

Every duel is scored by **every participant who isn't painting in it**: dedicated judges,
bye-holders, eliminated painters, and painters from the other duels of the round. Fall off the
bracket, pick up the clipboard. Scores are 0–10 in half steps (reuses `isValidScore` /
`matchScores`) with optional 120-char notes. **Jury cards are public**: at round resolution every
judge's name, scores, and note go up on the wall — accountability through banter, the
Jackbox way. No anonymous jury, no MMR, no strategic downside worth guarding against.

## Rules

- **Seats:** 3–8 painters, 0–6 dedicated judges (14 seats max). Anyone can flip their own seat
  (painter ⇄ judge) while gathering, host included. Minimum 3 painters to start (2 is just a
  friendly duel, which exists).
- **Bracket:** next power of two (4 or 8), random seeding at start, byes ("free coat of varnish")
  fill the gaps. Bye-holders judge that round.
- **Prompts:** one shared prompt per round — the post-round wall shows every take on the same
  idea. Sources: a themed deck (`everything`, `critters`, `snacks`, `spooky`, `dreamland`,
  `contraptions`), host-written per-round prompts (3–80 chars, deck fills any shortfall), or
  surprise (everything deck). Prompts stay hidden until the round starts.
- **Draw time:** 45s "speed splat" / 90s "quick coat" (default) / 180s "classic" / 300s
  "masterpiece". **Finale flourish** (default on): the Grand Finale gets +50% time.
- **Judging timer:** 60s × duels in the round (min 90s). Early-resolve when every eligible
  connected judge has scored every duel.
- **Duel resolution:** mean of scores per side (`matchScores`). Tie → **one sudden-death
  splat-off**: same pair, 45s, fresh prompt, judged the same way. Tie or unrated again → **the
  paint gods decide** (random, labelled honestly). Unrated first attempt (no judge scored in
  time) → paint gods immediately.
- **Rounds advance by the host's bell** from the interlude (bracket-viewing) screen — party
  pacing stays human-controlled. Round names: *First Splash* (8), *Semi-Final Smears* (4), *The
  Grand Finale* (2).
- **No MMR anywhere.** Tournament play never touches drawer/critic MMR, ranked counters,
  leaderboards, or the recent feed (friend-game precedent). The rewards are **trophies**:
  champion and runner-up entries on the profile's trophy shelf, plus the archived wall.

## Disconnects & departures

- Painter disconnected when a round starts → **walkover** ("slipped in a puddle of paint");
  opponent advances, no duel is drawn.
- Painter drops mid-draw → duel continues; their canvas auto-submits as whatever arrived (usually
  blank); judges settle it. Reconnection restores the full state (identify snapshot).
- Judge drops → removed from expected raters; timers still bound the round.
- Explicit leave while gathering frees the seat. Mid-tournament leave = concede (future rounds
  walkover).
- **Host handoff:** if the host disconnects or leaves, the earliest-joined connected participant
  inherits the bell. Room dies only when empty (gathering) or after the ceremony.

## Architecture

New engine module `server/tourney.js` (mirrors `createGame`'s dependency-injected shape: `store`,
`send`, `now`, injectable durations, `random`, `savePics`). It owns rooms, brackets, round state
machines, and archives. It **reuses** `mmr.js` scoring helpers (`matchScores`, `isValidScore`)
and the pic store, and shares nothing stateful with `game.js`.

Cross-engine guards live in `server.js` routing: `game.js` exposes `isBusy(userId)` (in a match or
friend room), tourney exposes `inTourney(userId)`; each entry path checks the other engine first.

**State machine:** `gathering → [per round: drawing → judging → (sudden) → interlude] → champion`.
Pics are written at drawing-complete (`t-<tourneyId>-r<n>d<n>[-sd]` ids), so judging payloads,
the live wall, and the archive all serve tiny `/pics/...` urls — full-state broadcasts stay
light; canvas data-urls only travel upstream on submit.

**Persistence:** live rooms are in-memory (same as matches). Finished tournaments append to
`store.data.tourneys` (cap 40; eviction removes duel pics; boot prune keeps tourney pic ids).
Users gain `trophies: []` (store migration). Trophy = `{tourneyId, title, place: 1|2, size,
endedAt}`.

### WS protocol (client → server)

`tourney:create`, `tourney:join {code}`, `tourney:judge {code}`, `tourney:config {title?,
drawSeconds?, promptMode?, theme?, customPrompts?, finaleFlourish?}` (host, gathering only),
`tourney:seat {role}` (own seat, gathering), `tourney:start`, `tourney:next` (host bell),
`tourney:leave`, `tourney:submit {imageDataUrl}`, `tourney:activity {strokes}`, `tourney:rate
{duelId, scoreA, scoreB, commentA?, commentB?}`.

### WS protocol (server → client)

One tailored **`tourney:state` snapshot** per participant on every transition: phase, config,
roster (name, color index, seat, connected, alive), bracket rounds/duels (painters, pic urls,
scores, winner, byes/walkovers, jury cards for resolved rounds), your duel + prompt (drawing),
your judging queue (judging), timers, host flag. Light deltas during drawing:
`tourney:oppActivity {strokes}`, `tourney:oppSubmitted`, `tourney:duelStatus {duelId, submitted}`
(for the spectator wall's status pills). Plus `tourney:error` / `tourney:cancelled`.

### REST

- `GET /api/tourneys` — recent finished banners (id, title, champion, runnerUp, size, endedAt).
- `GET /api/tourneys/:id` — full archive for the read-only wall.
- `profileFor` gains `trophies`.

## Client

- **Lobby:** a third pool, "Tournament night" — host button, code input with *paint in it* /
  *judge it* actions, and the **Hall of Banners** (recent champions → archive wall).
- **`TourneyScreen`** (per phase, all inside the tourney WS state):
  - *Gathering:* roster as color-coded painter blobs + judge clipboard row, seat toggle, host
    config card (title, time, prompt source with deck picker / custom prompt writer, flourish),
    start bell (enabled ≥3 painters).
  - *Drawing:* painters get the existing `DrawingCanvas` (round banner, opponent, live opponent
    strokes). Non-painters watch the wall with per-duel status pills flipping to "brushes down".
  - *Judging:* duels served one at a time (RatingPanel-style score card, anonymous "left/right"
    canvases), with a drying-rack progress stack; painters judge too (never their own duel).
  - *Interlude:* the **BracketWall** — winners' canvases re-tape onto the next column
    (framer-motion layout animation + splat burst), losers get a rotated SPLAT'D stamp, jury
    cards fan out under each duel, host rings the bell.
  - *Sudden death:* spotlight variant — the two canvases side by side, red double-drips, ⚡
    stickers, everyone else watches the rematch land.
  - *Champion:* podium ceremony — golden Blobby (`mood="star"`), rosette, splat-confetti rain,
    the champion's full run in a row, runner-up beside, "the wall stays up" note.
- **`BracketWall`** renders live state *and* archives (same component, data from snapshot or
  `GET /api/tourneys/:id`). Painters are color-coded (8-color cycle over `PAINTS` + one extra)
  across name tags, connector paths, and frames.
- **Profile:** trophy shelf above the gallery; clicking a trophy opens the archived wall.
- **Styles:** appended to `styles.css` in the house idiom (blobs, tape, marker tags, squishy
  buttons); new pieces: wall columns, connector SVG wobble paths, stamps, podium, banner ribbons.

## Testing

- `server/tourney.test.js` mirrors the `game.test.js` harness (message capture, ms-scale timers,
  injected `random` for deterministic seeding): seat/config validation, bracket math for 3–8
  (byes), shared prompts per round + custom prompt order, submit → pics saved → judging queues,
  everyone-judges eligibility (never own duel), resolution + jury cards, sudden death → paint
  gods, walkovers on disconnect, host handoff, trophies + archive shape + eviction, cross-guards.
- `e2e-smoke.js` gains a 4-painter + 1-judge tournament over real WS: create/configure/join,
  two rounds with everyone judging, champion + trophies + archive endpoints asserted.
- Manual: dev server run-through per the README multi-tab flow.

## Non-goals (noted for later)

Scheduled/public tournaments, round-robin "art fair" for ≤4, spectator seats beyond judges,
resuming live tournaments across server restarts (matches don't either), tournament chat.
