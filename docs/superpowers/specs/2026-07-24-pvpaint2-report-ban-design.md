# PvPaint 2 — Red Flags & Studio Keepers (report/ban) design

Date: 2026-07-24
Scope: `pvpaint2/` only. Player reporting, content taping, keeper (moderator)
review, and account bans. Interpretation note: the request "make rep/ban"
is read as **report + ban** — a player-facing flag flow feeding a
moderator-facing review-and-ban desk (the game already has a reputation
system: critic MMR).

## Why

Every canvas is user-generated and public: duels hang in the recent feed,
kept PNGs live on portfolio walls, critics attach free-text comments, and
usernames appear on leaderboards. There is currently **no moderation
surface at all**: no way for a player to flag an offensive drawing, no way
for an operator to remove one, and no way to ban an abusive account short
of hand-editing `data/pvpaint.json` while the server is down. One troll can
hang slurs on the studio wall and nobody can take them down.

## Goals

- Any player can **red-flag** what they actually see: a canvas (during
  rating or on results/portfolio walls), a critic's comment, or a profile
  (name/pattern of behavior), with an optional short note.
- Flagged art gets **taped over** automatically once two different players
  flag the same canvas — hidden pending review, reversible, no human on
  call required.
- **Keepers** (operator-appointed moderators) get a desk: open flags with
  evidence, dismiss/uphold, ban/unban. Bans revoke access immediately
  (tokens dead, socket kicked, login refused) and drop the account from
  leaderboards and search.
- Everything ledger-ish stays: bans never touch MMR, match history, or
  opponents' records. Unban restores the account exactly.
- All logic unit-tested without HTTP; REST wiring stays thin.

## Non-goals

- No automated *bans* (mob-proof: automation only tapes, humans ban). No
  IP/device bans or alt-account detection (self-hosted studio; noted as a
  known limit). No appeal flow (keepers can unban; that is the appeal). No
  in-app keeper promotion UI (env var appoints). Tournament walls keep
  their own pics and are out of v1 scope — flags target duel matches and
  profiles.

## Product framing

A red **flag** is handed to the studio **keepers** — the people with the
key to the supply cupboard. Two independent flags and the studio tapes
paper over the canvas ("under review — the keepers were called"). A keeper
either pulls the tape off (dismissed) or leaves it up for good (upheld),
and can confiscate a troll's brushes entirely (ban): "Your brushes are with
the keepers."

## Design

### Store

- `data.reports` (new, newest first, cap 300): `{ id, reporterId,
  targetId, matchId | null, side: "A" | "B" | null, context: "drawing" |
  "comment" | "profile", note ("" | ≤140 chars), createdAt, status:
  "open" | "dismissed" | "upheld", resolvedBy | null, resolvedAt | null }`.
  Over the cap, the oldest **resolved** report is evicted first; open
  reports are only evicted (oldest first) in the pathological all-open
  case.
- `data.hiddenPics` (new): array of `"<matchId>-<side>"` keys — the tape.
- User gains `keeper: false` and `banned: null | { at, by, reason }`.
- Matches now **persist critic comments** (stop stripping `commentA/B` in
  `addMatch`) so comment flags carry stored evidence; old matches simply
  show "comment not on file". Migration: default the two new collections,
  default new user fields (in `migrateUser`).

### Keeper appointment

`KEEPERS=alice,bob` (comma-separated usernames, case-insensitive) read at
boot; each named existing user gets `keeper: true` written to the store,
and a user who registers later under a listed name is stamped keeper at
registration. Additive only — removing a keeper is a data-file edit
(documented in README). No env var → whoever is already flagged stays
keeper.

### Reporting — `POST /api/report`

Authed. Body `{ target?, matchId?, side?, context, note? }` (`target` =
username). Drawing flags identify their target by **(matchId, side)** —
canvases are anonymous during rating, so the client cannot (and must not
need to) name the painter; the server resolves the side to a user.

