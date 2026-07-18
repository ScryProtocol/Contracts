# Sticky AI — live runs: hook up API + subscription, no other apps

**Date:** 2026-07-18
**Request:** "check sticky-ai. make simple to start. no other apps, hook up api/subs. prod ready. make it dope."
**Mode:** autonomous session — design decisions documented here instead of asked interactively (same convention as the 2026-07-17 ship-pass spec).

## Current state (verified)

- The 2026-07-17 ship-pass plan is fully executed and committed in `sticky-ai` (6 commits, clean tree, `.git` 780K). Baseline re-verified today: `npm run check` green, 8/8 server tests.
- Every AI run in the app is a browser-side `setTimeout` simulation. `state.runtime.simulation` is always `true`; the Runtime modal says "No provider request leaves this browser yet."
- This host has the `claude` CLI v2.1.214 installed and logged in (`~/.claude/.credentials.json` present, `apiKeySource: "none"` → subscription billing). No `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` in the environment.
- Verified by live probe: `claude -p --output-format stream-json --include-partial-messages --verbose --tools "" --no-session-persistence` streams wrapped Messages-API events (`message_start` with resolved model ID, `content_block_delta` with `thinking_delta`/`text_delta`, `message_delta` with `stop_reason` + usage) and a final `{"type":"result", ...}` line carrying `total_cost_usd`, duration, usage, and `is_error`. `--tools ""` disables all tools. The init line reports `apiKeySource`, distinguishing subscription login from API-key auth.
- Model catalog in `src/data.js` (`claude-opus-4-8`, `claude-sonnet-5`, `claude-haiku-4-5`, `claude-fable-5`) verified against current model IDs — all real and active.

## What the request means

- **"hook up api/subs"** — make runs real through the two Anthropic billing paths: **API** (`ANTHROPIC_API_KEY`, metered Console billing) and **subs** (the operator's own local Claude Code login — Pro/Max plan). These are exactly the two connection modes the app's UI already models (`connection: "api" | "subscription"`).
- **"no other apps"** — no companion processes or services: no Codex App Server bridge, no Postgres, no separate worker daemons. One app, one process. Also: don't touch the other apps in this monorepo.
- **"make simple to start"** — `npm ci && npm start` stays the entire start path. Zero credentials still gives the full simulated demo; credentials light live mode up without any extra installs.
- **"prod ready"** — durable run log, resumable streams, auth option, caps/timeouts, tests, Docker/CI still green, truthful health states.
- **"make it dope"** — the signature moment: drop a note on an Auto AI list (or ask Patch in the composer) and watch a **real Claude** write the deliverable onto the sticky note live, token by token, ending in the existing handoff + confetti.

## Approaches considered

- **A. In-process live runtime, dependency-free (chosen).** Extend `server.mjs` with a small `/v1` runs API (create, snapshot, SSE events, cancel, connections). Two runners: a `claude` CLI spawn (subscription **or** whatever auth the CLI holds) and a raw-fetch Anthropic Messages adapter (API key). Append-only JSONL event log on disk. Frontend flips from timers to server events when live is available and enabled. Zero new npm dependencies.
- **B. Agent SDK worker (`@anthropic-ai/claude-agent-sdk`).** Richer sessions/tools, but adds a heavyweight dependency, duplicates what the local CLI already provides, and v1 does not need sandboxed tool execution. Rejected.
- **C. PLAN.md Milestone 1/2 as written (TypeScript server + Postgres + outbox + two provider adapters).** The full product spine. Rejected: "no other apps" excludes Postgres; the scope is weeks, not a ship pass. The chosen design deliberately implements the same event protocol in miniature so Milestone 1 can later replace the storage layer without changing the UI contract.

**On the official SDK:** the claude-api guidance prefers `@anthropic-ai/sdk` for JS projects. This repo's documented architecture ("production server has zero npm dependencies" — README, enforced by the previous plan's global constraints) takes precedence, and the subscription path is a CLI spawn either way. The API adapter therefore uses raw `fetch` against the documented SSE wire format, with a test seam (`ANTHROPIC_BASE_URL`) and a recorded-fixture parser test. Documented deviation, not an accident.

## Design

### 1. Server: `/v1` runtime API (inside the existing dependency-free server)

`createAppServer` gains a runtime router consulted **before** the static GET/HEAD gate, scoped to `/v1/`:

