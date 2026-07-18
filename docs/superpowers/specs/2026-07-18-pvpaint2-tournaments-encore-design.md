# PvPaint 2 — Tournament Nights: The Encore Update (design)

**Date:** 2026-07-18 · **Status:** approved for implementation (autonomous session; user granted
creative license again: "make tournaments way better, way more. really custom. make it dope.")

## What we're building

Tournament Nights v1 shipped the bracket wall. The Encore Update makes the night itself richer:
**round twists** that change how everyone paints, a **Bronze Brush duel** so the podium has three
steps, **studio superlatives** handed out at the ceremony, **house decks** written by the host,
an **encore button** that re-runs the night with the same crew in one click, and a **late jury
door** so a friend who shows up at 9:40 still gets a clipboard. Every piece lands on the existing
single-elimination engine — no second format, just a far deeper night.

"Way better, way more, really custom" maps to three axes:
1. **Custom gameplay** — twists and house decks change what happens on the canvas, not just
   around it.
2. **More tournament** — bronze duel, three-step podium, superlatives, encore.
3. **More people & polish** — late judges, round-start stingers, twist badges, richer archive.

## Approaches considered

- **A. Deepen the one format (chosen).** Twists + bronze + awards + house decks + encore all
  extend `tourney.js` and the wall without touching the duel pairing model. Everything is
  testable in the existing harness and demoable in one browser.
- **B. Second format: gallery gauntlet** (everyone paints every round, bottom half cut).
  Rejected for this pass: roughly doubles the engine and the judging UI for one shallow variant;
  a half-tested second format is worse than a deep first one. Noted as the natural v3.
- **C. Social layer** (live reactions, tournament chat, audience votes). Rejected: real-time
  fan-out infrastructure with weak payoff on the wall; the jury-card mechanic already carries
  the banter.

Also considered and cut: **best-of-3 finale** — it turns `duel` into a series and would ripple
through every phase function (paint targets, rating targets, resolution, snapshots); the finale
flourish + sudden death already give the last round its drama.

## Feature 1 — Round twists

A twist is a canvas rule for one round, revealed with the prompt when the round starts, applied
to **every duel in that round** (bronze included). Sudden death is never twisted — a splat-off
is pure reflex. All six are *enforced by the drawing tools*, not honor system:

| key | name | rule on the canvas |
|---|---|---|
| `mono` | Monochrome Madness | palette locked to **one paint** (server picks a studio color, announced); eraser stays white; fill allowed |
| `chunky` | The Big Brush | brush locked to size 40; size slider gone; fill bucket disabled |
| `needle` | Needlepoint | brush locked to size 4; size slider gone; fill bucket disabled |
| `notakebacks` | No Takebacks | undo, redo, clear, and eraser all disabled (Ctrl+Z too) — every mark is forever |
| `mirror` | Mirror Studio | every stroke and fill is doubled, reflected across the canvas's vertical center |
| `inkdrought` | Ink Drought | one tube of ink: strokes drain a budget by distance × brush width; a paint-tube meter drains on screen; at empty, the brush stops; fill disabled |

**Host config:** `twistMode`
- `"classic"` (default) — no twists, v1 behavior.
- `"chaos"` — the wheel decides: each round gets a uniformly random twist (injected `random`).
- `"menu"` — host picks per round from the six + "none" (up to 3 entries, like custom prompts;
  missing rounds get "none"). Picks stay hidden until each round starts, same as prompts.

**Engine:** `TWISTS` metadata lives in `tourney.js` (key, label, one-line flavor). Round state
gains `twist: { key, label, detail, color? } | null`, chosen in `beginRound` (so it is absent
from snapshots until the round begins — same secrecy rule as prompts). `mono.color` is picked
server-side from the 8 tournament paints. Config validation: `twistMode` enum;
`twistMenu` array ≤ 3 of `TWISTS` keys or `"none"`.

**Client:** `DrawingCanvas` gains a `twist` prop (null for ranked/friend play — zero behavior
change outside tournaments). Enforcement is local component logic: palette/wells swap for mono,
slider hides for chunky/needle, history tools hide for notakebacks, stroke/fill paths double for
mirror, and an ink meter (with drain math `segmentLength × lineWidth / 10`, budget 22,000 units)
gates the brush for inkdrought. Reconnecting mid-round resets a client meter — accepted; the
whole canvas is client-trust already, and the party is watching.

The drawing banner and the wall's round headers show the twist as a badge ("🌀 Mirror Studio").
Archives store each round's twist and re-show it.

## Feature 2 — The Bronze Brush (third place)

- Host toggle `bronzeDuel` (default **on**). When the semi-final round resolves with **two
  distinct losers**, the finale round gains a second duel — the Bronze Brush — between them,
  sharing the finale's prompt, twist, and timers (flourish included). The standard round-start
  rules then apply unchanged: a candidate who left or is disconnected hands the other a
  walkover; both gone → the paint gods flip for third.
- With 3 painters there is only one real semi loser → no bronze duel, no third place (a 🥉 for
  losing in a field of three is no prize).
- The bronze duel never advances anywhere: `duel.bronze: true`, id `r<last>d1`, winner becomes
  `third`. Everything else — judging eligibility, sudden death, walkovers, pics, jury cards —
  is the standard duel machinery. During the finale, bronze painters judge the finale and the
  finalists judge the bronze: all four stay busy.
- Trophies: `place: 3` joins 1 and 2 (store shape unchanged — place just gains a value). The
  profile shelf shows 🥉; the ceremony podium gets three steps; the hall-of-banners entries and
  the REST list gain `third`.

## Feature 3 — Studio superlatives (awards)

