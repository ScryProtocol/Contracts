# PvPaint 2 — The Daily Doodle (design spec)

Date: 2026-08-06
Status: approved for implementation (autonomous session; user pre-authorized: "make a full
new daily doodle like scrandle for votes. top gets hall of fame. see 10 then doodle also
see ur rank. dont ask qs.")
Base: pvpaint2 inner repo at c8cb868 ("way more prompts"), previous daily-doodle
implementation deliberately reset away and rebuilt fresh (kept on `backup-doodle-prev`).

## What we are building

One shared drawing prompt per day for the whole studio. Before you may hang your own
doodle, you judge ten scrandle-style face-offs — two anonymous doodles, pick the better
one. Then you paint, hang, and watch your doodle's **live rank** move as the rest of the
studio votes. At midnight UTC the wall closes: the top doodle is crowned into the **hall
of fame**, which keeps each day's winner and its **top ten**. Champions pocket a trophy
on their portfolio wall.

No MMR anywhere: the daily wall is ranked by face-off wins, not painter ratings.

## Non-goals

- No WebSocket protocol changes. The daily wall is REST + light polling; the WS surface
  stays exactly as it is.
- No scheduled jobs. Day rollover is lazy (first API touch after midnight closes the old
  day), so it survives restarts and long sleeps for free.
- No vote-weight cleverness (collusion-resistance beyond "you never judge your own, deals
  are server-picked, one open deal per person"). Keepers and red flags remain the
  moderation backstop.

## The day

- `day` = UTC date `YYYY-MM-DD` from the server clock; `endsAt` = the following UTC
  midnight. Server-authoritative; the client only displays the countdown.
- The prompt is dealt deterministically from the main `PROMPTS` deck by a hash of the
  day key, and stored on the day record so a mid-day redeploy never reshuffles it.
- Lazy rollover: every daily API entry point first calls `rollIfNeeded()`. If the stored
  day differs from today, the stored day is closed into the hall (see below) and a fresh
  day record opens. A multi-day gap closes the one stored day; empty days in between
  leave no hall entry.

## Face-offs (scrandle votes)

- A **deal** is a server-picked pair of two distinct eligible doodles: not yours, not
  taped, painter not banned. One open deal per user (asking again returns the same deal —
  no fishing); deals live in memory and die at rollover or when a side stops being
  eligible ("tape dissolves open deals"). A vote against a dead deal answers 409 and the
  client simply takes a fresh deal.
- Pair pick favours the least-voted doodles (exposure fairness) with a random nudge, and
  avoids re-dealing a user the exact pair they just judged when the wall is big enough.
- A ballot names one winner — no ties, no skips. Elo per doodle: start 1000, K=32,
  classic expected-score update; wins/losses tallied alongside. The ballot reply reveals
  both painters' names and records — anonymity ends the moment your ballot is in.
- `ballots[userId]` counts your judged face-offs today.

## The gate: see ten, then doodle

- You may hang your doodle once `ballots >= DAILY_VOTE_GATE` (default 10) **or** there is
  nothing to deal you (fewer than two eligible doodles by other painters). Early birds on
  an empty wall paint immediately; everyone after them judges first.
- One doodle per painter per day, no do-overs. Submissions carry the client's `day` and
  are rejected with 410 if midnight beat them to the server.
- Judging stays open all day, before and after you hang — "judge more" is always there
  while there is anything to deal.

## Live rank and the top ten

- Rank among eligible doodles (untaped, painter not banned): Elo desc, then wins desc,
  then earlier `submittedAt`. Yours reads "#4 of 23 · won 6 of 9 face-offs".
- `GET /api/daily` returns today's live **top ten** (rank, username, pic, wins, losses) —
  public within the app, names on. Face-off tiles stay anonymous until voted.
- The client polls the daily screen every ~8s; no push needed.

## Hall of fame

- Closing a day with at least one eligible doodle appends a hall entry:
  `{day, prompt, winner, top}` where `top` is the day's top ten (winner is `top[0]`).
  A day whose every doodle was taped or whose wall stayed empty leaves no entry — the
  hall never renders a missing winner.
- The champion's user record gains a trophy `{daily: true, day, prompt, endedAt}`,
  shown on their portfolio alongside tournament trophies.
- `DAILY_HALL_CAP` days kept (default 0 = keep every day, house rule). Evicted hall
  entries release their pics.
- Pics: doodles are PNGs in the existing pic store under `<doodleId>-A.png`, served at
  `/pics/`. At rollover, pics outside the day's top ten are removed; the boot-time prune
  keep-set gains today's doodle ids and every hall pic id.

## Moderation

- Face-off tiles and top-ten/hall tiles carry the red-flag button. A daily flag is
  `context: "drawing", matchId: <doodleId>, side: "A"`.
- `createModeration` gains an optional `dailyLookup(id) → {userId, pic, prompt} | null`
  used by `participants()` and `describe()` when no match has that id; side "B" on a
  daily id fails cleanly. Auto-tape at two distinct reporters works unchanged because
  tape keys are already `<id>-A` strings, and `/pics` middleware already 410s them.
- Eligibility is checked live everywhere (dealing, voting, rank, winner), so tape,
  untape, ban, and unban all take effect lazily with no callbacks between modules.

## API

| Route | Auth | Answers |
| --- | --- | --- |
| `GET /api/daily` | bearer | day, prompt, endsAt, count (eligible doodles — what rank is out of), topTen, dealable, you {ballots, needed, gateOpen, doodle} |
| `POST /api/daily/deal` | bearer | {deal: {id, a: {id, pic}, b: {id, pic}}} or 409 when nothing deals |
| `POST /api/daily/vote` `{dealId, pick}` | bearer | reveal {a, b} with names + records, fresh you |
| `POST /api/daily/doodle` `{imageDataUrl, day}` | bearer | your hung doodle with rank |
| `GET /api/daily/hall` | none | {days: [{day, prompt, winner, top}]} newest first |

Banned painters get the standard 403 everywhere authed. Image validation matches duels:
length cap (2.5M chars) and the pic store's PNG-signature check.

## Server shape

- New `server/daily.js` (createDaily({store, savePics, removePic, isHidden, now,
  voteGate, hallCap})) exposing `state`, `deal`, `vote`, `submit`, `hall`,
  `keepPicIds`, `lookup` (for moderation), all rolling the day first. Pure module, no
  Express/WS imports, tested by `server/daily.test.js` (node:test, same store-stub style
  as the rest of the suite).
- `store.js`: `EMPTY` gains `dailyHall: []` (array field) and nullable `daily` record;
  normalization tolerates both missing.
- `config.js`: `DAILY_VOTE_GATE` (0–100, default 10), `DAILY_HALL_CAP` (0–10000 days,
  default 0 = keep all).
- `server.js`: five routes, moderation `dailyLookup` wiring, prune keep-set union.

## Client shape

- New `src/components/DailyScreen.jsx`: one screen, three stages by state — face-off
  gate (two big tilted `CanvasFrame` tiles, tap to crown, reveal beat after each ballot,
  progress "ballot 3 of 10"), then `DrawingCanvas` (draftId `daily:<day>`, endsAt
  midnight, auto-submit on expiry), then your-rank card + live top-ten wall + judge-more
  loop. A hall tab lists past days: winner large, top ten as a strip. Uses the existing
  paint furniture (Tape, plaques, stickers, Blobby, tones) and house voice throughout.
- `Lobby.jsx`: a daily pool section ("today's doodle") with the prompt teaser, wall
  count, yesterday's champion, and the door button; fed by `GET /api/daily`.
- `App.jsx`: `screen === "daily"` renders DailyScreen; flags reuse the existing
  `ReportModal` via `onFlag`.
- `HouseRules.jsx`: a short "the daily doodle" section.

## Edge cases pinned down

- Two-doodle wall: the same pair may deal repeatedly (bootstrapping is allowed to be
  silly). Rank ties break by wins then submit time.
- Your doodle taped: your-rank card says so ("taped over — under keeper review"), rank
  excludes it; untape restores it.
- Vote after midnight, submit after midnight, vote on a dissolved deal: 409/410 with a
  house-voiced error; the client refetches state and moves on.
- Restart mid-day: doodles, ballots, elo, hall all persist in the store; only open
  deals evaporate (harmless — clients redeal).
- `DAILY_VOTE_GATE=0` disables the gate entirely. The e2e suite runs its spawned server
  with `DAILY_VOTE_GATE=2` so the gated path is exercised for real without ten ballots
  of ceremony.

## Verification

- Unit: `server/daily.test.js` covering rollover, prompt stability, gate, dealing
  eligibility/fairness, elo + records, rank order, hall + trophy + missing-winner guard,
  keepPicIds, taped/banned exclusion; store and moderation test additions.
- e2e (`e2e-smoke.js` via `scripts/e2e-suite.js`): three painters — empty-wall
  fast-path submits, gated third painter judges then hangs, ranks and top ten answer,
  hall public route 200s.
- `npm run check` (unit + build + prod-smoke + e2e) green before commit; deploy via
  `deploy/deploy.sh` external-nginx mode, then live `/readyz` and daily routes through
  `https://pogchamp.tv/paint/`.