| Route | Method | Purpose |
| --- | --- | --- |
| `/v1/connections` | GET | Availability + health per provider path. Booleans and labels only — never secrets. Shape: `{ simulation_default, runtime_protected, providers: { anthropic: { api: { state }, subscription: { state, version } } , openai: { api: { state: "unconfigured" }, subscription: { state: "requires_companion" } } } }` with `state ∈ unconfigured | configured | error`. |
| `/v1/runs` | POST | Create + start a run. Body: `{ noteId, agentId, title, instruction, context, providerId, connection, model, idempotencyKey }`. Returns `{ runId, status }`. Duplicate `idempotencyKey` returns the existing run. |
| `/v1/runs/:id` | GET | Snapshot: `{ runId, status, lastSeq, agent, output, usage, error }` — enough to rebuild note state after a refresh. |
| `/v1/runs/:id/events` | GET | SSE stream of the run's events. Honors `Last-Event-ID` header (and `?lastEventId=`) for gapless resume; `id:` is the event `seq`. Replays from the log, then live-tails. |
| `/v1/runs/:id/cancel` | POST | Cancels a queued/working run (kills the child / aborts the fetch). |

Rules:
- JSON body limit 256 KB; instruction+context capped at 32 KB; 405 with `Allow` on wrong methods; 404 JSON on unknown ids; run ids match `^run-[a-z0-9]+$` (server-generated only).
- **Auth:** if `STICKY_RUNTIME_TOKEN` is set, every `/v1` route except `GET /v1/connections` requires `Authorization: Bearer <token>` (SSE may pass `?access_token=` since `EventSource` cannot set headers; the logger only records pathnames, never query strings). If unset (personal default), the runtime is open and `/v1/connections` reports `runtime_protected: false` so the UI can say so. Health probes (`/healthz`, `/readyz`) unchanged.
- **Caps:** concurrent live runs `STICKY_MAX_CONCURRENT_RUNS` (default 2) — excess runs sit in `queued` (a real state the UI already renders) and start FIFO as slots free; per-run timeout `STICKY_RUN_TIMEOUT_MS` (default 300 000) → `run.failed` with code `timeout`; output cap `STICKY_MAX_OUTPUT_TOKENS` (default 16 000, deliberately below the streaming-default guidance as a cost bound for board-sized deliverables).

### 2. Event log (`lib/store.mjs`)

- Append-only JSONL, one file per run: `$STICKY_DATA_DIR/runs/<runId>.jsonl` (default `<app>/data`, git-ignored; a Docker volume in compose). Each line: `{ seq, at, type, data }`, `seq` strictly monotonic from 1.
- Idempotent append by `(runId, seq)`; replay reads the file; an in-memory tail map fans events out to SSE subscribers (single process — no cross-process bus needed, matching "no other apps").
- An `index.jsonl` records `{ runId, noteId, status, createdAt, completedAt }` per terminal transition for pruning and snapshots; retention keeps the newest `STICKY_MAX_RUNS` (default 200) run files, pruned at create time.
- Crash-safe: writes are `appendFileSync` on one open handle per active run; a run found in the log without a terminal event at boot is marked `failed { code: "server_restart" }` on first access (v1 does not resume provider streams across process restarts — honest failure + one-click Retry instead).

### 3. Normalized run events (subset of PLAN.md's protocol, same names)

`run.accepted` (noteId, agentId, provider, connection, requestedModel) → `run.claimed` (runner) → `run.status_changed` (working) → `model.started` (resolvedModel — from `message_start`) → `model.output_delta` (text chunks, batched ≥ 150 ms) → `model.usage_reported` (inputTokens, outputTokens, cachedTokens) → `handoff.committed` (outcome, artifactName, content, usage, durationMs, estimatedCost, billing) — or `run.failed` (code, title, detail) / `run.cancelled`. Terminal events are exactly one of the last three. The browser consumes only these; provider payloads never reach it.

### 4. Runners (`lib/runners/`)

Common contract: `start(run, emit, signal)` — emits normalized events, resolves on terminal; must honor `AbortSignal` for cancel/timeout.