Validation, in order:

- note ≤ 140 (trimmed); valid `context`; resolved target ≠ reporter.
- `context: "profile"` → `target` username required, no `matchId`.
- `context: "drawing"` → `matchId` + `side ∈ A|B` required; `matchId` must
  resolve to a stored match **or a live one** (new
  `game.matchParticipants(matchId)` accessor: `{ aUserId, bUserId,
  criticIds } | null`); the target is that side's painter.
- `context: "comment"` → `target` username + `matchId` required, and the
  target must be a seated critic of that match.
- Dedupe: an **open** report with the same (reporter, target, matchId,
  context) → 409 "Already flagged — the keepers have it."
- Rate cap: > 10 open reports by one reporter → 429 "The keepers already
  have a stack from you."

On accept: store the report (drawing flags keep their `side`); if
`context: "drawing"` and the count of **distinct reporters** with open
drawing-flags on that (matchId, side) reaches 2 → add the pic key to
`hiddenPics` (auto-tape).

### The tape

- **API scrub**: every payload that carries duel pics (`/api/recent`,
  profile games, and the match summaries inside results already sent live
  are pre-tape by definition) passes through a scrub that nulls a hidden
  side's pic url and sets `taped: { A?: true, B?: true }` on the entry.
- **Static gate**: a middleware ahead of `express.static` on `/pics`
  returns 410 for hidden keys — defense in depth for direct links. (Pics
  are served immutable/365 d; anyone who already cached it keeps it — the
  tape stops *new* distribution. Accepted.)
- **Client**: a taped side renders the taped-frame treatment ("under
  review — the keepers were called") wherever canvases hang (recent feed
  thumbs, portfolio mini-frames). Untaping (dismissal) simply stops
  scrubbing — no client state.
- Dismissing a drawing flag removes the tape **iff** no other open drawing
  flag remains on that key; upholding keeps the tape permanently.

### Bans

`POST /api/keeper/ban { username, reason? }`:

- sets `banned: { at, by: keeperName, reason }`, revokes every token
  mapping to the user, sends `{ type: "banned", message }` on their live
  socket then closes it (the close handler already runs `game.disconnect` +
  `tourney.disconnect`, so queues/matches/rooms clean up exactly like a
  disconnect).
- `POST /api/login` for a banned user → 403 "Your brushes are with the
  keepers" (+ reason when set). `GET /api/me` → 403 (client drops the
  session with the same toast). WS `identify` → error + close.
