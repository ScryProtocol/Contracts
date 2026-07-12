# fusen 付箋 — sticky notes that do themselves

A Trello-style board where every sticky note is a task a **real claude agent executes**.
Stick a note; an agent picks it up, works it in the board's workspace, and narrates
every step into a live thread on the note. Notes travel **inbox → doing → review → done**;
your job shrinks to writing notes and stamping results.

It's also a **shared desk**. Everyone carves a personal **hanko seal** — a 1–2 character
mark in their ink — and signs in by pressing it. Your seal marks the notes you stick,
shows in the header while you're at the desk, and finishing work means pressing *your*
seal on the paper. Boards carry real permissions: **owner 主 · editor 筆 · viewer 目**,
open desks or invite-only. Flip the header lamp for the **night desk**.

And it's **your** desk. Pick the **pencil** each note's worker gets (H haiku · HB
sonnet · 2B opus · 4B fable — or any model id). **Pin pictures** to notes — paste,
drop, or attach — and the agent literally *looks* at them; pictures agents draw back
land inline in the thread. Past the tear line lives **the paper side**: hand columns
agents never touch, plus whole **paper boards** with no AI anywhere. Notes carry
**checklists** with progress pips, and cards drag anywhere — including reordering
within a column, Trello-style.

Each board is backed by a **[dojo](../dojo/)** — a company's knowledge graph — so agents
look up *how this company does things* before doing them, and can leave the graph
better afterward. One company = one board = one dojo.

Zero npm dependencies. No build step. `node server.js` and you're live.
(The two UI typefaces are vendored locally under `public/fonts/`, OFL-licensed.)

```
fusen/
  server.js     REST + SSE + static + perms     store.js   state, JSONL threads, bus
  runner.js     queue → dojo preflight →        stream.js  claude stream-json parser
                claude -p spawn → resume        auth.js    cookie sessions, scrypt PINs
  fake-claude.js token-free demo agent          public/    the desk (vanilla js/css)
  smoke.sh      e2e smoke (fake agents)
```

## quickstart

```bash
node fusen/server.js            # real agents (claude CLI must be on PATH)
FUSEN_FAKE_AGENT=1 node fusen/server.js   # demo mode — canned agents, zero tokens
# → http://127.0.0.1:5757
```

Carve your seal at the genkan (name · mark · ink · optional PIN), stick your first
note (`N`), watch it wobble in **doing** with a live ticker, open the note to read
the whole thread, reply to talk to the same agent session, drag to **done** and your
seal slams onto the paper.

`npm test` runs the suite (node:test, no deps). `./smoke.sh` walks the full loop
end-to-end against fake agents — including a permissions spot-check.

## seals, sessions, and who may do what

- **Carve a seal** = register: name, a 1–2 char mark for the face, one of six inks
  (shu 朱 · ai 藍 · matsu 松 · kaki 柿 · fuji 藤 · sumi 墨), optional 4–12 char PIN.
  PINs are scrypt-hashed (`node:crypto`, zero deps); sessions are opaque 32-byte
  tokens in an `HttpOnly; SameSite=Lax` cookie, 30-day TTL, stored under `data/`.
- **Boards** are **open** (any seal edits) or **invite** (invisible without a member
  seal). Explicit membership overrides the open default.

| action | viewer 目 | editor 筆 | owner 主 |
|---|---|---|---|
| watch the board, threads, live SSE | ✓ | ✓ | ✓ |
| stick / move / edit notes, start, retry, reply, stamp | | ✓ | ✓ |
| pin/unpin pictures, checklists, pencils, hand columns | | ✓ | ✓ |
| peel (delete) notes | | own notes | any |
| settings, autonomy, dojo, members, access | | | ✓ |

