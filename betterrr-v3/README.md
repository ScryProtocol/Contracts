# betterrr v3 — gumdrop 🍬

A thoughtful companion for being a better partner. Third full take on the app:
same proven engine as v1/v2 (scoring, 4-week scheduler, streaks, specials,
1,350 ideas, AI month planner), wrapped in an all-new **toybox** design.

## The design

Not paper, not web — a toy. Every tab is its own full-bleed candy world:

| world | screens |
|---|---|
| 🍑 peach | home, onboarding |
| 🍀 mint | calendar, plan |
| 🍋 butter | ideas, swap |
| 🍓 rose | streaks, special |
| 🍇 lilac | you, memories |
| 🫧 sky | detail, AI planner |

Surfaces are cream marshmallow slabs sitting on physical ledges (hard offset
shadows tinted by the world), buttons press down 4px like real toys, and
everything bold — text, primary buttons, the active tab, the selected calendar
day — is painted in one deep **ink** the user can swap (plum / blueberry /
spruce / cocoa) on the You tab. Buddy, a blinking cream blob, hosts onboarding,
loading, and empty states.

Type: **Lilita One** (display) + **M PLUS Rounded 1c** (body).

## Run

```bash
npm install
npm run dev     # → http://localhost:5190
```

State lives in localStorage under `bbf:state:v3` (auto-imports `v2`/`v1`
state if present). Routing keeps the `__betterBfRoute` popstate contract, so
scripted navigation works:

```js
history.pushState({ __betterBfRoute: { screen: 'streaks', args: {}, depth: 1 } }, '', location.href);
dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
```

`_shot.mjs` is a playwright-core harness that seeds a demo profile and
screenshots every screen into `/tmp/v3shots` (`npm i -D --no-save
playwright-core` first; pass `CHROME=` if your chromium lives elsewhere).
