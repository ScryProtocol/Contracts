# chow — UX plan

Date: 2026-11-10. Scope: what people see and do in `chow/` at `11e12a1` (the committed build). It sits beside
`PLAN.md` (round two), which covers safety, operations, mail and speed, and which this file leaves as it is. Where an
item here is the same work as one there, its number is given ("PLAN 4.1") and this file carries the fuller
specification: do it once, and record it in both ledgers.

How it was made: round two's 316 phone-size screenshots, looked at again screen by screen; the client code read for
every finding; and new measurements on a throwaway copy of the built Worker with one seeded group of five accounts
(the owner, a cook, a couple on a paid spot, a member who joined today, and someone with no group): what is on screen
before any scrolling at three phone sizes, how long and how wordy each tab and sheet is, the path from an invite link
to a request, and what one tap costs. Production was never contacted. Each finding says how it is known:
**measured** (run on Nov 10; scripts, output and captures in `/workspaces/chow-audit-2026-11-10/ux2/`, outside the
repository, on this machine only), **shot** (a screenshot in `/workspaces/chow-audit-2026-11-10/ux/shots/`, by name)
or **read** (in the code, at the line given).

Sizes as in `PLAN.md`: S is under half a day, M one to two days, L three or more.

## Progress

A row means the item's "done when" holds on `main`.