- Leaderboards and user search exclude banned users. `profileFor` returns a
  `{ user: { username, banned: true } }` stub — the client shows a
  taped-over portfolio, no gallery, no stats. The recent feed and stored
  matches are untouched (history is ledger; offensive *art* is handled by
  tape, not by erasing opponents' records).
- MMR, matches, wins, trophies: untouched. `POST /api/keeper/unban`
  restores everything (sets `banned: null`).
- Banned users can re-register a fresh account (known limit, see
  non-goals).

### Keeper desk — API

All guarded: 403 unless `req` user has `keeper: true`.

- `GET /api/keeper/reports` → open reports (plus the 20 newest resolved),
  enriched with usernames, the match prompt, stored comment text when
  `context: "comment"`, pic references for `drawing` flags, and the
  target's current `banned` state.
- `GET /api/keeper/pic/:key` → streams the raw PNG even when taped
  (keepers see through tape; the public static gate stays closed).
- `POST /api/keeper/reports/:id { action: "dismiss" | "uphold" }` →
  status + `resolvedBy/At`, tape update per the rule above.
- `POST /api/keeper/ban` / `POST /api/keeper/unban` / `GET
  /api/keeper/banned` (list with reasons/dates).

### Keeper desk — UI

- `/api/me` (and login/register/`identified`) responses gain
  `keeper: true` **for the requesting user only** — public payloads
  (`publicUser`, profiles, leaderboards) never advertise who keeps.
- Lobby topbar shows a "Keeper's desk" chip when `user.keeper`; opens a new
  screen: open flags as cards (evidence inline — taped thumbs load via the
  keeper pic route; comment text quoted; note + ages), Dismiss / Uphold
  buttons, a Ban button with a reason prompt on the target, and a "banned
  artists" strip at the bottom with Unban. Plain `api()` calls + refetch
  after each action; no live WS needed.

### Player-facing flag UI

Tiny ghost flag buttons (🚩), one modal (`ReportModal`: context shown,
optional note, submit → toast "Flag handed to the keepers"):

- **RatingPanel**: flag per canvas (critics stare at both for a minute —
  the earliest place abuse is seen; works mid-match via the live-match
  accessor).
- **ResultsScreen**: flag per canvas; flag per critic comment line.
- **ProfileScreen**: flag per kept canvas on the gallery wall; one "flag
  this artist" (context `profile`) in the header.

### Module layout

- `server/moderation.js` (new): `createModeration({ store, now })` —
  report validation/creation, auto-tape/un-tape, resolve, ban/unban +
  token revocation, `isHidden(key)`, `scrubPics(matchLike)`, keeper
  guard, banned filters for profiles/leaderboards to import. Pure logic,
  no HTTP.
- `server.js`: routes + static gate + WS kick wiring, `KEEPERS` boot pass.
- `server/game.js`: `matchParticipants(matchId)` accessor (3 lines).
- `server/profiles.js`, leaderboard route: banned filter + pic scrub.
- Client: `ReportModal.jsx`, `KeeperDesk.jsx`, flag buttons in the three
  screens, taped-frame rendering, banned-profile + banned-session
  handling.

## Alternatives considered

1. **Reports only, no bans** (operator edits JSON by hand) — no teeth, and
   "ban" is half the request. Rejected.
2. **Chosen: red flags + auto-tape + keeper desk + human bans** — the
   automation is reversible (tape), the irreversible action (ban) needs a
   human, evidence is stored, everything testable as pure logic.
3. **Threshold auto-bans / reputation-weighted reports** — report mobs can
   silence artists, thresholds need tuning nobody will do on a self-hosted
   studio, and wrongful auto-bans are the worst failure mode available.
   Rejected: automation stops at hiding content.

## Testing

- `moderation.test.js` (new): full validation table (unknown target, self,
  long note, bad context/matchId combos, non-participant targets, live vs
  stored matches); dedupe 409 and open-cap 429; auto-tape at exactly 2
  distinct reporters (1 reporter × 2 flags ≠ tape); dismiss un-tapes only
  when no open sibling flag remains; uphold keeps tape; ban revokes all
  tokens + sets fields; unban restores; keeper guard; banned filters
  (search/leaderboards/profile stub); `scrubPics` shape.
- `store.test.js`: migration defaults (`reports`, `hiddenPics`, user
  fields); comments now persisted on `addMatch`.
- `game.test.js`: `matchParticipants` for live matches and null after
  cleanup.
- Live pass: `e2e-smoke.js` unchanged and green (moderation is additive);
  manual curl round-trip of report → tape → keeper resolve → ban → login
  403 documented in the plan's verification step (`KEEPERS=…` env).
- Full `npm test` green; `npm run build` clean.

## Risks

- **Report mobs**: two accounts can tape any canvas. Tape is reversible,
  invisible-to-MMR, and keeper-audited; the open-report cap bounds spam.
  Accepted for a studio this size.
- **Keeper bootstrap** is an env var — clunky but explicit, testable, and
  no privileged UI has to exist for appointment. Documented in README.
- **Cached pics** survive taping for users who already loaded them
  (immutable caching). Tape stops new distribution; accepted.
- **Comment persistence** grows stored matches slightly (≤ 3 × 240 chars
  per match, 200-match cap) — negligible.
