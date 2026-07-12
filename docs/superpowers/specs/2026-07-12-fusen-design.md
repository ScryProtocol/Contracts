# fusen 付箋 — sticky notes that do themselves

*2026-07-12 · designed autonomously by Claude (user request: "sticky note app, put a note and AI will do it, like Trello, use dojo so a company can make a dojo for their company, let users see threads on progress, make it dope"). User was not available mid-run; every decision below is flagged so it can be vetoed later.*

## What it is

A Trello-style board of sticky notes where the notes **do themselves**. You slap a note on the board ("draft the Q3 pricing memo", "add retry logic to the sync script"); a Claude agent picks it up, works it in a board-scoped workspace, and narrates progress into a per-note thread you can open like a Trello card. Each board is backed by a **dojo** — the company's knowledge graph — so agents look up *how this company does things* before doing them, and can leave the graph better afterward.

The note travels: **inbox → doing → review → done**. The human's job shrinks to writing notes and stamping results.

## Decisions made on the user's behalf

| # | Decision | Choice | Why |
|---|----------|--------|-----|
| 1 | Name | **fusen** (付箋, "sticky note") | Sits next to dojo (道場) in the same naming family; short; dope |
| 2 | Stack | Zero-dependency Node 24 server + vanilla JS/CSS frontend, no build step | Matches dojo's zero-dep ethos; `node server.js` runs anywhere claude CLI is |
| 3 | Agent engine | Spawn `claude -p … --output-format stream-json --verbose` per note | Uses the machine's existing claude auth/config; no SDK dep, no API key wiring |
| 4 | Threads | Append-only JSONL per note; replies resume the same claude session via `--resume <session-id>` | Real continuity: talking in a thread talks to the same agent |
| 5 | Default autonomy | `chill` (acceptEdits + tool allowlist, cwd-confined) with a per-board `beast` toggle (`--dangerously-skip-permissions`) | Safe default; the beast switch is loud and labeled |
| 6 | Auto-start | ON per board: new notes start as concurrency slots free (default 2/board) | "Put a note and AI will do it" — no extra click |
| 7 | Persistence | JSON files + JSONL threads under `fusen/data/` | Zero-dep, git-friendly, crash-tolerant |
| 8 | Multi-tenancy | Boards, each with its own `dojoRoot`, workspace dir, autonomy, model | "A company makes a dojo for their company" = one board per company/team pointed at their graph |

## Approaches considered

- **A. Zero-dep Node + vanilla frontend + claude CLI spawn** — *chosen.* No build, no install, portable, rides local claude auth. Costs: hand-rolled UI plumbing.
- **B. Vite/React frontend + Anthropic Agent SDK backend** — richer components and typed events, but adds a build step, node_modules, and API-key management; heavier than the product wants to feel.
- **C. Extend `dojo serve` with a task UI** — cute (one server), but couples task orchestration into a knowledge tool and touches `dojo/` while another session is actively working on it. Rejected.

## Architecture

One Node process, four files plus static assets:

```
fusen/
  server.js      http server: static + REST routes + SSE endpoint
  store.js       state, JSON/JSONL persistence (atomic tmp+rename), event bus
  runner.js      queue, dojo preflight, claude spawn, stream-json parser, resume
  fake-claude.js stub agent emitting canned stream-json (tests + no-claude demo)
  public/        index.html · app.js · styles.css   (vanilla, no build)
  data/          boards.json · threads/<noteId>.jsonl        (gitignored)
  workspaces/    <boardId>/  — agent cwd per board           (gitignored)
```

Flow: `POST /api/…` mutates store → store persists + emits → SSE fans out → all clients re-render the affected note/board. The runner subscribes to the same store: note enters `doing` → preflight `dojo plan --json` (posted to the thread as a 道 event) → spawn claude → each NDJSON line becomes a thread event → `result` line closes the run → note moves to `review`.

## Data model

