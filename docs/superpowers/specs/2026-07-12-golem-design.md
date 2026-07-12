# golem — write it a note

**Date:** 2026-07-12 · **Status:** approved for planning (autonomous session; decisions recorded below)

## Concept

In the legend, a golem wakes when you slip a written word into its mouth. golem
is a sticky-note board where every note is that slip of paper: write what you
want done, feed it to the golem, and an AI agent does it while everyone watches
the work unfold in the note's thread.

Built from scratch for this workspace. **Not** derived from any other project
here (per request: no other projects were read).

## Vocabulary

| Term | Meaning |
|---|---|
| workshop | a board (Trello-style), owned by a group of members |
| lane | a column on the board; user-defined, reorderable |
| slip | a sticky note; plain text a human wrote |
| fire / firing | feeding a slip to the golem → an AI run |
| firing log | the slip's thread: comments + AI progress, live |
| whisper | a comment posted while firing; injected into the run to steer it |
| cooled / cracked | run finished ok / failed |
| keeper | site admin (first account) |
| foreman / artisan / visitor | per-workshop roles |

## Goals

- Multi-user: signup/login, sessions, several concurrent users.
- Trello-like: workshops → lanes → slips; drag slips between lanes.
- AI executes notes: per-slip agent run with a file-artifact sandbox.
- Threads on progress: live firing log per slip (SSE), steerable mid-run.
- Permissions: per-workshop roles enforced server-side.
- Dope, fully custom look: kiln/clay workshop aesthetic — terracotta, cream
  paper slips, ember glow on firing slips. No CSS frameworks.

## Non-goals (v1)

- No per-run model picker (env-configured model), no file uploads, no shell or
  network tools for the agent, no mobile-first layout, no email, no OAuth.

## Approaches considered

1. **Zero-dependency Node + vanilla frontend + JSONL event store** ← chosen.
   No install/build step, boots anywhere, every pixel ownable, event log doubles
   as the realtime feed. Cost: hand-rolled routing/auth/drag-drop.
2. Express + React + Vite + SQLite: familiar, but adds install/build churn and
   a templated feel for no capability we need.
3. Next.js full-stack: heaviest, needs network installs, overkill.

## Architecture

```
golem/
  server.js            http entry: routing, static, SSE endpoint
  lib/store.js         append-only JSONL event log + in-memory state (replay on boot)
  lib/bus.js           event bus: store → subscribers (SSE fan-out)
  lib/auth.js          scrypt passphrase hashing, cookie sessions
  lib/perms.js         role checks (pure functions)
  lib/api.js           REST handlers
  runner/runner.js     run queue + agent loop + whisper injection
  runner/anthropic.js  real provider: raw fetch to /v1/messages, streaming SSE
  runner/mock.js       deterministic provider (tests, and when no API key)
  runner/toolbox.js    agent file tools, sandboxed to data/artifacts/<slipId>/
  public/              index.html, app js modules, styles.css (no build step)
  test/                node:test suites
  data/                events.jsonl + artifacts/ (gitignored)
```

Node ≥ 24, ESM, **zero npm dependencies** (node:http, node:crypto, node:test).

### Store: events all the way down

Every mutation is an event appended to `data/events.jsonl` and applied to
in-memory maps by pure reducers; boot = replay. The same events feed SSE, so
persistence and realtime are one code path. High-volume AI text deltas are
**SSE-only** (not persisted); consolidated text blocks, tool events, statuses,
and comments are persisted as `log.entry` events. No compaction in v1.

Event types: `user.created`, `session.created/.deleted`,
`workshop.created/.updated/.deleted`, `member.set/.removed`,
`lane.created/.updated/.deleted`, `slip.created/.updated/.moved/.deleted`,
`run.queued/.started/.finished`, `log.entry`. Ephemeral (SSE-only): `run.delta`.

### Data model (in-memory shapes)

- **user** { id, name (unique, 2–24 chars), passHash, salt, isKeeper, createdAt }
- **session** { token, userId, expiresAt } — 30-day sliding
- **workshop** { id, name, open (any user may join as artisan), createdBy, lanes: [laneId…] }
- **lane** { id, workshopId, title, slips: [slipId…] }
- **slip** { id, workshopId, laneId, text, hue (0–4 clay palette), authorId,
  runState: idle|queued|firing|cooled|cracked, runBy, artifacts: [name…] }
- **member** { workshopId, userId, role: foreman|artisan|visitor }
- **log entry** { id, slipId, ts, kind: comment|whisper|status|text|tool|result,
  authorId?, body }

### Permissions (enforced in lib/perms.js, server-side on every route)

| action | visitor | artisan | foreman | keeper |
|---|---|---|---|---|
| view board + logs, comment | ✓ | ✓ | ✓ | ✓ |
| create slips; edit/delete own slips; move any slip | | ✓ | ✓ | ✓ |
| fire any slip; cancel runs they started; whisper | | ✓ | ✓ | ✓ |
| edit/delete any slip; lanes CRUD; members; settings; cancel any run | | | ✓ | ✓ |
| delete workshop | | | ✓ | ✓ |
| see + manage every workshop | | | | ✓ |

Comments by visitors during a firing are ordinary comments; only artisan+
comments become whispers. First signup becomes keeper. Workshop creator becomes
its foreman. `open` workshops are joinable by any user (as artisan).

