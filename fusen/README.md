# fusen 付箋 — sticky notes that do themselves

A Trello-style board where every sticky note is a task a **real claude agent executes**.
Stick a note; an agent picks it up, works it in the board's workspace, and narrates
every step into a live thread on the note. Notes travel **inbox → doing → review → done**;
your job shrinks to writing notes and stamping 済 on the results.

Each board is backed by a **[dojo](../dojo/)** — a company's knowledge graph — so agents
look up *how this company does things* before doing them, and can leave the graph
better afterward. One company = one board = one dojo.

Zero dependencies. No build step. `node server.js` and you're live.

```
fusen/
  server.js     REST + SSE + static          store.js   state, JSONL threads, bus
  runner.js     queue → dojo preflight →     stream.js  claude stream-json parser
                claude -p spawn → resume     public/    the board (vanilla js/css)
  fake-claude.js token-free demo agent       smoke.sh   e2e smoke (fake agents)
```

## quickstart

```bash
node fusen/server.js            # real agents (claude CLI must be on PATH)
FUSEN_FAKE_AGENT=1 node fusen/server.js   # demo mode — canned agents, zero tokens
# → http://127.0.0.1:5757
```

Stick your first note (`N`), watch it wobble in **doing** with a live ticker of what
the agent is doing right now, open the note to read the whole thread, reply to talk
to the same agent session, drag to **done** to stamp it.

`npm test` runs the suite (node:test, no deps). `./smoke.sh` walks the full loop
end-to-end against fake agents.

## how a note runs

1. **dojo preflight** — `dojo plan "<note>" --json` under the board's `DOJO_HOME`;
   the pick + alternatives are posted to the thread (道 card) and injected into the
   agent's briefing.
2. **spawn** — `claude -p <note> --output-format stream-json --verbose` with cwd =
   `fusen/workspaces/<board>/` and a briefing: *you're working a sticky note; put
   deliverables in cwd; `dojo search` before you guess; `dojo capture` what you fix.*
3. **stream** — every assistant message and tool call becomes a thread event over SSE.
4. **land** — the `result` line closes the run: outcome card, files-touched scan,
   cost + duration chips, note slides to **review**. Errors leave the note in
   **doing** wearing red tape with a retry button.
5. **replies** — thread replies run `claude --resume <session>` so the conversation
   continues with full context; replies sent mid-run queue and drain when it ends.

Autonomy per board:

| mode | claude flags |
|------|--------------|
| **chill** (default) | `--permission-mode acceptEdits --allowedTools "Read Edit Write Glob Grep WebFetch WebSearch TodoWrite Bash(dojo *)"` — writes confined to the board workspace, dojo + web allowed |
| **beast** 🐗 | `--dangerously-skip-permissions` — only for boards you fully trust |

## the company-dojo story

```bash
# acme keeps its knowledge at github.com/acme/dojo
# board settings → dojo root: fusen/dojos/acme/nodes → follow @acme
```

- Every agent on that board runs with `DOJO_HOME` pointed at acme's graph: "draft the
  pricing memo" gets answered *the acme way*, with the consulted nodes visible in the
  thread.
- The board header's 道 badge shows the live node count; the thread's 道 card shows
  which knowledge each run consulted.
- Agents are briefed to `dojo capture` corrections, so the company graph improves
  through use — dojo's loop, per company.
- `settings → follow + pull` runs `dojo follow @handle` under the board's root to
  pull the latest shared graph (defaults to `<repo>/dojo/nodes` if you skip setup).

## API (all JSON; SSE on /api/events)

```
GET/POST  /api/boards            PATCH /api/boards/:id
POST      /api/boards/:id/notes  POST  /api/boards/:id/dojo/follow {handle}
PATCH     /api/notes/:id {status|order|color|text}      DELETE /api/notes/:id
POST      /api/notes/:id/start | /reply {text} | /retry
GET       /api/notes/:id/thread
GET       /api/events?board=:id   (SSE: board | note | event | note.deleted)
GET       /api/dojo/stats?board=:id
```

Server binds `127.0.0.1:5757` (`FUSEN_PORT`, `FUSEN_HOST`, `FUSEN_ROOT` to relocate
data/workspaces, `FUSEN_DOJO_ROOT` to change the default graph). Data lives in
`fusen/data/` (JSON + append-only JSONL threads) — delete it for a fresh desk.

## proven against real claude

The integration test that matters, run before shipping: a real
`claude-haiku-4-5` agent took the note *"Write haiku.md … then dojo search
'conventional commit' and name the top URI"* to **review** in 28s / $0.03 —
workspace write via acceptEdits ✓, `Bash(dojo *)` allowlist ✓, dojo preflight ✓ —
then a thread reply resumed the **same session** (uuid unchanged) and appended a
Japanese haiku to the same file. Total: $0.069.

> Pastel corner waits— / Tasks complete themselves, slip free, / Board breathes empty space
>
> やることが / 役目を終えて / 消える札

## screenshots

![the board](docs/board.png)

![a note thread](docs/thread.png)