```js
board: { id, name, dojoRoot, autonomy: "chill"|"beast", model: string|null,
         autoStart: bool, maxAgents: int, createdAt }
note:  { id, boardId, text, color, status: "inbox"|"doing"|"review"|"done",
         stuck: bool, order, createdAt, startedAt, endedAt,
         sessionId, costUsd, durationMs, queuedReplies: [string] }
event (JSONL line): { id, noteId, ts, kind, ...payload }
  kinds: note (the original text) · status (column moves) · dojo (preflight pick
  + alternatives) · agent_text · tool ({name, detail}) · result ({text, costUsd,
  durationMs, isError}) · files ({touched:[…]}) · user_reply · error · system
```

`stuck` is a flag, not a column: a failed note stays in **doing** wearing red tape, with a retry button. Notes are locked against dragging while an agent runs.

## API

```
GET    /api/boards                     boards + notes (bootstrap)
POST   /api/boards                     {name, dojoRoot?, autonomy?, model?}
PATCH  /api/boards/:id                 settings
POST   /api/boards/:id/notes           {text, color?} → may auto-start
PATCH  /api/notes/:id                  {status?, order?, color?, text?}  (drag = status+order)
POST   /api/notes/:id/start            inbox → queue/doing
POST   /api/notes/:id/retry            stuck → re-run (fresh session)
POST   /api/notes/:id/reply            {text} → resume session (or queue if running)
DELETE /api/notes/:id
GET    /api/notes/:id/thread           all events
GET    /api/events?board=:id           SSE stream
GET    /api/dojo/stats?board=:id       proxies `dojo stats --json` under the board's DOJO_HOME
POST   /api/boards/:id/dojo/follow     {handle} → `dojo follow @handle` under the board's DOJO_HOME
```

Server binds `127.0.0.1` (overridable). No auth — local, single user. Note text is never shell-interpolated; all spawns use argv arrays.

## Agent runner

Start (inbox→doing, FIFO, `maxAgents` per board, global cap 4):

1. **Dojo preflight** — `dojo plan "<note text>" --json` with `DOJO_HOME=<board.dojoRoot>`, 8s budget, non-fatal. Post a `dojo` event: the pick, action, and alternatives.
2. **Spawn**:
   - argv: `claude -p <prompt> --output-format stream-json --verbose`
   - `--model <board.model>` only if set (else machine default)
   - autonomy `chill`: `--permission-mode acceptEdits --allowedTools "Read Edit Write Glob Grep WebFetch WebSearch TodoWrite Bash(dojo *)"`
   - autonomy `beast`: `--dangerously-skip-permissions`
   - cwd `fusen/workspaces/<boardId>/` (created on demand); env `DOJO_HOME=<board.dojoRoot>`
   - `--append-system-prompt`: the fusen briefing — you are executing a sticky note on board *X*; deliverables are files in your cwd; this company's dojo is on PATH under `DOJO_HOME` — `dojo search` before you guess, `dojo learn <uri>` to go deep, `dojo capture` what you find wrong; relevant nodes from preflight: *(plan pick + alternatives)*; end with a short plain-language summary of what you did and where it landed.
   - prompt: the note text (+ board name for context).
3. **Stream parse** (NDJSON per line): `system:init` → store `session_id`; `assistant` message content: text blocks → `agent_text` events, `tool_use` blocks → `tool` events (name + one-line detail from input); `result` → `result` event (final text, `total_cost_usd`, duration, `is_error`).
4. **Close**: exit 0 + result → post `files` event (workspace files with mtime > startedAt), note → `review` with cost/duration. Nonzero exit / parse-dead stream / `is_error` → `error` event, note stays `doing` with `stuck: true`.
5. **Replies**: `POST reply` while idle → `claude --resume <sessionId> -p <reply>` (same flags, same parser, appends to the same thread; note returns to `doing` during the run, then `review`). While running → post `user_reply` event flagged *queued*, drain FIFO through `--resume` when the run ends. Replies to a `done` note re-open it to `review` after the resumed run.
6. **Boot recovery**: any note found in `doing` at server start gets an `error` event ("server restarted mid-run"), `stuck: true`.

`FUSEN_FAKE_AGENT=1` (or claude missing from PATH) swaps the spawn for `node fake-claude.js`, which replays a canned stream-json script — deterministic tests, token-free demos.

## Dojo integration (the company story)

