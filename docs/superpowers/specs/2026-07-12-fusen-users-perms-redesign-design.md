# fusen 付箋 — seals, crews, and the night desk

*2026-07-12 · designed autonomously by Claude (user request: "make fusen look way better, really custom, buncha users, perms. make it dope"). User was not available mid-run; every decision below is flagged so it can be vetoed later.*

## What changes

fusen grows from a single-player desk into a **shared studio desk**: many people, each with
their own carved **hanko seal**, working boards together under real permissions — while the
whole surface gets rebuilt as unmistakable stationery: seal-tray login, personal stamps,
printed-vs-handwritten typography, and a **night desk** dark mode.

Identity is the signature element. A user *is* a seal: a 1–2 character mark carved in an ink
color. You log in by picking your seal off the tray and pressing it. Your seal marks every
note you stick, shows inked in the header while you're present, and when you approve work
you don't click a checkbox — you **press your personal seal** onto the note.

## Decisions made on the user's behalf

| # | Decision | Choice | Why |
|---|----------|--------|-----|
| 1 | Identity model | Local user table; register = "carve a seal" (name, mark, ink, optional 4+ digit PIN) | Zero-dep desk app; teams on a LAN, not internet SaaS. PIN optional keeps demo friction zero |
| 2 | Sessions | Opaque 32-byte token in `HttpOnly; SameSite=Lax` cookie, server-side session file, 30-day TTL | dojo `auth/sessions` pattern; cookie (not header) so native `EventSource` authenticates SSE. No `Secure` flag — server is plain-http 127.0.0.1 by design |
| 3 | PIN storage | scrypt via `node:crypto` + `timingSafeEqual` | Only zero-dep slow hash in core Node; dojo `auth/sessions` blesses it |
| 4 | Roles | Per-board `members: {userId: role}`, roles **owner · editor · viewer** | Smallest set that demos real perms; owner=settings+members, editor=works notes, viewer=watches |
| 5 | Board access | `open` (any signed-in user acts as editor) or `invite` (members only — others can't even see it) | One switch covers "team board" and "private board"; explicit membership overrides the open default |
| 6 | Enforcement | Server-side on every route **and** SSE frame filtering; UI merely hides what you can't do | Perms that only live in the UI aren't perms |
| 7 | Attribution | `note.createdBy`, `note.stampedBy`, `event.by` on replies; seals rendered on cards + threads | "Buncha users" is pointless if you can't see who did what |
| 8 | Presence | SSE connections tagged with user; join/leave broadcasts an online-seals frame per board | The desk should feel occupied; zero extra infra |
| 9 | Legacy data | Boot migration: old boards → `access: "open"`, empty members; old notes → `createdBy: null` | Existing desks keep working; first user to touch settings on an unowned board claims it |
| 10 | Visual direction | Deepen the existing paper world (it *is* the product) instead of replacing it: object-ness, three type voices, night desk | The cream+vermilion palette is only defensible because it's literally paper + shu seal ink; the differentiation is everything being a stationery *object* |

## Approaches considered

- **A. Seal-tray local multiplayer (chosen)** — user table + cookie sessions + per-board roles,
  identity rendered as hanko seals throughout. Real perms, zero deps, and the auth *is* the
  aesthetic. Costs: hand-rolled auth wiring (bounded, dojo-blessed pattern).
- **B. Name-tag-only presence** (type a name, no auth) — cheaper, but "perms" becomes theater:
  anyone is anyone. Rejected: the request asks for permissions, not vibes.
- **C. GitHub OAuth** — real accounts, but drags secrets, an app registration, and network auth
  into a zero-dep localhost tool. Wrong weight class.

## Data model (new/changed)

```js
user:    { id, name, mark: "1–2 chars", ink: "shu"|"ai"|"matsu"|"kaki"|"fuji"|"sumi",
           pinHash: string|null, createdAt }
session: { token → { userId, createdAt, expiresAt } }        // data/sessions.json, gitignored
board:  += { access: "open"|"invite", members: { [userId]: "owner"|"editor"|"viewer" } }
note:   += { createdBy: userId|null, stampedBy: userId|null }
event:  += { by: userId }   // on note + user_reply kinds
```

Effective role: `members[userId] ?? (access === "open" ? "editor" : null)`. Null role on an
invite board = the board does not exist for you (lists, notes, threads, SSE all filtered).

## Permission matrix (server-enforced)

| action | viewer | editor | owner |
|---|---|---|---|
| see board, notes, threads, SSE | ✓ | ✓ | ✓ |
| stick / move / edit / color notes, start, retry, reply | | ✓ | ✓ |
| stamp done (records `stampedBy`) | | ✓ | ✓ |
| delete note | | own notes | any |
| board settings, autonomy, model, dojo follow | | | ✓ |
| manage members / access mode | | | ✓ |

Guards: last owner cannot be removed or demoted; creating a board makes you its owner;
`/api/users` (the seal tray) and login/registration are the only unauthenticated API routes.

## API additions

```
GET  /api/users                     seal tray (public profiles; pre-auth so login can render)
POST /api/users {name, mark?, ink?, pin?}     carve a seal → session cookie
POST /api/login {userId, pin?}                press your seal → session cookie
POST /api/logout · GET /api/me                session management
PUT  /api/boards/:id/members {userId, role}   owner only
DELETE /api/boards/:id/members/:userId        owner only
SSE  adds: presence {boardId, online:[userId]} frames; all frames visibility-filtered
```

## Visual system ("the studio desk")

- **Palette** — washi paper `#F5EFE2` / sumi ink `#2A2622` / shu vermilion `#D9482E` /
  kraft wood `#C9A876`; five sticky pigments unchanged; six seal inks (shu, ai indigo,
  matsu pine, kaki persimmon, fuji wisteria, sumi). **Night desk**: sumi-brown surface
  `#1D1915` under a warm lamp-pool vignette; stickies keep pigment, dimmed like paper in
  lamplight. Toggle in header; follows `prefers-color-scheme` until the user chooses.
- **Three type voices, semantic** — *printed* (mincho serif stack: column heads, brand,
  panel titles — what the desk pad printed), *handwritten* (marker stack: note text,
  composer, tab names — what humans wrote), *machine* (system/mono: chrome, meta, tool
  lines). The mix is the typography risk; each voice is earned by what the text is.
- **Login = the genkan** — a wooden seal tray holding every carved seal; press yours (ink
  bloom animation), or "carve a new seal" (live seal preview while you type). PIN prompt
  only if that seal has one.
- **Object-ness everywhere** — composer is a real sticky pad (sheet peels off on submit);
  washi tape varies per note; corner curl; author's mini-seal pressed on each card; done =
  the stamper's personal seal slams (their mark, their ink), 済 falls back for legacy notes.
- **Presence rail** — online seals inked bright in the header; you can always find yourself.
- **Quality floor** — responsive to phone width, visible keyboard focus, full
  `prefers-reduced-motion` support, WCAG-conscious contrast in both themes.

## Testing

`node:test`, no deps, extending the existing suites: store (users, membership, migration),
API (auth gates, each cell of the matrix above, invite-board invisibility, SSE filtering,
last-owner guard), runner/stream untouched. `smoke.sh` carves a seal into a cookie jar
before driving the flow. Playwright (npx cache) drives the real UI for screenshots and an
end-to-end click-through against fake agents.

## Out of scope (YAGNI)

Password reset, email, avatars-as-images, per-note ACLs, board deletion, admin superuser,
rate limiting beyond PIN-compare timing safety, HTTPS (localhost tool; front with nginx if
exposed — see dojo `nginx/reverse-proxy`).