Computed in `finishTournament` from data already on the wall — no new inputs, only awarded when
the night actually produced them. Shape:
`awards: [{ key, emoji, label, who: [{username, colorIndex}], detail, pic? }]`.

- 🎨 **Fresh Coat of the Night** — the single highest-scored canvas across all scores-decided
  duels (ties → earliest round, then duel, then side A). Carries `pic` and hangs framed at the
  ceremony.
- 🫰 **Nail-Biter** — the closest scores-decided duel; `who` lists both painters, `detail` is
  "7.5 : 7.0 in Semi-Final Smears".
- 💥 **The Wrecking Brush** — the biggest scores-decided winning gap; winner named.
- ⚡ **Sudden-Death Survivor** — every distinct painter who won a splat-off.
- 🎲 **Chosen by the Paint Gods** — every distinct painter who advanced on a coin flip.
- 🗒️ **The Jury's Darling** — highest mean received score across a painter's scored canvases
  (needs ≥ 2 scored canvases; ties → more canvases, then earliest seat).

Awards render as sticker cards at the ceremony and in the archive. They are **not** trophies —
profiles keep only the podium.

## Feature 4 — House decks

`promptMode` gains `"house"`: the host writes their own deck (textarea, one prompt per line,
up to 24 lines, each 3–80 chars, silently deduped). The night draws round prompts *and*
sudden-death prompts from it with the same no-repeat-until-exhausted rule as any deck. Starting
in house mode requires **≥ 6 prompts** ("House decks need at least 6 prompts — pad it out or
pick a theme"). Non-hosts see only the count, not the lines (same secrecy as custom prompts).
`custom` per-round secret prompts are unchanged.

## Feature 5 — Encore ("run it back")

Champion phase, host-only: `tourney:rematch`. Builds a **fresh room** — new code, new
tourneyId — copying the config verbatim and re-seating every member who didn't leave mid-night
(colorIndex kept, seat order preserved, elimination flags cleared, connected flags carried).
The old room is dismantled silently (timers cleared, no cancelled messages — everyone's socket
just receives the new gathering snapshot and the client lands on the gathering screen). The
finished night is already archived, so nothing is lost. Whoever holds host at ceremony time
(after any handoffs) rings the encore.

## Feature 6 — The late jury door

`tourney:judge` now works in **every phase except champion** ("that night is over — catch the
next one"). Cap stays 6. A late judge seats immediately, appears on the roster, and becomes an
eligible rater for any duel still taking scores — which can raise the early-resolve bar
mid-judging; that is correct behavior (their card counts) and gets a test. Painter joins stay
gathering-only, with the error nudging them to a clipboard.

## Spectacle & client polish

- **Round stingers** (client-only): when a snapshot flips the room into `drawing` for a new
  round, a full-screen card stamps down for ~2.4s — round name, prompt, twist badge — then gets
  out of the way (click to skip). No server timing involved.
- **BracketWall:** twist badges in round column headers; the bronze duel renders as its own
  smaller taped frame under the finale column ("the Bronze Brush 🥉"), outside the grid-span
  math (the finale keeps its full-height cell).
- **Ceremony:** three-step podium (gold center with Rosette + golden Blobby, silver, bronze),
  superlative sticker rail beneath, Fresh Coat canvas framed. Confetti stays.
- **Gathering config card:** twist mode chips (+ per-round menu pickers), house-deck textarea,
  bronze toggle — all in the existing chip/field idiom.
- **Archive & banners:** archive shows twists, bronze duel, third, and the awards rail; lobby
  banners add a 🥉 line.

## Architecture & protocol deltas

All engine work stays in `server/tourney.js` (same dependency-injected factory; `random` drives
chaos twists and mono colors, so tests stay deterministic). No `game.js` changes. **No MMR,
ranked counters, leaderboards, or recent-feed changes — the v1 rule stands everywhere.**

- Config gains: `twistMode`, `twistMenu`, `bronzeDuel`, `houseDeck`, `promptMode: "house"`.
  Snapshot masks `houseDeck` for non-hosts (empty list + `houseDeckCount`).
- Round snapshot/archive gains `twist`; duels gain `bronze` flag; top level gains `third` and
  (champion phase) `awards`.
- New message: `tourney:rematch {}`. Everything else is config-patch surface.
- Archive summary adds `third`, `awards`, per-round `twist`. `tourneyPicIds` needs no change
  (bronze is a normal duel id; awards reference existing pics).
- REST `/api/tourneys` list entries add `third`.
- Store: no shape migration needed (trophies already an array; place 3 is just a new value).

## Testing

- `server/tourney.test.js` additions: twist config validation; chaos determinism via injected
  random; menu order + "none" + hidden-until-round-start; mono color announced; bronze duel
  created/skipped (3 painters)/walkover/sudden-death/trophy-3/no-advancement; awards correctness
  on a constructed night (each superlative + absence cases); house-deck validation, ≥6 start
  gate, draw order, non-host masking; late judge joins mid-judging and raises/settles the
  early-resolve bar, cap, champion-phase rejection; encore (config copied, seats + colors
  preserved, left members excluded, byUser remapped, old room gone, no MMR movement).
- `e2e-smoke.js`: the tournament leg becomes 4 painters + 1 judge with `bronzeDuel` on, a twist
  menu, and a house deck — asserts bronze result, three trophies, awards in the archive, and
  untouched MMR.
- Manual: full multi-tab night on `npm run dev` (verify skill), including one chaos night.

## Non-goals (noted for later)

Gallery-gauntlet format, best-of-N finale, team canvases, live reactions/chat, audience votes,
public/scheduled tournaments, >8 easels, resuming live rooms across restarts.
