# fusen 付箋 v2 — pick your worker, pin your pics, keep a paper side

*2026-07-12 · designed autonomously by Claude (user request: "make fusen way better, really
custom, let user choose model, do pics and shit, make part where no AI, trello shit. make it
dope"). The user was not available mid-run; decisions are flagged for later veto. This spec
composes with — and completes — the committed seals/crews/night-desk spec
(`2026-07-12-fusen-users-perms-redesign-design.md`), whose store/auth layer is already
implemented and tested but not yet wired into the server or UI.*

## What changes

Four features and a finish line:

1. **Choose the worker** — a real model picker. Each board has a default model; each note
   can override it. Curated chips (haiku / sonnet / opus / fable) + free-text custom, powered
   by `claude --model`.
2. **Pics and shit** — paste, drag, or pick images onto notes. Agents *see* them (multimodal
   `Read`). Images agents produce in the workspace render inline in the thread. Polaroid
   thumbnails on cards, lightbox on click.
3. **The paper side (no AI)** — user-created **hand columns** after the four agent lanes:
   plain Trello lists agents never touch. And a board-level switch: a **paper board** has
   *only* hand columns — a pure kanban with zero AI.
4. **Trello shit** — hand columns (above), within-column drag reordering, and checklists
   on any note with progress pips on the card.
5. **Finish the seals work** — wire the already-built users/roles/session layer through the
   server (enforcement + presence SSE) and build the genkan seal-tray login, attribution
   seals, and the night desk visual system from the prior spec.

## Decisions made on the user's behalf

| # | Decision | Choice | Why |
|---|----------|--------|-----|
| 1 | Model list | Curated: machine default · `claude-haiku-4-5` · `claude-sonnet-5` · `claude-opus-4-8` · `claude-fable-5`, plus free-text custom | Current model ids per claude-api skill (2026-06); custom field keeps it future-proof. Server accepts any short string — a bad id surfaces as a stuck note with stderr + retry |
| 2 | Model scope | Board default + per-note override (`note.model ?? board.model`) | "Let user choose" at the moment of sticking a note, without ceremony |
| 3 | Image transport | JSON base64 (`{name, type, dataB64}`), 6 MB/image, 8 per note; png·jpg·gif·webp only | Zero-dep server (no multipart parser); caps match localhost use. SVG excluded (script-bearing) |
| 4 | Image storage | `data/attachments/<noteId>/<attId>-<safe-name>`, served at `/files/att/…` | Same data-dir lifecycle as threads; deleted with the note |
| 5 | Agents see images | Prompt lists absolute paths: "attached images — view with Read" | claude CLI `Read` renders images to the model; allowed in chill mode. No API plumbing needed |
| 6 | Workspace files | `GET /files/ws/<boardId>/<relpath>` (jailed, auth-gated); thread `files` events render image entries inline | "Do pics" both directions — agent-made charts/screenshots show up in the thread |
| 7 | No-AI shape | Hand columns per board **and** `board.kind: 'desk'\|'paper'` (paper = hand columns only, no agent lanes, no autostart) | One mechanism, two grains: a no-AI *part* of a desk, or a whole no-AI board |
| 8 | Hand-column delete | Refused unless empty | Auto-moving notes to inbox would *start agents* — surprising and costly |
| 9 | Reorder | Drop position sets fractional `order` between neighbors | Real Trello feel; no bulk renumber; JSON-safe |
| 10 | Checklists | `note.checklist: [{id,text,done}]`, edited in the thread modal, pips on card; agents don't touch them | Cheap, very Trello. Agent-driven checklists = YAGNI |
| 11 | Perms for new stuff | Columns/attachments/checklist/model = editor; board kind + members = owner | Matches the seals spec matrix: editors work notes, owners shape the desk |
| 12 | Auth gate | All `/api/*` except seal tray + login/register/me require a session; `/files/*` requires viewer on the owning board | Perms that only live in the UI aren't perms (spec #6) |
| 13 | Demo image | fake-claude also writes a tiny PNG deliverable | Demo mode shows the full pics story with zero tokens |
| 14 | Process | Compressed superpowers flow: design doc → direct TDD implementation in layers (no separate plan doc, no subagent fan-out) | Autonomous session; codebase is small and layered; tests gate each layer |

## Data model (delta)

```js
board += { columns: [{id, name}],            // hand columns, render after the 4 lanes
           kind: 'desk' | 'paper' }          // paper = hand columns only, agents off
note  += { model: string|null,               // per-note override for claude --model
           attachments: [{id, name, type, size}],
           checklist: [{id, text, done}] }
// migration: columns ??= [], kind ??= 'desk', model ??= null, attachments ??= [], checklist ??= []
note.status ∈ ['inbox','doing','review','done'] ∪ board.columns[].id
```

## API (delta)

```
POST   /api/users {name, mark?, ink?, pin?}     carve a seal → session cookie   (public)
GET    /api/users                                seal tray                       (public)
POST   /api/login {userId, pin?} · POST /api/logout · GET /api/me               (public)
PUT    /api/boards/:id/members {userId, role}    owner · DELETE …/members/:uid   owner
POST   /api/boards/:id/columns {name}            editor → {id, name}
PATCH  /api/boards/:id/columns/:cid {name}       editor
DELETE /api/boards/:id/columns/:cid              editor; 409 if column holds notes
POST   /api/notes/:id/attachments {name,type,dataB64}   editor; caps per decision 3
DELETE /api/notes/:id/attachments/:attId         editor
PATCH  /api/notes/:id                            gains {model, checklist}
POST   /api/boards/:id/notes                     gains {model, attachments: […]}
GET    /files/att/:noteId/:attId                 viewer on the note's board
GET    /files/ws/:boardId/*                      viewer; path-jailed to the board workspace
SSE    /api/events                               frames filtered by role; presence frames
                                                 {type:'presence', data:{boardId, online:[uid]}}
```

Enforcement is server-side on every route; invite boards are invisible (404, filtered
lists, no SSE) to non-members, per the seals spec.

## Runner (delta)

- `buildArgs(board, prompt, sessionId, model)` — `model = note.model ?? board.model`.
- Briefing gains: `Attached images (open with the Read tool to view): <abs paths>` when
  the note has attachments; replies mention attachments added since the last run.
- Paper boards & hand columns: `maybeStart` already only lifts `status === 'inbox'` notes;
  paper boards have no inbox lane, so agents never fire. PATCH rejects moving a *running*
  note into a hand column.
- Thread meta records the model actually used (from the stream `init` event) → shown as a
  chip in the thread and on review/done cards when it differs from the board default.

## UI

- **Genkan** — seal-tray overlay before the desk: press your seal (ink-bloom), PIN prompt
  only when set, or "carve a new seal" with live preview. Sign-out returns to the tray.
- **Header** — presence rail of inked seals (you first), night-desk toggle, cooking count,
  dojo badge.
- **Composer** — sticky-pad object: color swatches, **model chip** (cycles curated list,
  long-press/expand for custom), paste/drop/pick images (thumbnail row before sticking),
  sheet peels off on submit.
- **Board** — four agent lanes, then a dashed **手 the paper side** divider, then hand
  columns + a ghost "+ column" stub. Paper boards show only hand columns. Cards: author
  mini-seal, polaroid thumbnails, checklist pips, model chip when overridden, drag anywhere
  with within-column reordering.
- **Thread modal** — attachment strip (click → lightbox), checklist editor, model chip,
  files-touched images render inline, stamp = the stamper's personal seal slam (済 legacy).
- **Night desk + type voices + object-ness** — per the seals spec: lamp-lit sumi-brown
  night theme (toggle + `prefers-color-scheme`), printed (mincho) / handwritten (marker) /
  machine (mono) voices, reduced-motion + visible focus, phone-width responsive.

## Testing

`node:test`, no deps. Store: columns CRUD + guards, note field migrations, checklist.
API: auth gates (401 signed-out, matrix per role, invite invisibility), column lifecycle
(+409 non-empty delete), attachment round-trip (caps, bad type, serving, delete-with-note),
per-note model reaching `buildArgs`, paper-board no-autostart, presence + filtered SSE.
Runner: model precedence, attachment briefing. `smoke.sh` carves a seal into a curl cookie
jar, then walks the full loop incl. an attachment and a hand column. Screenshots via
Playwright (npx) against fake agents.

## Out of scope (YAGNI)

Attachment virus scanning, image resizing/EXIF strip, per-column WIP limits, due dates,
swimlanes, column reordering by drag, agent-editable checklists, multi-board notes,
webhooks. Everything the seals spec already ruled out stays out.
