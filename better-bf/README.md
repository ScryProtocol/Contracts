# betterrr

A thoughtful assistant for being a better partner. It plans **one big date a month**, **a date every other week**, and **three small gestures a week** — all tailored to her likes, dislikes, and love languages. Tracks streaks, points, and special events like her birthday and your anniversary.

Built as a single React app with no backend. All data lives in your browser (`localStorage`).

![betterrr](public/heart.svg)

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

## Android and iOS deployment

This app is now wrapped with Capacitor v8. Native projects live in `android/` and `ios/`, and app icons/splash screens are generated from `assets/`.

```bash
npm install
npm run mobile:assets   # regenerate native icons/splash after changing assets
npm run mobile:sync     # build Vite and sync dist/ into Android/iOS
```

Android:

```bash
npm run android         # opens Android Studio
npm run android:debug   # builds a debug APK
npm run android:release # builds a release AAB; configure signing in Android Studio/Gradle first
```

Use a supported Android build JDK such as JDK 21, and make sure the Android SDK is installed and discoverable through `ANDROID_HOME` or `android/local.properties` (`sdk.dir=/path/to/Android/sdk`). Java 25 is currently too new for this Android Gradle stack.

iOS, from macOS with Xcode installed:

```bash
npm run ios       # opens Xcode
npm run ios:build # command-line release build; configure signing/team in Xcode first
```

Before store submission, update `appId` in `capacitor.config.json` to your final bundle/package id, then set signing, version/build numbers, screenshots, privacy labels, and store metadata in Google Play Console and App Store Connect.

For mobile AI generation, deploy `server.js` behind HTTPS and build the native app with:

```bash
VITE_API_BASE_URL="https://statechannel.org/api" npm run mobile:sync
```

Keep `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` server-side only. Set `CORS_ORIGIN` on the deployed server to allow the native origins, for example `capacitor://localhost,https://localhost`.

## React Native app

A React Native/Expo version lives in `native/`. It shares the existing planner, scoring, theme, idea, budget, cadence, and streak logic from `src/`, with its own native UI and AsyncStorage persistence.

```bash
npm run native:start      # Expo dev tools
npm run native:web        # run the Expo web target
npm run native:android    # build/run on Android
npm run native:ios        # build/run on iOS
npm run native:export:web # compile-check/export the web target
```

Install native dependencies from the native app folder if needed:

```bash
cd native
npm install
```

## Running with the backend proxy

This repo now includes a simple backend proxy at `server.js`.
It forwards `/api/anthropic/v1/messages` to Anthropic and injects your server-side `x-api-key` header.
OpenAI requests go through the server-side AI SDK (`ai` + `@ai-sdk/openai`) at `/api/openai/generate-text`, so the browser and mobile app never receive your OpenAI key.

```bash
export ANTHROPIC_API_KEY="sk-..."
npm start
```

Then open http://localhost:4173.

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

The app has a 🪄 "Generate ideas from her bio" button on every Ideas screen. It calls the configured AI provider with the user's freeform bio plus their profile to get fresh, specific, bio-grounded suggestions.

**In the Claude.ai artifact runtime** this works out of the box — Anthropic's environment authenticates the request automatically.

**In this standalone Vite deployment**, the app defaults to OpenAI through the `https://statechannel.org/api` server proxy, so the browser never receives your API key. Run it with:

```bash
export OPENAI_API_KEY="sk-..."
export VITE_OPENAI_MODEL="gpt-5.4"         # optional; defaults to gpt-5.4
export OPENAI_GENERATE_TIMEOUT_MS="180000" # optional; long plan calls stream keepalive chunks
npm run build
npm start
```

To use Anthropic instead, set `VITE_AI_PROVIDER="anthropic"` and `ANTHROPIC_API_KEY` on the proxy server.

For local Vite dev, the proxy also reads `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` from `.env`. Anthropic uses Vite's upstream proxy; OpenAI uses a Vite middleware backed by the AI SDK. Long OpenAI plan calls request a streamed newline-delimited JSON response so Codespaces and other gateways see keepalive chunks instead of timing out while the model is still working. The frontend reads `VITE_AI_PROVIDER`, `VITE_AI_MODEL`, `VITE_ANTHROPIC_MODEL`, `VITE_OPENAI_MODEL`, and optional OpenAI caps like `VITE_OPENAI_MAX_OUTPUT_TOKENS` and `VITE_OPENAI_GENERATE_TIMEOUT_MS`. The simulator also accepts unprefixed `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`, `OPENAI_MAX_OUTPUT_TOKENS`, and `OPENAI_GENERATE_TIMEOUT_MS`.

`VITE_API_BASE_URL` defaults to `https://statechannel.org/api`. Override it only when pointing at another backend proxy. The URL builder accepts either an origin or an `/api` base and avoids duplicating `/api`.

### AI simulator

Run the real `src/lib/ai.js` generation path from Node with:

```bash
npm run sim:ai -- --provider openai --model gpt-5.4 --mode ideas
npm run sim:ai -- --provider openai --models gpt-5.4,gpt-5.4-mini --mode both
npm run sim:ai -- --provider anthropic --model claude-opus-4-1-20250805 --dry-run
```

Use `--dry-run` to print the provider request payload and validate parsing without spending API calls.

The app still shows a friendly error message until the backend proxy is available, and the rest of the app (deterministic ranking, manual custom ideas, the whole planner) keeps working without it.

## License

MIT. Do whatever you want with it. Build something thoughtful.