- **`claude-cli.mjs` — the "subs" path.** Spawns the host's `claude` binary: `claude -p --output-format stream-json --include-partial-messages --verbose --model <id> --tools "" --no-session-persistence --setting-sources "" --system-prompt <sticky persona>`, prompt written to stdin (never argv), `cwd` = a per-run empty directory under the data dir. Parses NDJSON: `system/init` → billing mode from `apiKeySource` (`"none"` → `subscription`, else `api` — reported truthfully in the handoff); `stream_event` → `message_start` (resolved model), `text_delta` (output deltas; `thinking_delta` only flips a "Thinking…" label), `message_delta` (usage); `result` → success (`total_cost_usd`, duration) or failure (`is_error`, `subtype`). Availability = binary on PATH + credentials file or `CLAUDE_CODE_OAUTH_TOKEN`/`ANTHROPIC_API_KEY`; reported `configured`, not "healthy", until a run proves it (PLAN.md: a toggle is not health).
- **`anthropic-api.mjs` — the "api" path.** Raw `fetch` POST `${ANTHROPIC_BASE_URL||https://api.anthropic.com}/v1/messages`, headers `x-api-key`, `anthropic-version: 2023-06-01`, `stream: true`. Body: user-selected catalog model (server default `claude-opus-4-8` when unspecified), `max_tokens` from the output cap, system = sticky persona, one user turn (note title/desc/checklist + standing instruction). `thinking: {type:"adaptive"}` for `claude-opus-4-8`/`claude-sonnet-5`; omitted for `claude-haiku-4-5` (pre-4.6 semantics) and `claude-fable-5` (always on). Parses SSE: `message_start` → resolved model, `content_block_delta`/`text_delta` → output, `message_delta` → usage + `stop_reason`. `stop_reason: "refusal"` → `run.failed { code: "refusal" }` — **no silent model fallback**, deliberately: the app's core principle is visible provider truth; the failed card offers Retry/edit instead. HTTP 401/403/429/529 map to stable codes (`auth`, `quota`, `overloaded`); 429/529 retried once with backoff, then failed.
- **`mock.mjs`.** Deterministic scripted runner driving the full event protocol (PLAN.md Milestone 1's "mock adapter" idea): configurable script, used by every server test and the Playwright drive; selected via `STICKY_RUNNER=mock` (also forces `connections` to report both paths `configured`).
- **`index.mjs`** — detection + selection: run request's `connection` picks the runner (`subscription` → claude-cli, `api` → anthropic-api); a run for an unavailable path fails fast with `code: "unconfigured"`.
- **Cost estimate:** API-mode `estimatedCost` computed from a small static rate table (opus-4-8 $5/$25, sonnet-5 $3/$15, haiku-4.5 $1/$5, fable-5 $10/$50 per MTok, labeled "estimate", dated in a comment). Subscription mode: `estimatedCost: null`, billing shown as "Included in Claude plan". CLI-with-API-key runs use the CLI's own `total_cost_usd`.

### 5. Frontend (`src/live.js` + `App.jsx` wiring)

- **`live.js`** (new module, plain ESM): `fetchConnections()`, `createRun(payload)`, `openRunStream(runId, lastSeq, handlers)` (EventSource wrapper with resume + backoff reconnect), `fetchRunSnapshot(runId)`, `cancelRun(runId)`, and `applyRunEvent(agentDraft, event)` — a pure reducer from normalized events to the existing `note.agent` shape (status, progress heuristic: accepted 6 % → claimed 12 % → model.started 25 % → +Δchars up to 90 % → terminal 100 %; label from event; `liveOutput` accumulated draft; usage; handoff). Pure reducer = unit-testable without a DOM.
- **Opt-in, not surprise billing:** on load and when the Runtime modal opens, the app fetches `/v1/connections` into React state (`live`). The modal's preview banner upgrades from "Interactive simulation" to "Live runtime available" when a path is `configured`, with a **"Use live runs"** master toggle that sets the persisted `runtime.simulation = false` (flipping the existing flag through a real control for the first time). Default remains simulation. If a runtime token protects the server, the modal accepts it and stores it in a **separate** localStorage key — never inside board state, so workspace export/import can't leak it (PLAN.md: exports never contain secrets).
- **Run creation:** one helper `startLiveRun(note, { agentId, instruction, source, column })` builds the payload (note title/desc/checklist, standing instruction, agent persona) and seeds `note.agent = { status: "queued", simulation: false, runId, providerId: "anthropic", connection, model, ... }`. Used by both entry points when `runtime.simulation === false` **and** anthropic is enabled **and** the selected connection path is configured; otherwise the existing simulated paths run unchanged:
  - **Composer (`runPrompt`)** — live mode sends the free-text ask as one run on one new note (the keyword-template multi-note choreography stays simulation-only).
  - **Auto AI lists (`startAutoListRun`)** — live mode replaces the staged playbook with the real run; on `handoff.committed` the note moves to the configured destination, and the existing `destination.id === "done"` → `celebrate()` fires on real deliveries.
- **Event application:** a `useEffect` owns one EventSource per active live run (keyed by `runId`), applying `applyRunEvent` via `updateNote`. `model.output_delta` streams into a live-draft block rendered inside `AgentRunDetail` when `simulation === false && status === "working"` (new `.live-draft` CSS block in the existing design language — monospace-free, paper-toned, blinking caret; the one new visual, same spirit as the confetti addition). `handoff.committed` attaches the deliverable as a markdown attachment (existing data-URL pattern), fills the handoff card (real usage, duration, billing mode, estimated cost or "Included in Claude plan"), pushes the thread event, and bumps `comments`.
- **Refresh-proof:** on app load, any note with `agent.simulation === false` and non-terminal status triggers `fetchRunSnapshot` + resubscribe from `lastSeq`; a 404 (pruned/lost run) marks it `failed { code: "run_not_found" }` with Retry. Stop button calls `cancelRun` for live runs. Retry queues a fresh run with `retryOfRunId`.
- **Truthful chrome:** `RunRuntime` already hides the "Simulated" chip when `simulation === false` — live runs get that for free. The `connectionLabel` for anthropic subscription becomes "Claude plan · local login". `normalizeConnection` allows `subscription` for anthropic (dropping the hard-coded api-only rule); the Runtime modal's Claude-plan button enables when the server reports the path configured, with honest copy: self-hosted instances use *your* local Claude Code login; hosted multi-tenant products still require Anthropic approval (the existing policy note stays for that case). OpenAI rows stay simulation with the existing Codex-companion copy ("no other apps" — out of scope).
- **One source of truth for "live":** a derived `effectiveLive = runtime.simulation === false && runtime.providers.anthropic.enabled && <selected path configured on the server>`. Both run routing **and** the pulse/composer labels use `effectiveLive` — so the chrome can never claim "Live" while runs would actually fall back to simulation (toggle on but path unconfigured shows "Simulation · live unavailable"-style truth, and each run's own `simulation` flag remains the per-run authority).

### 6. Docker / compose / CI

- Dockerfile: create `/data` owned by the app user; `ENV STICKY_DATA_DIR=/data`. Image stays CLI-less — subscription path reports `unconfigured` in containers (truthful); API path works via env.
- compose: named volume for `/data`, `ANTHROPIC_API_KEY`/`STICKY_RUNTIME_TOKEN` passthrough (empty default), still read-only rootfs + dropped caps.
- CI container smoke extends: assert `/v1/connections` returns 200 with both anthropic paths `unconfigured` (no secrets in CI) and that POST `/v1/runs` without a configured path fails cleanly (`unconfigured`), proving the API surface boots in the shipped image.

### 7. README

Start path unchanged. New "Go live" section: the two paths (`ANTHROPIC_API_KEY=… npm start` → metered API; a logged-in Claude Code on the same machine → subscription), the Runtime-modal toggle, `STICKY_RUNTIME_TOKEN` recommendation for non-loopback deploys, env reference table, and an updated Honest boundary (demo by default; live runs are a self-hosted, single-workspace feature; OpenAI remains simulated).

## Testing

- **Unit (node:test):** store append/replay/idempotency/monotonic-seq/prune; runner selection/detection; CLI NDJSON parser against recorded fixture lines (from today's probe); API SSE parser against a scripted local HTTP fixture server via `ANTHROPIC_BASE_URL`; cost table math; `applyRunEvent` reducer (node:test, no DOM).
- **Integration (node:test, `STICKY_RUNNER=mock`):** POST run → SSE consume full protocol; `Last-Event-ID` resume mid-stream loses nothing; snapshot matches log; cancel kills; concurrency cap queues then claims FIFO; token auth on/off matrix; `/v1/connections` shape + no-secret assertion; 405/404/limits.
- **Playwright (mock runner):** flip live toggle → composer ask → note streams live draft → handoff + confetti; mid-run reload resumes to completion; runs panel shows live chip-less runtime; zero console errors.
- **Real-provider smokes (env-gated, run in final verification):** `STICKY_LIVE_SMOKE=1` — one tiny real subscription run through the full stack on this host (the CLI is logged in); API-mode smoke only if a key is present (else skipped).
- **Ship checks:** `npm run check` green; Docker build + container smoke incl. `/v1/connections`; fresh-clone `npm ci && npm start` → healthz + connections; screenshots (board, runtime modal live state, live run streaming, handoff) with zero console errors.

## Out of scope (v1)

OpenAI live execution (needs the Codex companion app — excluded by "no other apps"), live tool use / approval envelopes (live runs are text-deliverable only; approvals remain showcased in simulation), multi-turn continuation and `needs_info` on live runs, cross-restart provider-stream resume (restart → honest `failed` + Retry), Postgres/multi-process fan-out, workspace auth/RBAC beyond the runtime token, cost budgets/quotas.
