# betterBF

A thoughtful assistant for being a better partner. It plans **one big date a month**, **a date every other week**, and **three small gestures a week** — all tailored to her likes, dislikes, and love languages. Tracks streaks, points, and special events like her birthday and your anniversary.

Built as a single React app with no backend. All data lives in your browser (`localStorage`).

![betterBF](public/heart.svg)

## Features

- 🎯 **Onboarding walkthrough** captures her name, key dates, likes/dislikes across Food / Activities / Gifts / Vibes, and her love languages
- 🗓️ **Auto-generated 4-week plan** — big date on a Saturday, two biweekly Friday dates, three small gestures per week (Mon/Wed/Sat)
- 🧠 **AI-style matching** ranks ideas by tag overlap with her profile (loves ×3, likes ×1, love languages ×2, dislikes ×-5)
- 🔄 **Smart swap** — when you don't like a suggestion, pick from the top 5 best-matched alternatives
- 🚫 **Blacklist** — mark any idea "never suggest again"; manageable in Settings
- 💝 **Special events** — countdown for her birthday and your anniversary, with 10 tailored ideas each and a prep checklist that adapts to the plan (book hotels, order cakes, commission gifts, etc.)
- ✍️ **Custom ideas** — add your own to any date tier; they get mixed into the rotation
- 🔥 **Streaks & points** — weekly streak counter, six levels from Starter to Iconic, earnable badges
- 📓 **Journal** — log memories with photos/notes, timeline view
- 🎨 **6 color themes** — coral / berry / sage / ocean / plum / sunset, previewable during onboarding and switchable anytime
- 💾 **Persistent** — everything saved to `localStorage`, nothing sent anywhere

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:5173.

## Build for production

```bash
npm run build
npm run preview
```

Static files land in `dist/` — drop them on any static host (Netlify, Vercel, GitHub Pages, Cloudflare Pages, S3).

## Tech

- **React 18** — function components + hooks
- **Vite** — dev server + bundler
- **No CSS framework** — inline styles, custom design system keyed to a theme palette
- **No backend** — `localStorage` for persistence, zero network calls
- Fonts loaded from Google Fonts: DM Serif Display (display), Nunito (body), Caveat (handwritten)

## Project layout

```
better-bf/
├── index.html              # Vite entry
├── package.json
├── vite.config.js
├── public/
│   └── heart.svg           # favicon
└── src/
    ├── main.jsx            # React mount
    ├── App.jsx             # router + root state (slim)
    ├── theme.js            # palettes + useTheme()
    ├── storage.js          # persistence (window.storage / localStorage)
    ├── data/
    │   ├── presets.js      # onboarding categories + love languages
    │   ├── ideas.js        # 112 seed ideas (big / biweekly / small)
    │   └── specialIdeas.js # birthday + anniversary pools
    ├── lib/
    │   ├── dates.js        # date utilities (Monday-based)
    │   ├── scoring.js      # idea-to-profile ranking
    │   ├── schedule.js     # 4-week plan generator + ideaById
    │   ├── specials.js     # next-occurrence math, labels, prep checklists
    │   └── streaks.js      # streak + points + level tiers
    ├── components/
    │   ├── primitives.jsx  # Btn, Chip, Heart, Blob, Sparkle, avatars, …
    │   ├── EmptyScreen.jsx
    │   ├── TabBar.jsx
    │   └── PhoneFrame.jsx
    └── screens/
        ├── Onboarding.jsx       # 6-step walkthrough
        ├── Home.jsx             # dashboard
        ├── BigDate.jsx          # monthly big-date detail
        ├── SwapPicker.jsx       # focused 5-option swap flow
        ├── SpecialEvent.jsx     # birthday / anniversary planner
        ├── ItemDetail.jsx       # biweekly + small detail
        ├── Ideas.jsx            # full browser (AI / browse / search / add)
        ├── Streaks.jsx
        ├── Profile.jsx          # edit her likes + special-event access
        ├── Journal.jsx
        └── Settings.jsx         # theme picker, replan, blacklist, reset
```

## Customizing the idea library

Edit `src/data/ideas.js` (or `src/data/specialIdeas.js` for birthday / anniversary). Each idea has:

```js
{
  id: 'bd_33',
  title: 'Your idea here',
  icon: '🎯',
  blurb: 'One-line description for date cards',     // optional on `small`
  duration: '3h',
  cost: '$60',
  tags: ['thai', 'romantic', 'cozy'],                // match keys
}
```

Tags are lowercased-substring-matched against her loves/likes/dislikes and love languages. For specials, add `prepDays: 14` so the UI can show prep-time warnings.

## AI-generated ideas (bio-powered)

The app has a 🪄 "Generate ideas from her bio" button on every Ideas screen. It calls Claude via `https://api.anthropic.com/v1/messages` with the user's freeform bio plus their profile to get 3 fresh, specific, bio-grounded suggestions.

**In the Claude.ai artifact runtime** this works out of the box — Anthropic's environment authenticates the request automatically.

**In this standalone Vite deployment**, the unauthenticated call to `api.anthropic.com` returns 401. To enable AI generation outside Claude.ai, stand up a small backend proxy that adds your `x-api-key` header, and point `src/lib/ai.js` at it. The app shows a friendly error message until you do, and the rest of the app (deterministic ranking, manual custom ideas, the whole planner) keeps working without it.

## License

MIT. Do whatever you want with it. Build something thoughtful.