| Landed | Commits |
| --- | --- |
| E, PLAN 3.5's push half: notifications offered after someone's first answer (or a host's yes), never on first visit, with "Every dinner in your calendar" beside the offer; iPhones outside the home screen told how to get there, once; the switch and a test in the household sheet. Not done: the home-screen hint on the second visit for everyone else | `7423e6c` |

**Still open:** everything below but the push half of E's PLAN 3.5.

## The short answer

chow looks finished and reads like a rulebook. The drawing, the colours, the voice of the copy and the care in the
rules are its strengths, and nothing below changes them. Five things get in people's way, in this order:

1. **Home puts chores above dinner.** The Week tab opens on the To do list. On a 375 × 667 or 360 × 640 phone the
   buttons on tonight's card are under the tab bar for every kind of member, and someone who joined today does not
   see tonight's dinner at all.
2. **Every screen explains the rules.** One paragraph about paid spots and swaps is printed on five screens. People is
   590 to 667 words and about five screens long; Money is 229 to 270 words when nobody owes anything.
3. **Getting in is long.** From an invite link to a request is five screens, a recovery code to save, a household
   form with the wrong name filled in, and two hunts for a button below the fold. Starting a group is 3.3 screens and
   nine fields, with Create 1,949 px down.
4. **The app loses your place.** Back leaves the app; a tap outside a half-written dinner throws it away; every tab
   switch returns to the top; the message that confirms a tap lands on the buttons just tapped.
5. **Nothing happens unless someone opens it.** No reminder, no cutoff, no push. That is `PLAN.md` Phase 3 and stays
   there; section E says what the screens need from it.

Tracks A to D fix the first four in about five working weeks for one person. None of it needs a new feature, a
redesign or a change to the rules.

## First, from PLAN.md

Four of its Phase 0 items are the worst experience on offer and come before anything in this file:

- **PLAN 0.0**: the working tree does not compile, so nothing can land.
- **PLAN 0.2**: the built Worker serves every picture, the icons and the map library as empty files (measured again
  today: `mascots/simmer.svg` and `vendor/leaflet.js` answer 200 with 0 bytes). If production runs this build, chow has
  no characters and no map.
- **PLAN 0.6**: "Email me a reset link" cannot be submitted, and closing the recovery-code step loses the code.
- **PLAN 0.3 and 0.4**: mail that leaves. C2 and C5 below depend on it.

## Measured today, and the target

All at 390 × 844 unless a size is given. The same scripts print the "today" column again after each change.

| What | Today | Target |
| --- | --- | --- |
| The buttons on tonight's card, on screen before scrolling, at 375 × 667 and 360 × 640 | no, for all four members at both sizes | yes, for all |
| The same at 390 × 844, for a member who joined today (four To do rows) | no: buttons at y 831, tab bar at 761 | yes |
| Week tab, any member | 2.6 to 2.9 screens, 218 to 267 words, 23 to 29 controls | 1.6 screens, 130 words |
| Answering three dinners | three sheets, or six taps (open each card, then answer) | three taps, no sheet |
| People tab | 4.6 to 5.3 screens, 590 to 667 words | 2 screens, 250 words |
| A host's invite link, and Group settings | 2,360 px and 3,666 px down People | on the first screen |
| Money with nothing owed | 1.8 screens, 229 to 270 words | one card, 60 words |
| Invite link to "request sent" | 5 screens; the button is 323 px, then 808 px, below the fold | 3 screens, button always in reach |
| First-run household form | 2.2 screens, 4 text fields, 3 pickers, "Your household" prefilled as the name | 1 screen, 2 fields, empty name |
| Start a group | 3.3 screens, 516 words, 9 fields, Create 1,949 px down | 3 short steps, 5 required inputs |
| Back with a sheet open | leaves the app | closes the sheet |
| A tap outside a half-written dinner | sheet closes, text gone | text kept |

## What to keep

The characters and the pastel worlds. The voice ("See you at the table on Tuesday."). Failure copy that says what
happened, beside the control, with the draft kept. "Nothing changes until you choose" on Can't make it, and the "when
you save" preview on the usual week. Privacy said where it matters ("Only approved members of the group see it").
Focus handling in sheets. The week's menu as text to copy. Undo on a hidden To do row. "Show it on the map?" as its
own step.

## Five rules for the changes

1. **Dinner first.** Each screen answers "what's for dinner, am I in, what do I do" before anything else.
2. **Once.** A dinner, a debt and an action each appear in one place on a screen, under one name.
3. **The number, then a link to the rule.** "You owe Ada £12", not how shares are worked out.
4. **Decide for people and let them change it.** Ask only what cannot be guessed, at the moment it matters.
5. **Keep their place.** Back, a link, a tab switch or a slip of the thumb never costs what they were doing.

## At a glance

| | What | Size | Why here |
| --- | --- | --- | --- |
| T | The measurements become tests | S to M | every "done when" below leans on them |
| A | Dinner first: the Week tab | about 6 days | the screen everyone opens every day |
| B | Fewer words: the number, then the rule | about 7 days | what makes chow feel hard |
| C | The first ten minutes | about 7 days | where new people fall out |
| D | Keep their place | about 5 days | small, and felt at once |
| E | The week runs itself | PLAN Phase 3 | the largest gap; needs mail first |
| F | Cooking, eating, paying | PLAN Phase 5 | what a settled group asks for |
| G | Reach | PLAN Phase 8 | other eyes, other screens |

## T — The measurements become tests (S to M)

`tests/e2e/smoke.spec.ts` already drives a real browser. Add `tests/e2e/ux.spec.ts` beside it, seeded through the API
as `ux2/seed.mjs` does, asserting the table above: the answer control inside the viewport and above the dock at
360 × 640; a word budget per tab and sheet from `innerText`; no toast rectangle crossing a button; the invite path in
three screens; Back closing a sheet. Each item below turns one assertion from "expected to fail" to passing. Done when
the file runs in CI and a change that pushes tonight's buttons under the dock fails it.

## A — Dinner first: the Week tab

`WeekView` renders To do, then tonight, then the week strip, then "Your week", then a card a night
(`app/components/week-view.tsx:712-737`). What it should be:

```
 ELM STREET SUPPERS ▾                                  (you)
 Up late, Eve
 ┌ tonight ─────────────────────────────────── 3 plates ┐
 │ Red lentil dal, rice and cucumber salad              │
 │ Ada · 7 pm at Ada’s kitchen · pick up from 6         │
 │ Contains dairy                                       │
 │ [ At the table ]  [ Pick up ]  [ Skip ]              │
 │ Details · Add to calendar                            │
 └──────────────────────────────────────────────────────┘
 2 things need you · Approve Bo                         ›
 This week · you’re in, cooking Thursday              ‹ ›
 Wed 11  Leek and potato pie · Ada   [Table][Pick up][Skip]
 Thu 12  Mushroom and barley stew · you        3 plates  ›
 Fri 13  Open night              [I’ll cook][Ask for dinner]
```

- **A1 Tonight on top, its answer in reach (M; PLAN 4.1).** Measured at 375 × 667, where the tab bar starts at
  y 584: with two To do rows tonight's card starts at 401 and its answer buttons sit at 675 to 724; with four rows
  (anyone who joined today) the card starts at 575, nine pixels of it showing (`ux2/shots/A-week-eve-375x667.png`). Put
  `UpNext` first. To do becomes one line under it ("2 things need you · Approve Bo") that opens the list, and counts
  only what is waiting on this person: requests, asks and offers, money to confirm or pay, a menu to add
  (`app/lib/todo.ts:53-86`). Rows for a dinner already answerable on screen go (`:88-91`). The setting-up rows (invite,
  claim, food notes, usual week, `:93-103`) move to a "Getting started" card under the week, there until done or put
  away. Trim the card so the answer sits within its first 300 px: one line for who, when and where, the allergen chip,
  the control, then Details and Add to calendar. Done when `ux2/measure.mjs` prints `heroActionVisible=true` on all
  twelve lines.
- **A2 Answer the week without opening anything (M).** A folded night card has no answer control: it appears only
  once the card is opened (`week-view.tsx:650-667`; measured). A To do row "Answer for Wednesday" opens the details
  sheet, where the control is 5 px under the fold at 390 × 844 and 161 px under at 375 × 667, and focus lands on the
  Google Maps link (measured). Show the three-way answer on every folded card that has a cook; the rest of the row
  still opens the card. A couple's "who's eating" row appears once they pick, as now. Done when a member answers three
  dinners in three taps and no sheet opens.
- **A3 Each thing once (S to M).** Tonight's dinner is on the screen three times: a To do row, the tonight card and
  its own card in the list (shot `66b-bo-week-1` to `-3`). The five pots of the week strip and the five cards under
  them say the same thing. "Your week" is a card with a paragraph (`week-view.tsx:392-443`). Tonight's row in the list
  folds to a pointer; with A2 the list is the glance, so the pots go or shrink to dots in the week's header; "Your
  week" becomes one line under that header ("You're in, cooking Thursday" or "Not in yet · I'll cook · Pay or owe")
  whose tap opens the explanation. Done when the Week tab is within 1.6 screens and 130 words for the seeded member.
- **A4 A switcher that says what it is (S).** The only way to another group or to the map is a round button with two
  arrows and no label; the group's name is 11.5 px above the greeting (`app/chow-client.tsx:293-305`). Make the name
  the switcher (name and a chevron, 44 px tall) and drop the arrows; "Find more groups" stays inside Your groups. Done
  when someone in two groups can switch from the title on any tab.
- **A5 The cook's card on the day (S; leads into PLAN 5.1).** On the day, the cook's card says "Cook for 4: you and 3
  at the table"; who they are, who has not answered and every food note are one sheet away (`CookPanel`,
  `week-view.tsx:151-190`). Put those lines on the card for the dinner you cook today and tomorrow, with Nudge beside
  "No answer". Done when headcount, names and food notes are readable from the first screen on the day.
