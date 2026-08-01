# PvPaint 2 — Games Keep Going (friendly tables that survive)

Date: 2026-08-01
Status: approved for implementation (autonomous run — user asked for
"make friend games way better; games keep going", no questions)

## The problem

A friendly table tonight dies to the smallest things:

1. **A blip is a kick.** Any WebSocket close — a page reload, a locked phone,
   a wifi hiccup — fires `game.disconnect()`, which ejects the member from
   the table instantly. If they were on an easel mid-duel the round is
   aborted for the whole room; if they were the last member the table is
   deleted; the host badge walks on a 2-second signal drop. The client
   auto-reconnects within ~1s and even keeps a canvas recovery draft — but
   by then the server has already thrown the seat away.
2. **The night stalls between rounds.** Every round needs the host to tap
   the bell. When the host is pouring a drink, ten people stare at a
   scoreboard.
3. **A deploy is an apocalypse.** Tables live only in memory. Every restart
   deletes every table, mid-night, silently.

Tournaments already got this right: a disconnect *marks* the seat
(`connected=false`), identify restores it, and a room is only destroyed
when every seat is gone for a grace period. Friendly tables deserve the
same care.

## The design — three pillars

### 1. Away, not gone

A dropped connection at a friendly table marks the member **away** and
holds everything for a grace window (default **120s**, `AWAY_GRACE_MS`):

- Seat, easel, place in line, clipboard, ballot rights — all held.
- **Live rounds keep going.** A mid-brush blip no longer aborts the duel;
  the round runs on its own clock exactly as if the painter were quietly
  thinking. On reconnect, `identifySnapshot` already re-sends the live
  state (`match:start` / reveal / ffa wall) and the client already restores
  the tab-local canvas draft — resuming is free.
- The roster shows who is away (dimmed row + "away" chip); the blocker
  copy says "a painter stepped away" when an away easel blocks the bell.
- The **host badge stays put** through a blip. Two minutes of "host is
  away" is a normal thing at a real table; the host can be replaced by
  grace expiry, and any easel can still be re-seated by the host on return.
- Grace expiry runs today's leave flow (drop from line/jury/round, easels
  reflow, host badge moves, empty table closes) — with one exception: if
  the away member is a **painter in a live duel**, expiry waits for the
  round to resolve first (re-checks every 30s) so the room's round is
  never killed by the janitor. FFA is unaffected: a missing canvas simply
  never hangs, and the vote window closes on its own clock.
- Ranked play is untouched: ranked disconnects keep today's semantics
  (abort mid-drawing, critic backfill). Competitive integrity is a
  different contract.

State lives on the table (`table.away: userId[]`) with pure helpers in
`table.js` (`markAway`, `comeBack`, `isAway`, `presentMembers`); timers
live in `game.js` like every other timer. Pure logic that seats people —
`fillEasels`, `rotateEasels`, `blocker`, `readyToStart` — skips away
members so the room never rotates a ghost onto an easel, while away
members keep their spot in the line.

### 2. The bell rings itself (autoplay)

A host dial: **"Keep the night rolling."** When on, the next round starts
by itself **15s** after a finished round's results (`AUTO_BELL_MS`),
whenever the table is genuinely ready (`readyToStart`: easels full after
rotation / 3+ present artists for everybody-paints, night not over).

- `friend:status` gains `autoplay` and `nextRoundAt`; every client shows
  "next round rings itself in Ns".
- A manual bell cancels the pending auto-bell. Toggling the dial off
  clears it. The bell only re-arms after **cleanly finished** rounds —
  never after an abort, so a broken round can't loop.
- If the table isn't ready when the bell would ring (someone stood down,
  host-picks rotation left an easel open), the bell quietly fizzles and
  the room reads the blocker — the host's manual bell still works.
- New WS message `friend:autoplay {on}`; host-only like every other dial.
- Env knob `AUTO_BELL_MS` (config.js) so e2e can run it fast; production
  default 15s.

### 3. The night survives a restart

Tables persist and rehydrate:

- `store.data.tables` (new array field) holds every open table minus its
  live round: code, host, members, easels, line, rotation, format, house
  style, vote window, night + target, standings, champion/streak, duels,
  nights, autoplay, pinned prompt. Synced on every table change through
  the existing debounced `store.save()`.
- On boot, tables are revived (`reviveTable` clamps mode/format/night
  against current shelves) with **every member marked away** on the
  standard grace clock. Clients auto-reconnect within seconds of the
  server coming back, identify, and land straight back at the table —
  scoreboard, night, and seats intact. Members who never come back drain
  out through the normal away expiry, and an empty table closes itself.
- Live `matchId`/`roundId` are deliberately not persisted (canvases are
  in-memory); a deploy mid-round costs that round, not the night.
- `AWAY_GRACE_MS` also gets a config knob for tests.

## What does NOT change

- Ranked queue/duel semantics, tournaments, moderation, MMR (friendly
  tables still never touch ratings).
- Table cap, seating rules, night arithmetic, FFA ballots.
- Explicit "Leave the table" behaves exactly as today, immediately.

## Client

- `TableScreen`: away members render dimmed with an "away" chip (easels,
  line, room wall); host gets the "Keep the night rolling" toggle beside
  the bell; everyone sees the auto-bell countdown when `nextRoundAt` is
  set.
- `App.jsx`: pass the new dial through; no screen-flow changes (reconnect
  flows already exist).

## Testing

- `table.test.js`: away helpers; blocker/ready/fill/rotate skip away
  members; autoplay setter; serialize→revive round-trip (night/standings
  survive; live ids and away reset; alien mode/format clamped).
- `game.test.js`: blip at a table keeps the seat and shows away; mid-duel
  blip no longer aborts and reconnect resumes; grace expiry ejects
  politely (and waits out a live duel); FFA continues around an away
  painter; autoplay chains rounds, respects night-over, manual bell
  cancels; rehydrated store restores the night and reconnect works;
  tables sync into the store.
- `config.test.js`: new knobs validated.
- `e2e-smoke.js`: a "games keep going" scene — hard-close a painter's
  socket mid-duel, reconnect, finish the round; an autoplay round chains
  without a host tap (fast `AUTO_BELL_MS`).
- `npm run check` (units + build + prod smoke + full e2e) green before
  deploy.

## Rollout

Standard release deploy to `root@159.223.150.70` (external nginx mode,
`https://pogchamp.tv/paint/`), health-gated with automatic rollback.
This deploy itself still kills any live tables (the persistence code has
to arrive first once); every deploy after this one keeps nights alive.