Everything is enforced server-side (REST **and** SSE frames — an invite board's
events never reach an outsider's stream). Creating a board seats you as its owner;
a board always keeps at least one owner. Boards from before seals existed are open
and unowned — the first seal to save settings claims the desk.

Presence is live: everyone connected to a board shows as an inked seal in the
header. Notes wear their author's mini-seal; the done-stamp is the stamper's own
mark in their ink.

## pencils, pictures, and the paper side

- **The pencil** is the model. Every board sets a default (settings → the pencil
  tray, or any model id); every note may override it from the composer chip.
  Grades run like leads — **H** `claude-haiku-4-5` light & quick, **HB**
  `claude-sonnet-5` the workhorse, **2B** `claude-opus-4-8` deep & dark, **4B**
  `claude-fable-5` the master stroke. The thread records which pencil actually ran.
- **Pinned pictures** ride the note: paste into the composer, drop on the pad, or 📎
  (png/jpg/gif/webp, ≤6 MB, 8 per note). The worker's briefing lists their paths and
  tells it to `Read` them — claude's Read renders images, so the agent *sees* the
  screenshot you pasted. Anything the agent draws into the workspace shows inline in
  the thread; click any picture to hold it under the lamp.
- **The paper side** — add hand columns past the dashed tear line (`＋ a hand
  column`). Agents never enter them: park ideas, archive done work, keep a
  someday list. Deleting a column never moves your notes (empty it first). Or make
  a whole **paper board** — plain lists, zero AI, just you and the paper.
- **Checklists** live in the note's thread panel; the card wears progress pips.

## how a note runs

1. **dojo preflight** — `dojo plan "<note>" --json` under the board's `DOJO_HOME`;
   the pick + alternatives are posted to the thread (道 card) and injected into the
   agent's briefing.
2. **spawn** — `claude -p <note> --output-format stream-json --verbose --model
   <note's pencil ?? board default>` with cwd = `fusen/workspaces/<board>/` and a
   briefing: *you're working a sticky note; put deliverables in cwd; here are the
   pinned images — Read them; `dojo search` before you guess; `dojo capture` what
   you fix.*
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

## API (all JSON; SSE on /api/events; cookie session everywhere else)

```
GET/POST  /api/users              the seal tray (public) · carve a seal → session
POST      /api/login {userId,pin?}    press a seal → session   POST /api/logout
GET       /api/me
GET/POST  /api/boards             PATCH /api/boards/:id           (owner)
                                  boards take {kind: "desk"|"paper", model, access…}
PUT       /api/boards/:id/members {userId, role}                  (owner)
DELETE    /api/boards/:id/members/:userId                         (owner)
POST      /api/boards/:id/columns {name}          hand columns    (editor)
PATCH     /api/boards/:id/columns/:cid {name}     DELETE …/columns/:cid (409 if occupied)
POST      /api/boards/:id/notes   {text, color?, model?, attachments?: [{name,type,dataB64}]}
POST      /api/boards/:id/dojo/follow {handle}                    (owner)
PATCH     /api/notes/:id {status|order|color|text|model|checklist}  DELETE /api/notes/:id
POST      /api/notes/:id/attachments {name,type,dataB64}   DELETE …/attachments/:attId
POST      /api/notes/:id/start | /reply {text} | /retry
GET       /api/notes/:id/thread
GET       /files/att/:noteId/:attId · /files/ws/:boardId/<path>   (member-only, jailed)
GET       /api/events?board=:id   (SSE: board | note | event | note.deleted | presence | user)
GET       /api/dojo/stats?board=:id
```

Server binds `127.0.0.1:5757` (`FUSEN_PORT`, `FUSEN_HOST`, `FUSEN_ROOT` to relocate
data/workspaces, `FUSEN_DOJO_ROOT` to change the default graph). Data lives in
`fusen/data/` (JSON + append-only JSONL threads + sessions) — delete it for a fresh
desk. It's a plain-http localhost tool by design; front it with nginx/TLS before
exposing it beyond the machine.

## proven against real claude

The integration tests that matter, run before shipping:

- A real `claude-haiku-4-5` agent took the note *"Write haiku.md … then dojo search
  'conventional commit' and name the top URI"* to **review** in 28s / $0.03 —
  workspace write via acceptEdits ✓, `Bash(dojo *)` allowlist ✓, dojo preflight ✓ —
  then a thread reply resumed the **same session** (uuid unchanged) and appended a
  Japanese haiku to the same file. Total: $0.069.
- The v2 pipeline, same rigor: a note with **pencil H** and a **pinned sketch**
  (paper, pencil lines, one red square) ran on real claude — `--model` honored
  (`modelUsed: claude-haiku-4-5` ✓), briefing pointed at the pinned file, and the
  agent's deliverable read *"…a bright red rectangle in the lower right corner as
  the most colorful element."* It **saw** the picture. $0.029.

> Pastel corner waits— / Tasks complete themselves, slip free, / Board breathes empty space
>
> やることが / 役目を終えて / 消える札

## screenshots

**the genkan** — press your seal to sit down; carve a new one with live preview:

![the genkan](docs/genkan.png)

**the desk** — presence seals in the header, authors on every note, a personal
stamp on done work, two agents cooking:

![the board](docs/board.png)

**the night desk** — same desk, lamp pulled low:

![the night desk](docs/board-night.png)

**a paper board** — no AI anywhere; plain lists and a ＋ for more:

![a paper board](docs/paper.png)

**a note thread** — dojo consult, tool margin-notes, outcome cards, replies that
resume the same session, seals on every human turn:

![a note thread](docs/thread.png)

**who holds a seal here** — owners seat the crew and set roles:

![members](docs/members.png)
