# betterrr — Marketing Spec

*A go-to-market and messaging brief for the betterrr app (codename `better-bf`).*
Grounded in the shipping product as of this writing. Assumptions are flagged **[ASSUMPTION]**; things to fix before they go in public copy are flagged **[VERIFY]**.

---

## 0. TL;DR

**betterrr** is a private, single-player app that turns "I want to be a more thoughtful partner" into an actual schedule: **one big date a month, a date every other week, and small gestures a few times a week** — all ranked against *her* real likes, dislikes, and love languages, each with a step-by-step checklist. It tracks streaks, points, and the countdowns to her birthday, your anniversary, and Valentine's. Everything lives on your phone. No account, no cloud.

The wedge: **most people don't lack love — they lack follow-through.** betterrr is the system that makes showing up the default.

---

## 1. Product Snapshot

| | |
|---|---|
| **Name** | betterrr (stylized lowercase, three r's) |
| **Codename / origin** | `better-bf` — "be a **better boyfriend**" |
| **Bundle id** | `me.keychain.betterrr` |
| **Category** | Lifestyle / Relationships (single-player planner) |
| **Platforms** | iOS + Android (Capacitor v8), web build, plus a React Native/Expo variant |
| **Price** | Free today; no paywall, no ads, MIT-licensed code |
| **Current tagline** | "thoughtful date planning that keeps showing up" |

**Core mechanics (verified in code):**
- **Onboarding (6 steps):** her name + key dates, then likes/dislikes across Food, General, Activities, Gaming, Movies/TV, Anime, Music, Places, Gifts, and Vibes, plus her **love languages**.
- **Auto-generated 4-week plan:** big date (default Saturday), up to two biweekly dates (Fridays), small gestures on Mon/Wed/Sat. **Cadence is tunable:** 0–2 biweekly dates, small gestures 3 / 5 / 7 days a week.
- **Tailored ranking:** ideas are scored by tag overlap with her profile — **loves ×3, likes ×1, dislikes ×−5, favorited +20** — with fuzzy two-way matching so "Italian pasta" matches an "italian" idea and vice versa.
- **Smart swap:** don't like a suggestion? Pick from the top 5 best-matched alternatives.
- **Blacklist:** mark anything "never suggest again."
- **Idea library:** **~315 hand-written date & gesture ideas** (60 big, 59 biweekly, 196 small) **+ 60 special-event ideas** — each with a real duration, cost, tags, and a **3+ step checklist**, tagged by audience (fem / masc / neutral). *(Note: the README still says "112 ideas" — stale. The shipping count is ~315 core + 60 special. **[VERIFY]** the exact number before quoting it, then fix the README.)*
- **Special events:** countdowns for her **birthday**, your **anniversary**, and **Valentine's Day**, each with tailored ideas and an **adaptive prep checklist** (book the hotel, order the cake, write the note, reserve the table…).
- **Custom ideas:** add your own to any tier; they mix into the rotation.
- **Streaks, points & levels:** weekly streak counter; points (big 300 / biweekly 100 / small 20 / special 500); six levels — **Starter 🌱 → Thoughtful ☕ → Attentive 💘 → Devoted 🌹 → Legendary 🔥 → Iconic 👑**; earnable badges.
- **Journal:** log memories with photos/notes in a timeline.
- **Private reminders:** local notifications (on-device).
- **Budget controls:** budget-aware ranking filters ideas to what you can spend.
- **Optional AI:** a "✨ Generate ideas from her bio" button calls an AI provider through a server proxy (API keys stay server-side) for fresh, bio-grounded suggestions. The whole app works fully without it.
- **Privacy:** all data in `localStorage`; **no account, no cloud, zero network calls** — except the optional AI request, if you turn it on.
- **Design:** the "Sweet on her" candy system — milk backgrounds, plum ink, puffy white "clay" cards that glow in their own color. **6 color themes** (coral, berry, sage, ocean, plum, sunset) + a dark mode + two **"for guys"** palettes (cobalt, midnight). Heart mascot.

**Gender framing — important:** the name and default voice lean "be a better boyfriend, tailored to **her**," but the product is **gender-flexible**: configurable pronouns, fem/masc/neutral idea audiences, masc gift options, and "for guys" themes. Marketing should *lead* with the high-intent primary persona while making it obvious the app flexes. (See §14 Risks.)

**[VERIFY] — "Nearby date spots":** the current landing page lists this as a feature, but there is **no geolocation / maps code** in the app. Either build it, or remove the claim from all public copy. Do not put it in the App Store listing as-is.

---

## 2. The Core Insight (why this exists)

Three truths the messaging is built on:

1. **The bottleneck isn't love — it's logistics and memory.** People in good relationships still default to the same takeout-and-a-show, forget what she actually likes, and scramble the week before her birthday. Intent is high; *systems* are missing.
2. **Consistency beats grand gestures.** A small thoughtful thing every few days compounds into something a once-a-year splurge can't touch. betterrr is engineered around *cadence*, not one big night.
3. **Thoughtfulness can be designed, not faked.** Tailoring to her real likes + a checklist for each idea means the effort is genuine and *easy to execute* — the app removes the friction, not the meaning.

**The enemy:** autopilot. Coasting. "I'll plan something soon." The promise: betterrr makes you the partner who actually, reliably, shows up.

---

## 3. Positioning Statement

> **For** people in committed relationships who *want* to be more thoughtful but keep defaulting to autopilot,
> **betterrr** is a private date-and-gesture planner
> **that** turns good intentions into a sustainable rhythm — tailored to your partner, with a checklist for every idea and a streak that rewards showing up —
> **unlike** generic "date night ideas" lists or shared couples apps,
> **because** it's personalized, scheduled, action-oriented, and 100% private (no account, no cloud, no need for your partner to install anything).

**One-sentence version:** *betterrr is the private app that schedules thoughtfulness — tailored dates and small gestures, with the follow-through built in.*

---

## 4. Target Audiences (Personas)

**P1 — "The Good-Intentions Guy" (primary).** 25–40, 1+ years in. Loves her, means well, but plans the same three things and feels a low hum of guilt about it. Wants a system that tells him *what to do and how*, without a lecture. **This is who the App Store screenshots and ad creative speak to first.**

**P2 — "The Long-Haul Partner."** 30s–40s, married or years deep. Fighting routine and complacency; wants to keep the spark without reinventing himself. Sold by *cadence + streaks* ("don't let the months blur together").

**P3 — "The Date-Panic Gifter."** Knows the birthday/anniversary is coming and freezes every time. Sold by *special-event countdowns + adaptive prep checklists* ("never scramble for her birthday again").

**P4 — "The Planner Partner" (secondary, any gender).** Someone (often women, or any-gender partners) who wants to plan *for* their partner. The product flexes (pronouns, masc ideas, "for guys" themes) — so don't wall them out, but don't dilute the P1 hook to chase them either.

---

## 5. Value Proposition & Differentiators

**The promise:** *Become the partner who actually shows up — without it being a second job.*

| # | Differentiator | Why it wins | Proof in product |
|---|---|---|---|
| 1 | **Tailored, not generic** | It's *her* plan, not a listicle | loves ×3 / likes ×1 / dislikes ×−5 ranking; love languages; smart swap |
| 2 | **A rhythm, not a one-off** | Consistency is the whole point | 1 big/mo + biweekly + weekly gestures, tunable cadence |
| 3 | **Follow-through is built in** | Removes the "now what" friction | 3+ step checklist on every idea; reminders; streaks/points/levels |
| 4 | **Radically private** | No surveillance, no awkward shared app | local-only storage, no account, no cloud |
| 5 | **Single-player** | Works even if she never sees it | nothing to install on her side; it's *your* tool |
| 6 | **Specials, handled** | Kills the annual panic | birthday/anniversary/Valentine's countdowns + adaptive prep |
| 7 | **Concrete & affordable** | Every idea has cost + duration + steps | budget-aware ranking; 315+ costed ideas |

---

## 6. Messaging Framework

### Taglines (lead candidate first)
1. **"Be the partner who actually shows up."**
2. "Thoughtful, on a schedule."
3. "Big dates, small gestures, zero guesswork."
4. "Love is consistent. So is betterrr." *(current site uses "date planning that keeps showing up" — keep as the descriptive subhead)*

### Elevator pitches
- **15s:** "betterrr plans your love life for you — a big date a month, little dates in between, and small gestures all week, picked for what *she* actually likes. It's private, lives on your phone, and keeps a streak so you actually keep it up."
- **60s:** "Most of us don't have a love problem, we have a follow-through problem. betterrr fixes that. You tell it what she's into — her favorite food, activities, love languages, the dates that matter — and it builds a four-week plan: one big date, a couple of mid-week ones, and small gestures a few times a week. Every idea comes with a checklist so you know exactly how to pull it off, and reminders so you don't forget. It counts down to her birthday and your anniversary and walks you through the prep. It keeps a streak and levels you up as you go — Starter to Iconic. And it's completely private: no account, no cloud, nothing leaves your phone. She never has to install a thing. You just start showing up."

### Headline bank (ads / social / store)
- "You love her. Now schedule it."
- "315+ date ideas, ranked for *her*."
- "Never scramble for her birthday again."
- "From 'we should do something' to a plan, in 60 seconds."
- "Small gestures, three times a week. Watch what happens."
- "A streak you'll actually want to keep."
- "Private by design. She never has to know it exists."
- "Starter → Thoughtful → Attentive → Devoted → Legendary → Iconic."

### Feature → Benefit translation (always lead with the right-hand column)
| Feature | Say this instead |
|---|---|
| Tag-overlap ranking | "Every idea is picked for what *she* actually likes" |
| 4-week auto-plan | "Your next month is planned in under a minute" |
| Per-idea checklist | "You always know exactly how to pull it off" |
| Streaks / points / levels | "Showing up becomes a habit you can see" |
| Special-event prep | "Birthdays and anniversaries, handled weeks ahead" |
| localStorage / no account | "It's yours alone — no sign-up, nothing in the cloud" |
| Smart swap / blacklist | "Don't like a pick? One tap to a better one" |

### Objection handling
- *"Isn't gamifying romance kind of cold?"* → The streak isn't a score *on her* — it's a mirror on *you*. It rewards consistency, the thing that actually makes people feel loved.
- *"Won't it feel canned/fake?"* → It's tailored to her and gives you the steps; the thought is yours, the logistics are ours. You'd plan these things if you had the time — now you do.
- *"Do we both need it?"* → No. It's *your* private tool. She never has to install anything.
- *"Is my relationship data safe?"* → It never leaves your phone. No account, no cloud. (Caveat honestly: the *optional* AI idea-generator sends her bio to a server to generate suggestions — it's off unless you use it.)

---

## 7. Brand Voice & Tone

**Persona:** a sharp, warm friend who's great at this stuff and is rooting for you — *a calm coach, not a nagging app.*

**Do:** be plainspoken, encouraging, specific ("handmade pasta at a neighborhood trattoria," not "a romantic dinner"), a little playful, confident. Short sentences. Second person ("you," "her").

**Don't:** be saccharine or greeting-card cheesy, guilt-trip ("don't be a bad boyfriend"), get clinical/therapy-speak, or imply you're "tricking"/"hacking" her. Never transactional ("earn her affection").

**Litmus test:** would a thoughtful 32-year-old guy screenshot this and *not* feel embarrassed? If it's too cute or too preachy, cut it.

---

## 8. Visual Identity (for marketing assets)

Pull straight from the in-app "Sweet on her" candy system so ads and store match the product:
- **Surfaces:** milk/cream backgrounds; puffy white "clay" cards with soft colored drop-shadows (the card glows in its own hue).
- **Primary palette:** bubblegum pink + warm coral (default `coral` theme). Show off theme range (berry, sage, ocean, plum, sunset) in a "make it yours" beat; show **cobalt/midnight "for guys"** to signal it's not pink-only.
- **Type:** DM Serif Display (headlines), Nunito (body), Caveat (handwritten accents). Mirror these in marketing.
- **Mascot:** the heart. Use it as a friendly through-line, not a gimmick.
- **Motion:** gentle, bouncy, "soft clay" — never frantic.
- **Mood words:** warm, tactile, sweet-but-not-juvenile, calm, confident.

---

## 9. Competitive Landscape

| Player | What they are | betterrr's contrast |
|---|---|---|
| Paired / Lasting / Agape | Couples apps: quizzes, prompts, therapy-adjacent content; both partners install | betterrr is **single-player, action-first** — it plans *and* tells you how, no shared account |
| "Date night ideas" lists / Pinterest / blogs | Static, generic inspiration | betterrr is **tailored + scheduled + tracked** — not a list you forget |
| Generic reminder/calendar apps | You do all the thinking | betterrr **brings the ideas and the checklist**, not just a nag |
| Honeydue / Cupla (shared logistics) | Couples calendars/finance | Different job; betterrr owns **thoughtfulness & follow-through** |

**The open lane:** a *private, single-player, execution-focused* thoughtfulness coach. Most competitors are shared, content-heavy, or inspiration-only. betterrr's "you don't even need her to install it" + "every idea has a checklist" + "no cloud" combination is genuinely differentiated.

---

## 10. Channels & Go-To-Market

**Priority order:** ASO → short-form social → Reddit/community → Product Hunt → content/SEO → referral.

1. **ASO (primary).** It's an app; search + store conversion is the main funnel. See §11 for ready copy. Iterate keywords from real search terms post-launch.
2. **Short-form video (TikTok / Reels / Shorts).** Highest-leverage organic channel for this audience. Content pillars:
   - **"POV: you became the boyfriend who plans"** transformations.
   - **Screen-record demos** — onboarding → instant plan → checklist → marked done.
   - **"Green flag" / relationship-creator collabs** (seed to couple/relationship creators).
   - **"Things to do for her birthday that aren't flowers and dinner."**
   - **Privacy angle** for the tech-leaning crowd ("a relationship app with no account and no cloud — wild").
3. **Reddit / communities (value-first, not spammy).** r/relationship_advice, r/relationships, r/marriage, r/DatingOverThirty for value posts; r/androidapps, r/AppHookup, r/privacy for the local-only angle. Lead with helpful content, mention the app as the tool you built.
4. **Product Hunt launch.** Angle: "A private, no-account app that schedules thoughtfulness." Privacy + "single-player relationship app" is a PH-friendly hook.
5. **Content / SEO.** Blog posts that map to search intent and funnel to the app: "date ideas by love language," "what to do for her birthday," "small ways to be a better partner," "date night ideas on a budget." Each ends in a download CTA.
6. **Referral / word of mouth.** Shareable "my streak" / "this month's plan" cards (built to *not* leak private profile data — share the achievement, not her info).

---

## 11. App Store / Play Store Listing (ready-to-use copy)

> Character limits noted. Trim to fit each store. Remove "Nearby date spots." Confirm the idea count before publishing.

**App title (iOS ≤30):** `betterrr: Be a Better Partner` *(29)*
**Subtitle (iOS ≤30):** `Plan dates. Keep showing up.` *(28)*
**Promotional text (iOS ≤170):** `Your next month of dates and little gestures — planned for what she loves, with a checklist for each. Private, on your phone. No account.`
**Keywords (iOS ≤100):** `date night,date ideas,relationship,couples,boyfriend,anniversary,love language,reminder,gesture,plan`
**Play short description (≤80):** `Tailored date plans, small gestures & reminders that keep you showing up.` *(73)*

**Long description (both stores, trim to 4000):**

```
You don't have a love problem. You have a follow-through problem.

betterrr turns "I should plan something" into an actual plan — a big date
a month, a date every other week, and small gestures a few times a week,
all picked for what SHE actually likes.

Tell it her favorite food, the things she's into, her love languages, and
the dates that matter. betterrr builds your next four weeks and gives you a
step-by-step checklist for every single idea — so you always know exactly
how to pull it off.

• 300+ hand-written date & gesture ideas, ranked for her
• A tunable rhythm: one big date a month, biweekly dates, weekly gestures
• A checklist for every idea — duration, cost, and the exact steps
• Countdowns + prep for her birthday, your anniversary, and Valentine's
• Don't like a pick? One tap swaps it for a better match
• Streaks, points, and six levels — from Starter to Iconic
• A journal for the memories you make
• Private reminders so nothing slips
• Six color themes (and a few made for guys)

Private by design: everything lives on your phone. No account, no cloud,
nothing sent anywhere. She never has to install a thing — it's your tool.

Stop coasting. Start showing up.
```

*(If/when you add the optional AI idea generator to the public build, add one honest line: "Optional: generate fresh ideas from her bio with AI — off unless you turn it on.")*

---

## 12. Screenshot / Creative Plan

Phone screenshots, in order, each with a 2–4 word overlay headline. Use real screens:

1. **Home / this-week plan** — "Your month, planned." *(hero shot)*
2. **Onboarding likes/love-languages** — "Tailored to her."
3. **Big-date detail with checklist** — "Every step, handled."
4. **Swap picker** — "Don't like it? Swap it."
5. **Special event countdown + prep** — "Never miss her birthday."
6. **Streaks / levels** — "Keep the streak."
7. **Theme picker** — "Make it yours."
8. **Privacy/Settings beat** — "No account. No cloud."

Also produce: a **15–20s app-preview video** (onboard → instant plan → checklist → mark done → streak ticks up) and a **square + vertical ad cut** of the same.

---

## 13. Funnel & Metrics

**Funnel:** Impression → Install → Onboarding complete → First item marked done → 2-week active → 4-week streak.

**North-star metric:** *% of activated users who complete ≥1 small gesture in two consecutive weeks* — the "habit formed" signal, and exactly what the streak engine measures.

**Supporting KPIs:** store conversion rate, onboarding completion %, time-to-first-plan, D1/D7/D30 retention, % reaching each level, swap usage (idea-relevance proxy), special-event prep completion.

**Instrumentation note:** the app is local-only by design, so analytics must be privacy-respecting (or opt-in). **[ASSUMPTION]** there's no analytics SDK today; decide deliberately — adding tracking conflicts with the "nothing leaves your phone" promise. Prefer aggregate/opt-in only, and keep the claim honest.

---

## 14. Risks, Sensitivities & Guardrails

1. **Gendered framing.** "Be a better boyfriend / tailored to her" is the high-intent hook but can alienate. *Mitigate:* keep pronouns + masc/neutral ideas + "for guys" themes visible in copy and screenshots; never imply it's pink-only or men-only.
2. **"Gamifying romance" can read as cynical.** *Mitigate:* frame streaks/points as a mirror on *your* consistency, never a score *on her*. Avoid any "earn her love / hack her" language.
3. **Privacy claims must be exact.** "Nothing leaves your phone" is true *except* the optional AI call. *Mitigate:* always caveat the AI feature; never overclaim.
4. **Unsupported "Nearby date spots" claim.** No geolocation in code. *Mitigate:* build it or cut it everywhere. **[VERIFY]**
5. **Stale stats.** README says "112 ideas"; real is ~315 + 60. *Mitigate:* confirm and standardize one number across README, store, and ads. **[VERIFY]**
6. **App-store relationship-app scrutiny.** Keep messaging about *effort and thoughtfulness*, never manipulation.

---

## 15. 30 / 60 / 90-Day Plan

**Days 0–30 — Foundation & soft launch.**
Fix listing honesty (idea count, drop "nearby"), finalize ASO copy + keywords, capture the 8 screenshots + preview video, ship to both stores, decide the analytics/privacy stance, seed 10–15 short-form videos, prep Product Hunt assets.

**Days 30–60 — Launch & learn.**
Product Hunt launch; value-first Reddit posts; seed 5–10 relationship/couple creators; start the SEO posts (love-language + birthday intent); iterate ASO from real search terms.

**Days 60–90 — Scale & decide.**
Stand up the content engine, ship shareable streak/plan cards for referral, evaluate a one-time **"Pro" unlock** (extra themes / AI generator / idea packs) vs. staying free, and localize for the top 1–2 non-English markets if retention supports it.

---

## 16. Open Decisions (made a call, flag for the owner)

- **[ASSUMPTION]** Free-forever vs. one-time Pro unlock — spec assumes free at launch, Pro evaluated at day 60. No subscription (it would clash with the privacy/no-account ethos).
- **[ASSUMPTION]** Primary persona = P1 "Good-Intentions Guy." If the real target is any-gender planners, soften the "boyfriend/her" hook and the screenshots accordingly.
- **[VERIFY]** Exact idea count; **[VERIFY]** kill or build "Nearby date spots"; **[VERIFY]** whether the optional AI generator ships in the public store build (changes the privacy copy).
```