- **A6 A confirmation that does not sit on what was tapped (S; part of PLAN 8.1).** The toast is fixed 96 px above
  the bottom for 4.2 s whatever its length (`app/globals.css:366`, `chow-client.tsx:86`). Measured after an answer:
  it covered "Eat together", "Pick up" and "Skip" (`ux2/shots/D-toast-slow.png`); it covers "Keep it invite only"
  (shot `42-show-it-on-the-map`) and the main button of Ask for dinner (shot `73-bo-ask-for-dinner`). Where the
  control itself shows the result (a pressed segment, a chip), send no toast. Otherwise show it at the top, under the
  header, for 4 s plus 50 ms a character up to 8 s, held while touched. Done when no toast overlaps a button, in T.
- **A7 The tap shows at once (S to M; PLAN 6.4).** The control dims until a POST and a full reload return: 97 ms
  here, 410 to 430 ms at 150 ms round trip for a week-old group whose reload is 2.7 KB (measured); `PLAN.md` puts the
  reload at 692 KB for a year-old one. Show the tapped answer at once and put it back with the inline error if the
  save fails (the error path is there, `app/components/rsvp.tsx:118-119`). Done when the pressed state changes in the
  frame of the tap, and offline it returns and says so.

## B — Fewer words: the number, then the rule

