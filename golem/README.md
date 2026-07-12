# golem — write it a note

In the legend, a golem wakes when you slip a written word into its mouth.
golem is a sticky-note board where every note is that slip of paper: write
what you want done, **feed it to the golem**, and an AI agent does the work
while everyone watches it happen live in the note's thread.

Zero dependencies. No build step. One `node` process.

```bash
npm start        # golem awake on http://localhost:4808
npm test         # node:test — store, perms, runner, providers, http, sse
```

Without an `ANTHROPIC_API_KEY` the golem runs on a deterministic **mock
provider** — the whole product works offline (runs finish instantly with a
small artifact), which is also what the tests use. With a key set, slips are
executed by Claude via the streaming Messages API.

## how it works

- **workshops** are Trello-style boards with **lanes** you can rename,
  reorder, and add to. **Slips** are paper sticky notes — five papers,
  drag them anywhere. Every workshop hangs on its own mesh-gradient wall.
- **fire** a slip (feed it to the golem) and it queues into the kiln. The
  agent gets three jailed file tools (`write_file`, `read_file`,
  `list_files`) scoped to that slip's artifact shelf, plus the note itself.
- the **firing log** is the slip's thread: human comments, the golem's
  progress, tool calls, and the result, streamed live over SSE. While a slip
  fires, a **kiln window** on the card itself ticks the same stream across
  the board, so everyone sees the golem's hand without opening the thread.
  Comments posted by artisans *while the slip is firing* become
  **whispers** — they're injected into the run to steer it mid-flight.
- runs end **cooled** (done) or **cracked** (failed / pulled from the kiln).
  Artifacts download straight off the slip.

## people and permissions

| role | can |
|---|---|
| **visitor** | see the board and logs, comment |
| **artisan** | + write/edit own slips, move any slip, fire, whisper, cancel own runs |
| **foreman** | + edit anything, manage lanes/members/settings, cancel any run, delete the workshop |
| **keeper** | first account; foreman everywhere |

Workshops are private to their members; a foreman can flip a workshop
**open**, which lists it in every user's hall to join as artisan.

## configuration

| env | default | meaning |
|---|---|---|
| `GOLEM_PORT` | `4808` | http port |
| `GOLEM_DATA` | `golem/data` | event log + artifacts live here |
| `GOLEM_PROVIDER` | `auto` | `anthropic` \| `mock` \| `auto` (anthropic iff key set) |
| `ANTHROPIC_API_KEY` | — | enables the real golem |
| `GOLEM_MODEL` | `claude-sonnet-5` | model for firings |
| `GOLEM_CONCURRENCY` | `2` | simultaneous firings |

## design notes

- **Event-sourced store** (`lib/store.js`): every mutation is a JSONL event
  appended to `data/events.jsonl` and folded into in-memory maps; boot is a
  replay. The same event stream feeds the SSE fan-out, so persistence and
  realtime are one code path. (High-volume token deltas are SSE-only.)
- **Provider contract** (`runner/`): one streaming model call per `step()`;
  the agent loop, whisper injection, and cancellation live in `runner.js`,
  so the anthropic and mock providers stay interchangeable.
- **Authorization** (`lib/perms.js`): a pure function over state, checked
  server-side on every route and per-client on every SSE event.
- **Auth**: scrypt passphrases, hashed session tokens, httpOnly SameSite=Lax
  cookie, an `x-golem` header on mutations, login rate limiting.
- **Frontend** (`public/`): hand-rolled ES modules, no framework. The paper
  wall: true sticky notes (solid paper, glue strips, corner curls, hashed
  tilt) on vivid mesh-gradient walls, tracing-paper lanes titled on strips
  of masking tape, rubber-stamped `cooled`/`cracked`, and a kiln window with
  a molten ring and charring edges around whatever the golem is currently
  working on — its thread ticking by live on the card. A run that cools
  pops paper confetti. Type is Patrick Hand (vendored woff2, OFL) for
  anything written by hand; mono stamp caps for everything stamped.

Spec: `docs/superpowers/specs/2026-07-12-golem-design.md` ·
Plan: `docs/superpowers/plans/2026-07-12-golem.md` ·
v2 look: `docs/superpowers/specs/2026-07-12-golem-v2-paper-wall-design.md`
