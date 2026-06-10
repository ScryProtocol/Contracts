# betterrr v2 — "mochi" 🍡

A full rebuild of the betterrr relationship-companion app with a soft-pop,
inflated-pastel design. Mobile-first, native-app feel: gradient sky, puffy
gradient-lit surfaces, squishy spring presses, floating glossy dock, bottom
sheets, and Momo the mochi mascot.

- **Design**: "Mochi" — light gradient sky (peach→lilac→sky), glossy inflated
  capsules and cards with colored shadows. Sniglet 800 display + Gantari body.
  5 retintable flavors (guava/yuzu/matcha/soda/ube) via CSS vars in `src/theme.js`.
- **Engine**: reused verbatim from v1 (`better-bf/`) — scoring, 4-week schedule
  generation, budgets, cadences, streaks/points, special days, 1,350 ideas.
- **Screens (11)**: Onboarding (8 steps → generates plan), Home, Calendar,
  Ideas, Detail, Swap, Plan, Special, Streaks, Memories, You.
- **State**: localStorage `bbf:state:v2` (auto-imports `bbf:state:v1` if present).
- **Routing**: v1 popstate contract — drive screens with
  `history.pushState({__betterBfRoute:{screen,args,depth:1}},'',location.href);
  dispatchEvent(new PopStateEvent('popstate',{state:history.state}))`.

## Run

```bash
npm install
npm run dev    # → http://localhost:5180
```

## Screenshots

```bash
npm i --no-save playwright-core
node _shot.mjs   # writes _shots/*.png (390×844, all screens)
```