- **B1 One page for the rules (M; PLAN 4.9).** `nightPayHelp` (`app/components/kit.tsx:261`) and the paid-spot
  paragraph around it are printed in the group sheet (`discovery.tsx:547`), People (`people-view.tsx:359`), Money
  (`social-views.tsx:614`), Pay or owe (`group-sheets.tsx:366`) and the group form (`group-form.tsx:318`). Measured:
  the sheet an invited stranger opens is 218 words; Pay or owe is 207; group settings 577. Write one "How
  this group works" sheet from the group's settings and link it from those five places. Each of them keeps only the
  line that is true for this person now, with the sums done: "A paid spot is £20 a week. This week that is £4 a night
  to whoever cooked." Budgets, checked in T: group sheet 90 words above its button, Pay or owe 90, Money with nothing
  due 60, Group tab 250, Start a group 220 across its steps. Done when the budgets hold and the paragraph beginning
  "A paid spot is" exists once in the client.
- **B2 Money as one line a person (M; PLAN 5.8).** Money opens on two totals, lists the same debt under "Coming up"
  and again under "Breakdown" (shots `93-ada-money-1` to `-3`), and always prints "Owed nights" and "Paid spots" with
  their rules (`social-views.tsx:494-495`, `:607-650`): with nobody owing anything, three members read "All square"
  and then 229 to 270 words (measured). Lead with a line for each person, net: "You owe Ada £12", with Pay (their
  "how to pay me" note, opened when it is a link) and "I've paid"; "Bo owes you £20", with "Mark received". Coming up
  folds to one line with its total. Owed nights show only when one exists. The week's breakdown stays below as
  history. Done when "all square" is one card under 60 words and a debt appears once.
- **B3 People becomes Group; what is yours moves to You (M; second half of PLAN 4.9).** People holds, in order: the
  table, requests, households, how you take part, your usual week, your calendar, your recipes, the invite link, how
  the group works, cook locations, settings, close or leave, sign out (`people-view.tsx:176-431`). Measured for a host:
  the invite link is 2,360 px down and Group settings 3,666 px down a 4,483 px page. The tab becomes **Group**:
  households with any requests on top, Invite (hosts), "How this group works" (the link from B1), places, settings
  (hosts), leave or close. The avatar's sheet becomes **You**, in two parts: "In Elm Street Suppers" (how you take
  part, usual week, your cook location) and "Your account" (who's eating and food notes, how to pay you, calendar,
  recipes, email, password, light or dark, your data, sign out). Done when the Group tab is within two screens, a
  host's Share invite and Group settings are on its first, and nothing about "you" is on it.
- **B4 One name for each thing (S to M).** Read off the screens: taking a night is "I'll cook", "I'll cook Tuesday",
  "Cook Tue", "Claim Tuesday", "Claim the first night" and "Grab a night"; eating in is "Eat together", "Table at
  7 pm", "At the table" and "Dinner at"; taking it away is "Pick up", "Pickup", "to go" and "Plate saved for pickup";
  being in for a week is "covered", "in" and "cover"; someone cooking your night is "swap", "cover", "in your place",
  "take over", "release" and "give up". Keep one each, held in `app/lib/words.ts`: "I'll cook Tuesday"; "At the
  table", "Pick up", "Skip"; "You're in this week"; "Swap" when someone takes it, "Give up" when nobody has. Done when
  a test that searches the components for the retired words passes.