### API (JSON under /api, cookie auth, mutations require header `x-golem: 1`)

- `POST /api/signup` `{name, pass}` · `POST /api/login` · `POST /api/logout` · `GET /api/me`
- `GET /api/workshops` (mine + open + all for keeper) · `POST /api/workshops` `{name}`
- `GET/PATCH/DELETE /api/workshops/:id` (PATCH: name, open) · `POST /api/workshops/:id/join`
- `PUT /api/workshops/:id/members/:userName` `{role}` · `DELETE …/members/:userName`
- `POST /api/workshops/:id/lanes` `{title}` · `PATCH/DELETE /api/lanes/:id` (PATCH: title, index)
- `POST /api/workshops/:id/slips` `{laneId, text, hue}` ·
  `PATCH/DELETE /api/slips/:id` (PATCH: text, hue, laneId+index for moves)
- `POST /api/slips/:id/fire` · `POST /api/slips/:id/cancel`
- `POST /api/slips/:id/comments` `{text}` · `GET /api/slips/:id/log`
- `GET /api/slips/:id/artifacts/:name` (download)
- `GET /api/events` — SSE; server filters events to workshops the user can see;
  supports `Last-Event-ID` resume for persisted events.

Errors: `{error}` with 400/401/403/404/409. Login attempts rate-limited
(per-name + per-IP, small in-memory window).

### Runner

A FIFO queue, `GOLEM_CONCURRENCY` (default 2) concurrent firings. Provider
contract — one model call per step, loop lives in runner.js:

```js
provider.step({system, messages, tools, signal, onDelta}) →
  {text, toolUses: [{id, name, input}], stopReason}
```

Loop: build system prompt (workshop + lane names, slip text, house rules) →
step → persist text block → execute tool calls via toolbox → append
tool_results → **inject any queued whispers as a user message** → repeat until
`end_turn`, iteration cap 8, or cancel (AbortSignal). Finish → `cooled` with a
result entry, or `cracked` with the error. Slip stays in its lane; run state is
a badge (Trello-like organization stays the human's).

Tools (toolbox.js, all paths normalized + jailed to `data/artifacts/<slipId>/`,
1 MB/file, 20 files max): `write_file {path, content}`, `read_file {path}`,
`list_files {}`. Artifacts appear on the slip and download via the API.

Providers: **anthropic.js** — raw `fetch` to `https://api.anthropic.com/v1/messages`,
headers `x-api-key` + `anthropic-version: 2023-06-01`, `stream: true`, parse SSE
(`content_block_delta` → onDelta, assemble `tool_use` blocks, read
`stop_reason` from `message_delta`), model `GOLEM_MODEL` (default
`claude-sonnet-5`), `max_tokens` 8192. **mock.js** — scripted steps (status
text, one `write_file`, final summary; a "fail" trigger word → error) so the
full product works offline and in tests. Selection: `ANTHROPIC_API_KEY` present
→ anthropic, else mock (`GOLEM_PROVIDER` overrides).

### Frontend (public/, no build)

Vanilla ESM modules; hand-rolled SPA with three views: **gate** (login/signup),
**hall** (workshop grid + create/join), **workshop** (the board). Board: lanes
in a horizontal row, slips as paper cards with slight rotation jitter and 5 clay
hues; pointer-event drag & drop with optimistic moves; "feed to the golem"
action on each slip; firing slips get an ember glow + progress shimmer. Slip
click → right-side firing-log panel: comments/whispers composer, AI text
streaming in, tool chips, artifact list. Members/settings drawer for foremen.
SSE client with auto-reconnect. Aesthetic executed with the frontend-design
skill: kiln/clay palette (terracotta, ochre, cream, char, ember accent), stamped
display type, paper texture — system font stack, no external requests.

### Security

- scrypt (N=16384, r=8, p=1, 16-byte salt) via node:crypto, timingSafeEqual.
- Session token: 32 random bytes, httpOnly + SameSite=Lax cookie; CSRF
  belt-and-braces via required custom header on mutations.
- All authz server-side; SSE feed filtered per user; artifact paths jailed;
  body size caps; HTML-escape everything rendered (no innerHTML with user text).

### Testing (node:test, TDD)

- Unit: store reducers + replay, perms matrix (table-driven), toolbox jail
  (traversal attempts), mock-provider agent loop incl. whisper injection +
  cancel, SSE frame parser for anthropic provider (fixture-based, no network).
- Integration: boot server on port 0 → real HTTP: signup/login/session flow,
  workshop+membership lifecycle, every perms denial (403s), slip CRUD + moves,
  fire with mock provider → log entries + artifacts + cooled state, whisper
  mid-run reflected in output, SSE stream receives board + log events.
- `npm test` = `node --test test/`.

## Risks

- Anthropic streaming parse drift → fixture tests + tolerant parser (ignore
  unknown event types).
- Event log growth → fine for v1 scale; compaction is a noted follow-up.
- Drag & drop edge cases → keep DnD math tiny (index-based, server is truth).

## Follow-ups (explicitly out of v1)

Model picker per workshop, artifact uploads as run inputs, event-log
compaction, keeper analytics, mobile layout.