- A board's `dojoRoot` defaults to this workspace's graph (`<repo>/dojo/nodes`). A company points it anywhere — typically a dedicated dir like `fusen/dojos/acme/nodes`.
- **Follow**: board settings takes `@acme` → server runs `dojo follow @acme` with the board's `DOJO_HOME` (dir created if missing; if dojo refuses an empty root, surface its stderr verbatim in the settings UI — dojo's own errors are instructive).
- Every agent run gets `DOJO_HOME` + the briefing, so lookups hit *that company's* graph: the acme board answers "how do we write a memo" the acme way.
- The board header wears a 道 badge: node/ecosystem counts from `dojo stats --json`; the thread's preflight event shows users *which* knowledge the agent consulted — dojo is visible, not just plumbing.
- Agents may `dojo capture` corrections (allowlisted even in chill mode), so company graphs improve through use — dojo's whole loop, but per company.

## Frontend — art direction: "fresh desk"

Warm paper desk (subtle dot grid), five pastel sticky colors (butter, blush, mint, sky, lilac), each note rotated ±2° (seeded by id) with a washi-tape strip and a paper-curl shadow. Bold rounded display type for headers (system stack; no webfonts — fully offline), marker-weight note text. It should read as *stationery, alive*.

- **Composer**: one fat input at the top — "stick it." Enter drops the note onto inbox with a paper-fall animation. `N` focuses it.
- **Columns**: inbox / doing / review / done with hand-drawn-style headers and counts. Drag-drop between columns (pointer events, no lib). Inbox→doing starts a run; dragging a running note wiggle-refuses; anything→done stamps.
- **Doing**: the sticky wobbles gently and wears a live one-line ticker of the latest thread event ("⚙ Read(sync.js)…") — the board itself shows what every agent is doing right now.
- **Review**: red "review me" edge tab + result peek line + cost chip ($0.0x · 42s).
- **Done**: a red 済 hanko stamp slams on (scale+rotate keyframe). Satisfying is a feature.
- **Stuck**: red tape across the note + retry button.
- **Thread modal**: click a note → paper card expands to a chat-style timeline (original note, 道 consult, agent text, tool chips, files-touched, result block, errors), reply box at the bottom ("talk to the worker"), meta footer (model · session · cost · duration). Live-updates over SSE while the agent cooks.
- **Board chrome**: board tabs + new board, settings drawer (name, dojo root, follow @handle, autonomy switch with loud beast warning, model, max agents, auto-start), 道 stats badge.

## Error handling

- claude missing → runner falls back to fake agent and posts a `system` event saying so.
- Malformed NDJSON lines are skipped, never fatal; a stream that dies without `result` → stuck + error event.
- All file writes are tmp+rename atomic; threads are append-only.
- SSE: EventSource auto-reconnects; clients refetch board state on `open`.
- `dojo` CLI absent/erroring → preflight skipped with a `system` event; agent still runs.

## Testing

- `node --test` (built-in) for: store round-trip + atomic write, stream-parser against fixture NDJSON (happy path, error path, garbage lines), queue/concurrency logic.
- `smoke.sh` e2e: boot on an ephemeral port with `FUSEN_FAKE_AGENT=1` → API CRUD → note runs → assert thread events + `review` transition + SSE frames received + reply-queue drain.
- One **real** claude run at implementation time (trivial note, default model) to prove flag/parse integration, including that `Bash(dojo *)` allowlisting actually lets the agent call dojo in chill mode (if the glob syntax misbehaves, fix to the working syntax and note it).

## Out of scope (v1, deliberately)

Multi-user/auth, websockets, checklists, attachments, due dates, Trello import/export, mobile layout, dark mode, per-note model overrides, multi-repo `--add-dir` grants, canceling a running agent mid-flight (kill support is a fast follow; v1 ships stop-at-boundary only).

## Self-review

Checked for placeholders (none — the two implementation-time verifications, allowlist glob syntax and follow-into-empty-root, have defined fallbacks), internal consistency (column enum vs `stuck` flag reconciled; reply semantics defined for all three note states), scope (one app, one plan), ambiguity (defaults quantified: 2 agents/board, cap 4, 8s preflight budget).