- **B5 Simple groups stay simple (M).** Friends who all cook need no price, no cover, no owed nights and no Money
  tab, and still get all four (Money is 229 words for a cook with nothing in it; measured). Show what a group uses: the
  Money tab once the group takes paid spots or anything is owed; "Owed nights" once one exists; Start a group opens
  on "Everyone cooks", with paid spots a switch. And the owner: `createGroup` leaves the owner's own role unchosen
  (`app/lib/domain.ts:868`), so the person who has just made a group, alone in it, reads "You're not in yet … or owe a
  night to the cook" on Week and "You joined before people chose" on People (measured;
  `ux2/shots/E-new-host-week.png`). The owner starts as a cook and can switch. Done when a cooks-only group shows no
  price and no "owe" until something is owed, and a new owner's week reads "You're in as a cook".

## C — The first ten minutes

Today, for someone a friend invited: the group sheet (1.3 screens; button 323 px down) → "Sign in to request" →
a sheet that opens on "Welcome back" → Create account → a recovery code to copy or download → a household form of 2.2
screens → the group sheet again, from the top, with the button 808 px down and greyed out until a choice is made →
wait for a host, with nothing said about how the answer will arrive (measured, `ux2/sheets.mjs`).

- **C1 An invite is one screen (S; PLAN 4.4).** The sheet says the group's name, its nights, its food and its price
  in four short lines, links "How this group works" (B1), and keeps its one button in a bar at the bottom. Arriving by
  an invite or by Start a group, the account sheet opens on Create account (`app/components/email-auth.tsx:36` starts
  on sign-in for everyone; shot `195-new-person-on-signin-tab` is the result). After signing up, come back to the
  request itself (how you'll take part, hello, send), not the top of the sheet; where a group takes one role, do not
  ask. Done when invite link to "request sent" is three screens with no scrolling for a button.
- **C2 An account is an email and a password (S to M; after PLAN 0.3 and 2.1).** Every sign-up stops on "Save your
  recovery code" (shots `15-auth-recovery-code`, `32-recovery-code-shown`), written when chow sent no mail. Where mail
  is on, skip it: "Forgot your password?" sends a link. Keep "Make a recovery code" under You, and keep the step for
  deployments with no mail. Done when sign-up is one form and one tap where mail is set.
- **C3 Who's eating: names and food notes (S; PLAN 4.7).** Measured: 4 text fields and 3 pickers over 2.2 screens;
  the name arrives filled with "Your household" (`app/api/chow/route.ts:113`) and "Name your group sees" with "Your";
  everyone starts as Simmer on yellow (`app/components/profile-form.tsx:40-41`), so a new group is a row of the same
  face (shot `113-ada-people-1`). First run asks just me or two of us, the names (empty, required) and food notes.
  Deal a character and colour not yet used in the group being joined, and show it with "Change". Ask "How to pay you"
  the first time someone owes them, in Money. Done when the form is one screen and two new households never share a
  face by default.
- **C4 Ask once how you usually eat (S to M).** The usual week already books people in ("Join other dinners
  automatically"), behind a To do row and a 135-word sheet whose Save stays off until a cooking night, or none, is
  picked; until then a new member gets a To do row for every dinner (the member who joined today has four rows, three
  of them dinners; measured). Ask in the request step, or on first arrival: "At the table", "Pick up" or "I'll say
  each time". It saves `plan.join`, and the "when you save" preview becomes the confirmation ("Booked in for Wed and
  Thu"). Done when someone who chose "At the table" has no dinner waiting for an answer.
- **C5 A request that is answered, and a yes that starts now (S to M; PLAN 3.3 and 4.2).** After asking, the card
  says "the hosts will reply here" and nothing more; a yes is a toast if the app happens to be open. A couple approved
  mid-week on a paid spot reads "Neither of you is in this week yet" on tonight's card (measured; their spot starts
  the next Monday). Say how the answer comes ("We'll email you at … when Ada answers"); put the request at the top of
  the host's Group tab and in "needs you"; let approval start the spot this week in one tap; greet the first visit
  after a yes with tonight's card and its answer, not a toast. Done when an asker with the app closed hears within
  five minutes, and the first screen after joining can be answered.
- **C6 Starting a group in three short steps (M; PLAN 4.5).** Measured: 3.3 screens, 516 words, nine fields; Create
  is 1,949 px down; problems show one at a time beside it (`app/components/group-form.tsx:139-152`; shots
  `36-group-form-empty-submit`, `37-group-form-no-area-submit`); a time zone picker faces everyone; searching
  "Peckham" offers Jamaica, Oklahoma and Colorado beside London (shot `39-area-search-results`). Step one, your table:
  name, dinner nights, what the group cooks. Step two, where: the kitchen's address and its neighbourhood, with the
  search leaning to the device's country; skippable until the first dinner or until listing on the map. Step three,
  how it works: everyone cooks, or cooks and paid spots (the price appears), who it is for, how many. The time zone
  comes from the device, the colour is dealt, both live in settings. Then "Show it on the map?" as now, then C7. Done
  when a group exists after three screens and at most five required inputs, and "it takes two minutes" is true by
  stopwatch.
- **C7 Inviting is sharing (S).** To do's "Invite people" copies the link and says so (`app/components/todo.tsx:124-126`);
  the phone's share sheet is offered only from People (`people-view.tsx:117`). Use the share sheet wherever it exists,
  straight after a group is made and from "Getting started", with a line of text ("Join Elm Street Suppers on chow").
  One decision for the owner, not taken here: a link that lets people straight in for a week, for hosts inviting
  people they know; today every invited person still waits for a yes.
- **C8 A front door for how people arrive (S to M; with PLAN 4.8).** The landing's main button is "Find a group
  nearby" and its first card on a quiet site is "No groups on the map yet" (shot `03-landing-phone`). The map shows
  twelve practice groups, all in south London (`app/lib/sample-groups.ts`), and a real group as an unlabelled dot among
  them (shot `162-find-signed-in-from-switcher`). Lead with the two things people come to do: "Start a group with
  people you know" and "I have an invite"; offer the map when a real group is in reach. Keep one practice table, put
  wherever the visitor is looking, in place of twelve in London. Done when a first visit to an empty map shows no "No
  groups" card above the fold and no practice label hides a real one.
- **C9 The first cooking night (S to M)** and **C10 Something to try (M)** are PLAN 4.3 and 4.8 as written.

## D — Keep their place

- **D1 Back and links (M; PLAN 3.4).** Measured: Back with a sheet open went to `about:blank`. A history entry for
  each sheet, the tab and group in the address. Everything in E that sends a link needs this first.
- **D2 Do not drop what was typed (S).** Measured: a dinner half written, a tap on the dimmed area, and the sheet
  closed without a word; opened again, the field was empty. Close, Escape and the scrim all do it
  (`app/components/ui.tsx:245`, `:254`). Keep a draft for each kind of sheet for the session and ask "Discard?" only
  when there is something to lose. Done when the same steps bring the text back.
- **D3 Tabs keep their scroll (S).** `main` is keyed by group and tab (`chow-client.tsx:281`, `:345`), so each switch
  mounts afresh at the top (measured: 600 px down Week, to Money and back, 0). Remember each tab's position.
- **D4 A handle that does something (S).** Every sheet draws a grab bar that cannot be dragged (`ui.tsx:247`). Let a
  pull down close the sheet, through D2's guard, or take the bar away.
- **D5 The button stays in reach (S).** Save household is 756 px down its sheet, Claim 340 px, Save settings 1,950 px
  (measured). In any sheet taller than the screen the main action sits in a bar at the bottom.
- **D6 Problems beside the field (S to M).** The group form shows one message by the button; the household form
  leaves it to the browser's bubble (shot `20-household-form-empty-name`). One pattern everywhere: the message under
  its field, `aria-invalid`, focus on the first.
- **D7 Offline is said (S; PLAN 8.3, 3.5).** A reload without signal is a white page (shot `194-offline-reload`).

## E — The week runs itself (PLAN Phase 3)

The work is there. What the screens need from it:

- **PLAN 3.1** puts "Answer by noon" on every card that has a cutoff; after it, the answer control becomes "Ask the
  cook".
- **PLAN 3.2**: one button in each email and push, landing on the thing itself (needs D1), and never a reminder for
  something already answered.
- **PLAN 3.3**: asks, offers and nudges show in "needs you" (A1), and a removed household or an expired session gets a
  sentence, not the map.
- **PLAN 3.5**: ask for push after someone's first answer, never on first visit. At that same moment offer "Every
  dinner in your calendar": the feed exists and sits on the third screen of People. Nothing invites anyone to put chow
  on their home screen either (no `beforeinstallprompt` handler and no iOS hint anywhere in `app/`; read); say how,
  once, on the second visit to a group.

## F — Cooking, eating, paying (PLAN Phase 5)

As written there. In order of what a settled group feels first: a way to reach each other (5.5, S), the shopping list
(5.2, S), Tonight mode (5.1, M; A5 is its first step), chat that keeps up (5.6, S: other people's messages arrive up
to 20 s late, `app/lib/use-chow.ts:10`, and a message is one line, `social-views.tsx:200`), allergens that match
(5.4, M), four weeks at a glance (5.7), then children and guests (5.3), which is the one that widens who chow is for.
Money that closes (5.8) is B2.

## G — Reach (PLAN Phase 8)

- **PLAN 8.1** as written: all 82 font sizes are px, so the phone's text size does nothing; on Week 11 of 30 controls
  are under 44 px (the To do ✕ is 32, `app/chow-additions.css:351`; week arrows 36, `globals.css:218`).
- **Small phones** are covered by A1's test at 360 × 640; add 320 wide, where To do alone fills the screen (shot
  `173-w320-week`).
