# chow — improvement plan

Date: 2026-11-07. Scope: the app under `chow/` as it stands on `main` plus the
uncommitted open-night work. The v8 look, the phone frame and the Week / Chat /
Money / People shape are kept; nothing here is a redesign.

## Progress

Kept here so a run that stops midway can pick up where it left off: a row
means the phase's "done when" holds on `main`. Items in **Still open** are
next, in that order unless something below says otherwise.

| Landed | Commits |
| --- | --- |
| Phase 0 — open-night work; platform headers dropped at the Worker; honest failure copy, refresh after a refused change, quiet hidden tabs; lockfile, scripts, dead weight out, self-hosted font, lint, CI, installable | 81ea9bd, f07e801, 2b79ffb, fb20a03 |
| Phase 8 (part) — health endpoint, failure references, error boundary, tracked migrations, drained bodies | d1738a5 |
| Phase 2 (part) — groups by index, no writes on reads, ETag / 304 on idle polls | c50274e |
| Phase 6 — member.remove with write-off, group.transfer, group.close, practice request out of the real inbox, waiting-days nudge, account export and deletion | a6508c7 |
| Phase 7 — the map opens where you last looked and the list follows it; honest empty state and real-only counts; stitched practice rows that say they are examples; Singles / Couples include groups for everyone, one name "Everyone", "£25 a week each"; short editable area names; landing rows nearest you with a Start button; "Show it on the map?" as a new group's own last step; shareable group pages with Open Graph tags, invite and shared links unfurling | 9a09718, 62015ea, 6cf1e47 |
| Phase 4 — each group has its own time zone (the device's for a new one): today, past and tonight read in it on the server and the screens, listings carry it, the calendar feed writes UTC from it | 1d384bf |
| Phase 5 (part) — Money says what to pay whom, now: due (weeks over) by person with totals each way and their "how to pay me" note, coming up for running weeks with a warning before marking early, the Money dot only for something to do, "as each night is claimed" | d92994f |
| Phase 2 (part) — chat out of the blob: a messages table (migration 0004 moves what was there), chat.send an insert that moves no version, the last 50 with a count in the bootstrap, older pages from a cursor, read marks per account, bottom-aware scrolling | a96293e |
| Phase 1 (part) — the event log (notices read off the group before and after a change), a notices table written with each change and gated on it, chat and nudge notices, a sender (Resend or log) run by cron or a secret endpoint, chat digests, per-account email settings with a one-tap manage link | afeef01 |
| Phase 1 (part) — account mail on the same pipe: "Forgot your password?" mails a reset link (a token over the account, an hour and the password hash, so it works once), and the household sheet changes the password (other devices out) or the email (the old address told) with the password | 34dfa5e |
| Phase 8 (part) — the client bundle, measured after all of the above: the chow-client chunk is 478 KB raw / 127 KB gzip (the plan's baseline was 494 / 133), so the preview imports of the rules stay as they are; no split | (measured, no code) |
| Phase 8 (part) — component tests: Vitest and React Testing Library in jsdom for the six sheets that carry the most logic (meal form, booking control, can't-make-it, day request, night offer, group form), each rendered for its states and showing the server's refusal beside its button; in CI as `npm run test:components`. Also the deploy page in the README and the test port in one place | acd8366 |
| Phase 8 (part) — the end-to-end smoke in CI: Playwright through the real app in a real browser against the test Worker, after the HTTP suite (sign up, household, a group, tonight claimed with its menu, a second account by invite link, asks as a cook, let in, books a plate, Money all square); the group itself is made through the API so the flow never leans on live area search | the commit after 28afb4b |

**Still open:** Phase 5's deletions (they wait for the production census), Phase 2's settled-week freeze, Phase 1's verification mail at signup and web push, Phase 8's typed actions (one ActionInput map from the zod schemas on both sides: a refactor of the 590-line route chain and the practice space's copy, left for a session of its own). Phase 2's settled-week freeze is left alone on purpose: it changes stored money for every group and is the prerequisite only of Phase 5's deletions, which wait for the production census. Phase 6's "Remind" on an
unanswered booking and the notice to a removed member wait for Phase 1's pipe.
Phase 7's server-side bounding box is deferred: the bootstrap carries every
listed group, which at the present count costs little; it needs a places table
kept by trigger like group_people, and is worth doing once listings number in
the hundreds.

## Where it stands

The app is in good shape for what it is: a polished v8 interface wired to a
real backend, with careful domain rules and unusually good security hygiene
for a hobby-scale product.

| Check | Result |
| --- | --- |
| Unit tests (`node --test tests/*.test.mjs`) | 277 pass |
| Types (`tsc --noEmit`) | clean |
| Lint (excluding vendored Leaflet) | 1 real error, 10 warnings |
| Client bundle (`chow-client` chunk) | 494 KB raw, 133 KB gzip |
| App code | ~15.7K lines TS/TSX, `domain.ts` alone 1,472 lines |
| Component / end-to-end tests | none |
| CI | none (the two workflows at the repo root are path-filtered to other projects) |
| Lockfile | none in `chow/`; `npm ci` relies on the repo root's |

What works well and should not be touched: the password and session design
(`app/lib/auth-crypto.ts`), the compare-and-swap writes and server-side
authorisation in `app/api/chow/route.ts`, the privacy projection in
`publicGroup` (`app/lib/domain.ts:782`), the shared server/client rules, the
To do list, the calendar feed, sheet keyboard handling (Escape, Tab trap,
labelled icon buttons, reduced motion), and the copy voice.

## Check today, before anything else

**The production Worker trusts `oai-authenticated-user-*` headers.**
`app/chatgpt-auth.ts:21-40` reads them, only the dev Vite middleware strips
them (`build/sites-vite-plugin.ts:46-52`, behind `mockAuth`), and
`build/sites-worker.ts` does not. Signup with `linkLegacy: true`
(`app/api/auth/route.ts:101-107`) adopts the header's user id as the new
account's id, and `INSERT OR IGNORE` only blocks ids that already have an
email account. So if nginx forwards client-supplied headers, anyone can
create an account over any legacy id that has not migrated yet, and those
ids are visible to fellow members. Check it safely:

```sh
curl -H 'oai-authenticated-user-id: probe' -H 'oai-authenticated-user-email: probe@example.com' \
  'https://pogchamp.tv/chow/api/auth?legacy=1'
```

If that returns `legacyName: "probe@example.com"`, the headers get through.
Either way, strip `oai-authenticated-user-*` and `CF-Connecting-IP` at nginx
(the per-IP login limit at `auth/route.ts:48` is keyed on the latter, which
is only trustworthy on Cloudflare's edge), and retire legacy linking once
the remaining ChatGPT-era accounts have moved. The global bucket of 500
attempts per 15 minutes (`auth/route.ts:52`) also lets one client lock
everyone out of sign-in; key it per IP once the IP is trustworthy, or raise
it well above any honest load.

## What holds it back
3. **Every request reads every group.** `GET /api/chow` runs
   `SELECT * FROM groups` (`app/api/chow/route.ts:14`), JSON-parses all of
   them, and may write up to four times per member group while serving a
   read (`rolled`, line 29). Chat lives inside the same JSON blob, so every
   message is a full-row rewrite that bumps `version` and makes concurrent
   bookings retry (`domain.ts:1396`, route retry loop at line 118). Nothing
   ages out of a group except past dinners that were waiting for a cook, so
   rows grow until the 750 KB cap (`route.ts:23`), after which every write
   fails, chat and leaving included. Measured on synthetic groups grown
   from the largest local one (4 households, 4 nights a week): a row passes
   the cap at about two years, or nine months with a recipe on each dinner;
   a single `chat.send` costs 58 ms at 26 weeks and 786 ms at 156 weeks,
   mostly `changesTransfer` recomputing the ledger once per marked payment
   (`calculations.ts:485`); and 100 one-year-old groups put about 116 MB on
   the heap in one GET, against the Workers limit of 128 MB. The same
   scans recur in `profile.save`, `group.create`, the invite lookup and the
   calendar feed. The 20 s poll multiplies all of it, and hidden tabs keep
   polling.
4. **"Today" is London, everywhere.** `today()` and `londonToday()` are
   pinned to `Europe/London` (`domain.ts:26`, `components/kit.tsx:26`,
   `calculations.ts:101`) while groups can be priced in USD or EUR. A group
   outside the UK sees nights open and close at the wrong hour and the
   calendar feed carries floating times.
5. **The first week contradicts itself, and one idea has many names.** A
   member approved with a paid spot is toasted "Good news: X said yes.
   You're in!" (`chow-client.tsx:139`), but the spot starts next week
   (`domain.ts:946`), so the Week tab then says "You're not in yet"
   (`week-view.tsx:439`) and the booking control says "You're not in this
   week yet" (`rsvp.tsx:72`), and the To do list has no row for it
   (`lib/todo.ts`). "Cover" means both "you can eat this week" and "cook
   someone else's night", sometimes in consecutive sentences
   (`day-request.tsx:138`). One cover sheet is reached through at least
   eight different button labels and is always titled "Can't cook?", and the
   `prefer` hint passed to it (`app-sheets.tsx:36`) is never read. Claiming
   a night has seven labels ("I'll cook", "Cook Wed", "Claim Thursday", "Cook
   it myself", "Take it over", …). Network failures show the browser's raw
   "Failed to fetch" because `failure()` (`kit.tsx:131`) echoes any error
   message, and a failed save never refreshes (`use-chow.ts:108`), so a 409
   "changed since you looked" keeps showing the stale screen for up to 20 s.
6. **The money model carries its history, and Money does not say what is
   due now.** The "you owe / you're owed" totals and the Money dot count
   weeks still running and weeks ahead, since a dinner counts as soon as it
   is claimed (`calculations.ts:372`, `chow-client.tsx:39`), while the To do
   list only asks for weeks that are over (`lib/todo.ts:77`), so the two
   disagree and a paid-spot member's dot never clears. Lines are one per
   week, payer and cook with no total per person, nobody has a "how to pay
   me" field (`types.ts:9`), "I paid X" is offered on a running week with no
   warning, and once marked it locks every change that would alter the
   amount ("This would change a recorded transfer", `domain.ts:435`). The
   line "What's owed shows here as each night is cooked"
   (`social-views.tsx:544`) is not what happens. Four retired mechanisms (weekly
   pay to one cook, per-dinner pay, return dinners, swap/take) are still
   parsed, tidied, archived and refused on every change: 58 "no longer" /
   "older screens" / "saved before" paths across `domain.ts`,
   `calculations.ts` and `types.ts`. No screen can create a swap any more,
   but the server still accepts one (`domain.ts:1070`), the old "Take over"
   that clears everyone's bookings (`meal-detail.tsx:251`) sits beside the
   new one that keeps them (`app-sheets.tsx:259`), and `NightPayNotice`,
   `CallNotice` and `COOK_REST` are exported and never imported. The Money
   tab's "Owed nights" card explains all of it in one paragraph.
7. **Hosts cannot moderate, and owners cannot leave.** There is no
   `member.remove` action (see the `Action` union, `app/lib/types.ts:228`),
   no ownership transfer and no way to close a group; "The group owner must
   stay" (`domain.ts:955`). A host's only tools are approve, decline and
   rotate the invite link, and a "Try a demo request" button sits
   permanently inside the real inbox (`people-view.tsx:684`). Members can
   be stuck too: leaving is refused until every transfer involving them is
   marked received by the other side and every owed night is made up
   (`domain.ts:963-964`), and an absent member's usual night and paid spots
   keep being placed on every load (`rollForward`).
8. **Discovery hides real groups and shows practice ones unmarked.** New
   groups default to invite-only (`group-form.tsx:87`), so real groups stay
   off the map while the twelve fictional South London groups are always on
   it. The list and landing rows carry no practice marker (the map's dashed
   edge and the preview chip do), the list heading counts them ("12
   groups"), the honest empty state (`discovery.tsx:382`) can never show,
   and a search or "Use my location" does not narrow the list
   (`hotspot-map.tsx:197-202`). The public area label is Nominatim's full
   `display_name` ("Peckham, London Borough of Southwark, London, …"), the
   "Singles" filter hides mixed groups a single person could join
   (`discovery.tsx:171`), and the same option is called "Mixed", "Singles &
   couples" and "Everyone" in three places.
10. **Dead weight ships to production.** `components/ui/*` (60 shadcn files),
   `hooks/`, `lib/utils.ts`, the Tailwind/PostCSS pipeline and about 15
   dependencies (radix-ui, @base-ui/react, recharts, react-hook-form, cmdk,
   embla, vaul, sonner, date-fns, lucide-react, next-themes, input-otp,
   react-day-picker, react-resizable-panels, class-variance-authority) are
   not imported by anything under `app/`. `public/chow-v8.html`,
   `public/chow-original-v8.html` and `public/chow-invite-card.pdf` are
   served as static files. Zen Maru Gothic is fetched from Google Fonts at
   render time (`app/globals.css:1`), a third-party request on every load
   and a GDPR irritant in the EU.
11. **It looks like an app but does not install like one.** No web manifest,
    no `theme-color`, no apple touch icon, no `viewport-fit=cover`; only
    `favicon.svg`.

## The plan

### Phase 0 — Clear the deck (all S, do this week)

- **Commit the open-night work.** `app/lib/open-night.ts`,
  `tests/open-night.test.mjs`, `week-view.tsx`, CSS and docs are modified
  but uncommitted; tests pass. Done when it is on `main`.
- **Security hygiene from the check above.** Strip the two header families
  at nginx; add `.dev.vars` (Wrangler's local secrets file) to `.gitignore`,
  which only ignores `.env*` today. Done when the curl probe returns
  `legacyName: null`.
- **Four small functions.** Make `failure()` in `kit.tsx` use the same
  filter as `messageOf()` in `use-chow.ts:19` (only an `Error` whose name is
  `"Error"` carries user-facing copy; anything else gets the fallback). In
  `act()`, refresh after a failed `mutate()` too, so a 409 shows the new
  state next to its message; this also closes a real race where action B
  starting discards action A's in-flight refresh (`use-chow.ts:89`) and B
  failing leaves A's saved change invisible until the next poll. Skip polls
  while `document.hidden`. Memoize `ledger(g, week)` per week inside
  `changesTransfer` (`calculations.ts:485`) and `unsettled()` in
  `chow-client.tsx:39` per group version; the agent that measured it saw
  writes get about three times faster on a two-year-old group. Done when
  pulling the network cable mid-save shows a sentence, a stale-screen 409
  is fixable with one more tap, and a background tab makes no requests.
- **Lockfile and scripts.** Commit a `package-lock.json` for `chow/` (or
  make CI install from the repo root, which is what `install:ci` does
  today), and add `test`, `typecheck` and `lint` scripts. Set `engines` to
  the Node that runs the tests: they import `.ts` files directly, which
  needs type stripping (22.18+ or 24). Done when `npm ci && npm test` works
  from a clean clone.
- **Delete what is not used.** Remove `components/`, `hooks/`, `lib/utils.ts`,
  `components.json`, `vendor/shadcn-tailwind-4.13.0.css`, `examples/`,
  `postcss.config.mjs`, the `@tailwindcss/postcss` and `tailwindcss` dev
  deps, the unused runtime deps listed above, and the unused exports
  `NightPayNotice` (`night-pay.tsx`), `CallNotice` (`call-in.tsx`),
  `COOK_REST` and `CoverPrefer` (`kit.tsx`) with the `prefer` plumbing in
  `app-sheets.tsx`. Move `marketing/` and the two v8 HTML files plus the
  PDF out of `public/` (keep them in the repo under `reference/` if they
  are still useful). The bundle will barely change, since nothing imports
  these and they are already tree-shaken; the win is a smaller install,
  audit surface and `node_modules`. Done when `npm run build` passes and
  `npm ls --depth=0` lists only packages `app/` imports.
- **Self-host the font.** Download the four Zen Maru Gothic weights as
  woff2 (SIL Open Font License) into `public/fonts/`, replace the `@import`
  in `globals.css` with `@font-face` plus `font-display: swap`. Done when
  cold load makes no request to `fonts.googleapis.com`.
- **Fix the one real lint error.** `use-chow.ts:72` sets state synchronously
  inside the mount effect; read the invite code with a lazy `useState`
  initialiser instead. Add `public/vendor/**` to the ESLint ignore list so
  the 29 vendored-Leaflet errors stop drowning real ones. Done when
  `npm run lint` is clean.
- **Fix the Nominatim User-Agent.** `app/api/areas/route.ts:16` still names
  `chow-together-v9.chirpysnow3.chatgpt.site`. Nominatim's policy wants a
  real contact; use the live origin and an email. Done when the header
  matches the deployment.
- **Add a CI workflow.** `.github/workflows/chow.yml`: `npm ci`,
  `node --test tests/*.test.mjs`, `tsc --noEmit`, `eslint`, `npm run build`,
  on push and PR touching `chow/**`. Done when a red test blocks a merge.
- **Make it installable.** Add `app/manifest.ts` (name, icons from the
  Simmer SVG rendered to 192/512 PNG, `display: standalone`, `start_url:
  /chow/`, theme colour `#EEF2F5`), `viewport-fit=cover` and `theme-color`
  for light and dark through the `viewport` export, and an apple touch icon.
  vinext supports the Metadata API and manifest file routes (its README,
  "Metadata file routes"). Done when Chrome on Android offers "Add to home
  screen" and iOS Safari shows the icon.

### Phase 1 — Notifications and email (L)

- **Event log.** In `changeGroup` return, alongside the new group state, a
  list of `Notice` records (`{ kind, groupId, to: userId[], at, payload }`)
  derived by diffing `original` and the result: request received (hosts),
  request approved / declined (applicant), booked into your dinner (cook),
  night given up with your booking on it (bookers), call-in or night offer
  made / accepted / declined (the two parties), owed night fixed, new chat
  messages (everyone, batched), menu added to a dinner you are booked into.
  Keep it pure and unit-tested like the rest of `domain.ts`. Done when a
  test asserts the notices for each action.
- **Delivery table and worker.** New D1 table `notices (id, account_id,
  kind, group_id, payload, created, sent, read)`. `POST /api/chow` inserts
  them in the same batch as the group write. A scheduled job sends anything
  unsent (a Cron Trigger if the Worker runs on Cloudflare; a systemd timer
  calling an internal `/api/notices/send` with a shared secret if it is
  self-hosted), coalescing chat into one message per group per 15 minutes.
  Done when a request to join lands in the host's inbox within a minute
  without the host opening the app.
- **Email provider.** Pick one with a Workers-friendly HTTP API (Resend,
  Postmark, or Cloudflare Email Routing for send). Secret as a Worker
  secret like `ANTHROPIC_API_KEY`. Plain-text first, one template per kind,
  each with a deep link back to the right tab, an unsubscribe link, and a
  per-account `notify` preference (`all` / `requests and bookings` / `none`)
  stored on the account row. Done when an approved applicant gets an email
  with a link that opens the group.
- **Use the same pipe for the account.** Verification mail at signup (soft:
  the account works, unverified accounts cannot be hosts or receive mail
  until verified), password reset by email link in addition to the recovery
  code, a "change password" and "change email" form while signed in
  (`/api/auth` only has signup, login, recover and logout today), and
  "your email changed" notices. Done when a lost recovery code is no longer
  a lockout. (follow-up, M).** VAPID keys as secrets, a
  `push_subscriptions` table, a minimal service worker that only handles
  `push` and `notificationclick`. Prompt for permission only after a person
  has joined a group, from the People tab, never on first visit.

### Phase 2 — Make reads cheap (M)

- **Index membership and listings.** Two small tables kept in the same
  batch as each group write: `group_members (group_id, account_id)` and
  `group_listing (group_id, listed, lat_min, lat_max, lng_min, lng_max,
  summary_json)`. `GET /api/chow` becomes: own groups by join, listings by
  `listed = 1` (and, for discovery, a bounding box from the map viewport),
  invite by `invite_code` (add an index; SQLite generated columns over
  `json_extract` are the zero-write-path alternative for owner, listed and
  invite code). Serve listings from their own cacheable endpoint fetched by
  the discovery screens, not inside every poll. Done when no request runs
  `SELECT * FROM groups` or `json_each(groups.data)`.
- **Move chat out of the blob.** `messages (id, group_id, account_id, text,
  at)` with an index on `(group_id, at)`. `chat.send` becomes an insert that
  does not touch `groups.version`. Bootstrap carries the last 50 per group
  with a cursor; the Chat tab pages older messages. Migration copies
  existing `chat` arrays once. While in there: only auto-scroll when the
  reader is already at the bottom (`social-views.tsx:43` jumps on every
  message), store "read up to" per account rather than per device
  (`chow-client.tsx:148-164`), and say so when old messages were trimmed.
  Done when posting a message during a booking storm never returns
  "Someone else just updated the group".
- **Stop writing on reads.** `rolled()` rewrites each member group on every
  poll if a usual week has advanced. Move roll-forward to the start of every
  mutation (already done in `changeGroup`) plus the same daily scheduled
  job as the notices, rolling every group with a plan. The GET serves
  `currentGroup()` as today (it already does) without persisting. Done when
  GET issues no `UPDATE`.
- **ETag / 304.** Hash the user, profile version, own group ids and
  versions and today's date; return `ETag` and honour `If-None-Match`
  before parsing any blob. The poll then costs a few hundred bytes when
  nothing changed. Done when the Network tab shows 304s on idle polls.
- **Freeze settled weeks and archive history.** The structural fix for the
  750 KB cliff and the write cost: once a week is over and every line in
  it is marked received (or after N weeks), write its ledger lines as fixed
  `archivedPays`-style records, and move its dinners and the group's old
  chat to a `group_history (group_id, week, data)` table that Money and the
  week arrows read on demand. `checkLedger` then stops re-deriving old weeks
  on every write. This is also the prerequisite for Phase 5. Done when a
  three-year-old group's row stays under 200 KB and a write stays under
  100 ms.

### Phase 4 — Time zones (M)

- Add `timeZone?: string` to `GroupState` (IANA name; default
  `Europe/London` for existing groups). The group form offers a short list
  plus the browser's own zone as the default for new groups.
- Thread it through: `today(g)` in `domain.ts`, `londonToday` becomes
  `todayIn(g)` in `kit.tsx`, `agreedOn` in `calculations.ts`, and the
  calendar feed writes `DTSTART;TZID=` with a `VTIMEZONE` block or UTC
  stamps. Done when a USD group in New York opens tonight's card at
  midnight local, not 05:00.

### Phase 5 — Simplify money and retire the legacy (L)

- **Check the data first.** Before anything is deleted, query production
  for any coming dinner with `swapRequested`, and any `weekPays`,
  `dinnerPays` or `returnMealId` whose week has not ended. Those few rows
  are handled by hand or by waiting a week. The local database has none of
  the first three and one swap flag; production needs the same census:

  ```sql
  SELECT SUM(json_array_length(data,'$.weekPays')>0), SUM(json_array_length(data,'$.dinnerPays')>0),
    (SELECT COUNT(*) FROM groups, json_each(groups.data,'$.owedTurns') t WHERE json_extract(t.value,'$.returnMealId') IS NOT NULL),
    (SELECT COUNT(*) FROM groups, json_each(groups.data,'$.dinners') d WHERE json_extract(d.value,'$.swapRequested')=1)
  FROM groups;
  ```
- **Freeze past weeks before deleting anything.** `checkLedger`
  (`domain.ts:1470`) recomputes every marked week with the current code on
  every write, and return dinners and direct payments change past amounts.
  Delete that logic first and every write to an affected group fails with
  "This would change a recorded transfer". Phase 2's freeze step, or at
  least `archivePays` run over every week, has to land first. Practice
  spaces hold the same shape in `localStorage` (`demo-groups.ts:30-100`)
  and need a migrate-on-read or a reset.
- **One-time migration.** A script (run once per environment through the
  Worker) that turns every remaining `weekPays`, `dinnerPays` and
  `returnMealId` into `archivedPays` lines, clears `swapRequested`, and
  bumps a `schemaVersion` on the group. The archive path already exists
  (`archivePays`, `domain.ts:318`); this just runs it for everything, not
  only weeks that are over. Done when no group row contains those keys.
- **Delete the code.** Remove `WeekPay`, `DinnerPay`, `returnMealId`,
  `payment.widen`, `week.spots`, `meal.swap`, `meal.take`, the `keepCover`
  union arms that refuse them, `weekPayInput`, `tidyPays`, `releaseReturns`,
  `returnMeals`, `paidPlates`, `paidCents`, `payBasis`, `payPrice`,
  `directPayChanges`, and the matching UI in `cant-make-it.tsx:90-116`,
  `meal-detail.tsx:104-136, 244-262`, `week-view.tsx:179, 275-280, 304-307,
  644-660`, `social-views.tsx`. Delete or rewrite the tests that pin them
  (`full-pay*`, `widen-pay`, `return-paid-review`, `household-pay`, parts of
  `domain.test.mjs`). Expect several hundred lines out of `domain.ts` and
  `calculations.ts` (the audit estimated 450-500 lines of production code
  and 948 lines of tests: 27 tests in `archived-pay`, `widen-pay`,
  `full-pay`, `household-pay` and `return-paid-review` go outright, and
  about 60 fixtures that use `week.spots`, `meal.swap` or `meal.take` as
  setup move to `week.cover` and `night.ask`), and only one "Take over"
  left. Done when `grep -c "no longer" app/lib/*.ts` is near zero and tests
  still pass.
- **Make Money say what to pay whom, now.** Split the tab into "Due now"
  (weeks that are over, the rule `lib/todo.ts:77` already uses) and "Coming
  up"; total per person across weeks with the week lines underneath; limit
  the Money dot to due or awaiting-confirmation lines; warn before "I paid
  X" on a running week ("This week isn't over; marking it now stops the
  plan from changing"); add an optional "How to pay me" line to the
  household profile (`Profile`, shown only to group members); fix "What's
  owed shows here as each night is cooked" to "as each night is claimed".
  Done when a member can read one number per person and what it is for.
### Phase 6 — Host and account controls (M)

- **`member.remove`.** Owner or host removes a member with the same checks
  as `group.leave` (no upcoming cooking, no unsettled transfers, no owed
  nights); otherwise the host is told what must be settled first, with a
  host override that clears a stuck transfer mark or writes off an owed
  night (recorded in the ledger as "written off by <host>"). The removed
  member gets a notice. Done when a host can remove a quiet member from
  People and a leaver is never held hostage by one unconfirmed line.
- **Ownership transfer.** `group.transfer {toUserId}` for the owner only,
  to an existing host; then the former owner can leave like anyone. Done
  when an owner can move away.
- **Move the demo out of the inbox.** Show "Try a demo request" only in
  the empty-inbox state of a practice group, not beside real requests
  (`people-view.tsx:684`). Done when a real inbox holds only real requests.
- **Nudge.** On a pending request older than two days, show the host a
  reminder in To do; on an unanswered booking the cook can "Remind" from
  the dinner card (one notice per day at most). Done when the To do list
  surfaces stale requests.
- **Account deletion and export.** `DELETE /api/auth` deletes the account,
  sessions, saved recipes and notices, and leaves groups via the same
  checks as `group.leave` (owner must transfer or close the group first).
  `GET /api/auth?export=1` returns the profile, memberships and recipes as
  JSON. Done when a user can remove themselves without help.
- **Close a group.** Owner can archive a group that has no coming dinners
  or open transfers; it leaves listings and members' group lists. Done when
  the owner is no longer stuck with a dead group forever.

### Phase 7 — Discovery (M)

- **Start where the person is.** Remember the last searched area or the
  geolocation result in `localStorage`; default the map there, London only
  as the fallback. Done when a returning visitor lands on their own area.
- **Server-side bounding box.** With the listing table from Phase 2,
  `GET /api/chow?bbox=` returns listings in view plus the person's own.
  Done when the bootstrap no longer carries every listed group in the world.
- **Honest empty city.** When no real group is in view, show one card:
  "No groups around here yet. Start one; it takes two minutes." with the
  create button, above the practice groups. Count only real groups in the
  list heading. Give list and landing rows the dashed edge the map already
  uses for practice groups (within the owner's no-badge request). Show
  "Search this area" after a search or "Use my location" too. Practice
  groups' sheets say in the first line that they are examples and cannot
  take requests, before the person fills in a message. Done when the
  practice-group sheet never ends in a dead "Request" button and "Leeds"
  does not answer with "12 groups".
- **Put real groups on the map.** Ask "Show this group on the map?" as its
  own step at the end of creation with the soft-patch preview, instead of
  a `listed: false` default buried in the form (`group-form.tsx:87`), and
  shorten the public area to the first part of Nominatim's `display_name`
  ("Peckham", not "Peckham, London Borough of Southwark, …") with a field
  to edit it. Done when a new group's host has made a conscious choice and
  the area reads like a neighbourhood.
- **Filters that match how people join.** "Singles" and "Couples" include
  mixed groups (a single can join a mixed group); one name for the mixed
  option everywhere ("Everyone"); the price chip says "£25 a week each".
  Done when a single person filtering "Singles" sees every group they
  could join.
- **Landing rows.** Replace "the first three listings in database order"
  (`landing.tsx:38`) with the three nearest real groups to the last known
  area, or none plus the create button. Add a "Start a group" button to the
  landing, which already promises it in its copy. Done when the landing
  never shows a practice group as if it were real.
- **Shareable group pages.** `/chow/g/<id>` renders the public listing
  (name, area, nights, rules, map patch) server-side with Open Graph tags so
  an invite link pasted into WhatsApp shows a preview. Done when a shared
  link unfurls.

### Phase 8 — Quality and operations (M)

- **Component tests.** Vitest + Testing Library for the six sheets that
  carry the most logic: `meal-form`, `rsvp`, `cant-make-it`,
  `day-request`, `night-pay`, `group-form`. Start with "renders the right
  controls for this state" and "shows the server error next to the submit
  button". Done when each has at least one test in CI.
- **End-to-end smoke in CI.** `npm run build`, `npm start` on 5174, then
  the existing `tests/*-integration.mjs` plus one Playwright flow (add
  `@playwright/test` as a dev dependency): sign up, create a group, cook a
  night, second account books, Money shows £0. Done when CI runs it.
- **Observability.** A `GET /api/health` that does `SELECT 1` and returns
  the build id; the five handlers that log only `e.name` (`api/chow:165`,
  `api/auth:136`, `api/recipe:98`, `api/recipes:73`, `api/calendar:49`)
  log message, stack, action and a request id instead; an
  `app/global-error.tsx` and an error boundary around the client tree,
  which today blanks the whole screen on any render error; wire Workers
  Logs or Sentry's Workers SDK. Done when a failed save can be found by
  request id.
- **Track migrations.** Migrations are applied by hand and the local
  database already has a table (`calendar_feeds`) that no schema or
  migration file mentions, so drift has begun. Adopt `wrangler d1
  migrations apply` with its `d1_migrations` table, or a tiny
  `schema_version` row checked by `/api/health`. Done when production and
  local schemas can be diffed.
- **Type the actions.** `act(action, fields: Record<string, unknown>)` has
  no per-action payload type, the server validates inline in a 590-line
  if/else chain, and the practice space keeps a second hand-maintained
  copy of the group shape (`demo-groups.ts:30-100`) whose `safeParse`
  failure silently empties the practice space. Derive one `ActionInput`
  map from the zod schemas and use it on both sides. Done when adding a
  field to `GroupState` is one change, not three.
- **Small ops items.** `BASE_PATH` is defined twice (`next.config.ts:5`,
  `app/lib/base-path.ts:4`); import one from the other. Expired
  `area_cache` rows are never deleted (`api/areas/route.ts:21`). The
  integration tests hardcode port 5174 while `npm start` passes none;
  put the port in one place.
- **Document the deploy.** One page in `README.md`: how the Worker is
  built, where D1 lives, how migrations run in production, how secrets are
  set, how to roll back, how backups are taken (D1 Time Travel if hosted
  D1; a copied SQLite file if local Miniflare). If production is
  `wrangler dev --local` behind nginx, replace it with a built Worker on
  Cloudflare or a Node adapter and a real database. Done when a second
  person can deploy from the README.
- **Trim the client bundle.** `usual-week.tsx` and `day-request.tsx` import
  `changeGroup` to preview changes, which pulls all of `domain.ts` and zod
  into the browser. Either accept it (it is a feature) or split the preview
  into a `preview.ts` that imports only what it needs. Measure before
  deciding. Done when the decision is written down with the numbers.

## Not in this plan

- No visual redesign, no new tabs, no change to the phone frame.
- No in-app payments; Money stays a record of transfers made elsewhere.
- No change to the practice groups on the map beyond clearer labelling.
- No change to the contribution rules themselves; only their presentation
  and the removal of retired mechanisms.

### 1.4 Install it like an app (M)
- `public/manifest.webmanifest` (name, `start_url: /chow/`, `display: standalone`, theme and background from the palette, Simmer
  icons at 192 and 512 plus maskable), `<link rel="manifest">`, `apple-touch-icon`, `theme-color` in `app/layout.tsx`.
- A service worker scoped to `/chow/` that caches the shell and static assets only. No offline mutations: the server stays the
  authority and compare-and-swap would make queued writes a mess.
- Web Push (M): VAPID keys as secrets, `push_subscriptions(user_id, endpoint, p256dh, auth)`, subscribe from the profile sheet, send
  from the same event drain as 1.3 (RFC 8291 encryption over WebCrypto works on the Workers runtime; iOS needs the home-screen
  install, which 1.4 gives). Do email first; push is the second channel on the same events.

## Phase 2: one model, not five (weeks 4 to 6)

### 2.1 Retire the deprecated mechanics for real (L)
The code already refuses to create them (`NO_DINNER_PAY`, `NO_WEEK_PAY`, `NO_FREE_RETURN`, `NO_WIDEN`, old `meal.swap`/`meal.take`) and
archives finished ones (`archivePays`). Finish the job:
- `scripts/migrate-legacy.mjs`: for every group, archive any remaining `dinnerPays` and `weekPays` into `archivedPays` (reuse
  `archivePays` with `now` far in the future), drop `returnMealId`, clear `swapRequested`, and save under compare-and-swap. Run once
  after a backup, with a dry-run flag that prints the diff.
- Then delete: `DinnerPay`, `WeekPay`, `SpotPart`-less `keptSpots` only if no group has them (check first), `payment.widen`, `meal.swap`,
  `meal.take`, `weekPayInput`, `keepCover`'s `weekPay` and `pay` branches, `releaseReturns`, `returnMeals`, `tidyPays`, `legacyOver`,
  `paidPlates`, `paysIn`, `payBasis`, `payPrice`, `weekCredit`, and every `NO_*` message. Delete the tests that exist only to assert the
  refusals (`widen-pay`, `full-pay`, `household-pay`, `return-paid-review`, `payment-recipient`, parts of `give-up-cover`) and keep the
  ones that assert archived lines still settle (`archived-pay`).
- Expect `domain.ts` to lose roughly a third and `types.ts` to lose three of its hardest comments. The 277 tests are the safety net:
  every deletion must leave the remaining suite green.

## Phase 4: what makes people stay (after the above, in any order)

- **Tonight mode** (M): a full-screen card for the cook with the recipe steps in large type, and the plates and food
  notes at the top. The recipe planner already produces structured steps; nothing shows them at the stove.
- **Week shopping list** (S): aggregate `ingredients` across the week's dinners a cook is making (recipes give quantities), copy as
  text. Lives on the Menu sheet.
- **Pay links** (S): an optional "how to pay me" line on the profile (PayPal.me, Monzo.me, Revolut, IBAN text). The "Pay Dee £9.17"
  row becomes a tap to pay then "mark sent". Chow still moves no money.