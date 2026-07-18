# PvPaint 2 — One Wall: the MegaWall comes down (design)

**Date:** 2026-07-18 · **Status:** approved for implementation (autonomous session; direct user
ask: "check pvpaint2, make tournaments show only like BracketWall drop MegaWall")

**Supersedes:** the MegaWall/paged-wall portion of the Flood Update design
(2026-07-18-pvpaint2-tournaments-flood-design.md). Everything else in that design — 1,024-painter
fields, three formats, three juries, autopilot, ticks, the flood bots — stands.

## What we're changing

Tournaments hang **only the taped walls**, at every scale. Single elimination hangs the beloved
**BracketWall**, double elimination hangs its sunny-over-cellar **DoubleWall**, Swiss keeps the
**Standings Shelf** (it has no bracket to tape). The **MegaWall** — the flood-only minimap +
8-duel-district pager — comes down entirely: component deleted, its paging protocol retired, its
CSS peeled off the wall.

Interpretation notes, recorded for review:

- "show only like BracketWall" is read as *the taped-wall look everywhere*. DoubleWall is the
  taped wall for double elim (same cards, same tape, lives in BracketWall.jsx) and stays; the
  Swiss shelf is standings, not a bracket, and stays. Only MegaWall is dropped.
- Flood capacity is **not** dropped. "Way more like 1000" was the user's own ask one update ago;
  today's line is about which wall hangs, not how many painters fit in the room.

## Approaches considered

- **A. One wall product: rounds inline at every size, taped walls everywhere (chosen).** The
  server stops withholding the inline wall from big rooms; the client's flood fallback and the
  whole pager protocol become dead code and are removed. One wall, one data shape, live and
  archive render the same way at 4 painters or 1,024.
- **B. Keep the pager protocol, re-skin it with BracketWall's cards.** Rejected: that is
  MegaWall wearing new tape — two wall products remain, which is exactly the complaint.
- **C. Cap fields at 32 so the taped wall is never outgrown.** Rejected: rolls back the flood
  ask ("way more like 1000") that the same user made one update ago.

## Decisions (made autonomously, recorded for review)

1. **Rounds ship inline at every room size.** `sharedView` drops the `!big` gate on
   `publicRounds`. Everything else about big rooms survives: coalesced broadcasts, the flood
   ticker, marquee-instead-of-roster, rate acks.
2. **The snapshot diet is redefined: under 8KB *excluding the wall*.** The wall is now the one
   deliberately heavy passenger (a 1,024 flood carries ~512 inline duels, low hundreds of KB).
   Acceptable for a local, one-browser demo product; flood broadcasts still ride the tick, so
   the cost is per-tick, not per-event. The 8KB test is re-cut to assert the diet on a snapshot
   with `rounds` stripped, plus the inline wall's shape.
3. **Retired wall sections: `minimap`, `district:*`, `stack`, `pairings`.** The first two fed
   only MegaWall; the last two existed only because big rooms lacked inline rounds (judging
   clipboards and Swiss pairings both read straight off `rounds` now). Requests for retired
   sections get the standard "not taped up" error. `standings:N` (Swiss shelf + ceremony) and
   `roster:N` stay, as does the `tourney:wall` plumbing that serves them.
4. **Archives always hang the taped walls.** `TAPED_MAX_BRACKET` and the archive's MegaWall
   fallback go away. Flood-night archives keep their featured-pics diet (early waves lose their
   pixels), so early columns show blank art slots — the champion's run stays framed, as before.
5. **Perf at the 1,024 extreme is accepted, not engineered around.** The 1,024 claim is carried
   by engine tests; the real demo is the 128-bot flood, whose 127-card taped wall renders fine.
   No virtualization, no pager-in-disguise. YAGNI until a real flood complains.
6. **CSS: the `.mw-*` block is deleted.** `.mw-pager` (borrowed by the Standings Shelf) is
   renamed `.ss-pager`; the cellar candle-flicker keyframe (shared with DoubleWall's cellar)
   is renamed and kept. README's wall section is rewritten to describe one wall product.

## Components touched

- `server/tourney.js` — `sharedView` (ungate `publicRounds`), `wallData` (drop retired
  sections + the `wallSections` helper + `DISTRICT_DUELS`).
- `src/components/TourneyScreen.jsx` — `TheWall` loses its MegaWall fallback (format picks the
  wall: swiss → shelf, double → DoubleWall, else BracketWall); `Judging` drops the flood
  stack-fetch (the round is always inline); `SwissShelfLive` drops the pairings fetch.
- `src/components/TourneyArchive.jsx` — `ArchiveWall` picks by format alone; MegaWall import
  and bracket-size gate removed.
- `src/components/MegaWall.jsx` — deleted.
- `src/styles.css` — megawall block removed; `.ss-pager` rename; flicker keyframe rename.
- `server/tourney.test.js` — flood tests re-cut: inline wall shape at 40 and 1,024 seats,
  diet-sans-rounds assertion, retired sections error, judges read clipboards off inline rounds.
- `README.md` — the wall scales as one product now.

Unchanged on purpose: flood bots (`flood.js` rates by `judgeQueue`, never fetched walls),
`App.jsx` wallData plumbing (still serves `standings:N`), HouseRules (field sizes untouched),
ticker/marquee/autopilot, e2e smoke.

## Error handling

Retired wall sections fall through `wallData` to `undefined` and reuse the existing
"That wall section is not taped up" error — no new error surface. `BracketWall`/`DoubleWall`
already null-guard `rounds` for pre-start and connecting states.

## Testing

Engine suite (`node --test server/`) stays green with the flood tests re-cut as above; the
80-painter featured-archive test and Swiss/double flood runs now implicitly exercise inline
rounds end-to-end. Verification beyond tests: boot the server, run the 128-painter flood bots,
and watch a flood-scale night hang the taped BracketWall live (plus a flood archive in the hall
of banners).