- **Dark**: the tonight, money and table cards keep their full pastel on a dark page (shot `171-dark-week`); tone
  them, and fix the flash on load (PLAN 8.5).
- **PLAN 8.2** (other countries) and **8.6** (larger screens) as written. When 8.6 comes, two panes (the week, and the
  night beside it) rather than a wider phone.

## Order of work

1. PLAN 0.0, 0.2 and 0.6, then T.
2. A1, A6, D2, D3, D5: the home screen answers tonight, and nothing typed or tapped is lost. Three to four days.
3. C1, C3, C7: the invite path. A day and a half.
4. A2, A3, A7: the week in three taps. Three to four days.
5. B1, then B2 and B3: the words come off. About five days.
6. C6, B5, C4, C8: starting a group, and simple groups.
7. D1, then PLAN 0.3 and 2.1, then C2 and C5, then E.
8. A4, A5, B4, D4, D6, D7, then F and G.

## Decided without asking

- This is a second file. `PLAN.md` is uncommitted and holds the security and operations work, so it was left alone;
  the two ledgers are separate.
- The look stays. No item here is a redesign.
- "People" is renamed "Group" (B3). The Money tab hides in a group that has no money in it (B5). The recovery code
  leaves the sign-up path where mail works (C2). Twelve practice groups become one (C8). Each can be undone without
  touching the others.
- Invite links still need a host's yes. A link that lets people straight in is offered in C7 as the owner's call.
- Nothing here changes a rule in `app/lib/domain.ts` except the owner's starting role (B5).

## Not in this plan

A new look. A third money model. Native apps. A second language. Anything about how chow is run: that is `PLAN.md`.

## Measuring again

```sh
cd chow && node scripts/migrate.mjs --persist-to /tmp/chow-ux/state     # a database of its own, never .wrangler/state
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js dev --config dist/server/wrangler.json \
  --local --persist-to /tmp/chow-ux/state --ip 127.0.0.1 --port 5191 --inspector-port 0 &
cd /workspaces/chow-audit-2026-11-10/ux2
node seed.mjs && node measure.mjs && node sheets.mjs && node latency.mjs && node more.mjs    # results.txt has Nov 10's output
```

The scripts write their captures and `seed.json` under `/tmp/chow-ux/`, and serve the pictures from `dist/client`
themselves until PLAN 0.2 lands.
