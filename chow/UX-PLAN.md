# Chow UX plan

**12 December 2026 · Recommendation for the next release**

Put tonight’s dinner first. A diner should see what’s cooking, when to arrive and how to answer. A cook should see how many plates to make and which ones to pack. Keep Chow’s characters, stitched cards and friendly language. Keep the four tabs for this release.

## What the walkthrough showed

At 360 × 640, a new diner named Eve could see the reminder **“Answer for tonight”** and the name of the dish. The dinner time, allergens and booking controls were out of view. Even on the larger phone, tapping that reminder opened a sheet where the first answer button started at 922 px on an 844 px screen. The Week tab already had the right buttons, underneath four reminders.

I moved the dinner card above To do in a local browser, keeping the same data and controls. The table counts how often the full action area cleared the bottom navigation before scrolling. The four cases were a newly approved diner, a diner already booked, a two-person household whose paid spot starts next week, and tonight’s cook.

| Phone viewport | Current layout | Dinner first, layout trial |
| --- | ---: | ---: |
| 360 × 640 | 0 of 4 | 4 of 4 |
| 375 × 667 | 0 of 4 | 4 of 4 |
| 390 × 844 | 3 of 4 | 4 of 4 |

For the new diner at 360 × 640 the bottom of the answer row moved from 822 to 420 px. Navigation starts at 557 px. “Eat together” still lost its last letters with equal-width buttons. Giving each label the room it needs fixed that in the trial. **Ship this small change first.** The measurements establish visibility. We still need to see whether people answer faster.

## 1. Make Week useful at a glance

**First change · A1, A6.** Render `UpNext` before `ToDo` in `app/components/week-view.tsx` in reading and keyboard order. Keep the date, cook, menu, place, serving times, availability and declared allergens together. Size the controls to their text with at least 44 px of tap height. Allow wrapping or stacking for larger text. Keep the setup suggestions and the notification offer below dinner. A connection warning must stay visible.

| Situation | First thing to show | Next action |
| --- | --- | --- |
| Can join | “Ada’s kitchen · Table at 7 pm · Pickup from 6 pm” | Eat together / Pick up / Skip, limited to available options |
| Already answered | “Picking up from 6 pm · 1 plate” | Change the plan in place |
| Two diners | Names and how many places are available | Choose one or both before booking. Never silently drop a diner. |
| Spot starts next week | “Your spots start Monday 14 Dec” with the actual start date | Review options for this week and see any cost or obligation before agreeing |
| Cooking | “Cook for 3 · 2 at the table · 1 to pack” | See names, food notes and times. Open the attached recipe or edit dinner. |
| Tonight is open | “Nobody’s cooking tonight” and any requests | I’ll cook / Ask for dinner. Show the next scheduled meal below. |
| Replacement needed | “Waiting for a cook” and the status of existing bookings | Offer to take over. Keep new bookings closed until then. |

**Next change · A2, A3, A5.** Give each dinner one place to answer. When a reminder points to that dinner, focus its controls directly. Collapse the other reminders to a line below dinner, with pending approvals, swaps and money still easy to find. Put answers on upcoming rows for eligible diners. Keep three simple dinners answerable in three taps. Keep Details, calendar links, menu sharing, and the existing rules for seats, spots and owed nights.

Reuse `RsvpControl`, `tally` and the visibility checks in `meal-detail.tsx`. Count the cook’s household once. Use the group’s date. Display food notes only to roles already allowed to see them. Link directly to the existing Cook it flow with the booked count. Preserve the choice to adjust portions. Show the saved answer inline with a live status, without covering controls. On failure, show the last confirmed state and a retry beside the choice.

**Pass when** all 12 reference layouts clear the dock with readable labels, tapping an answer updates the cook’s count once, and changing a two-person pickup to one leaves the right person in the list. Test a full table, a lost connection and a simultaneous last-seat booking. A failed request must never look confirmed.

## 2. Make an invitation easy to finish

**C1, C3, C5 · `discovery.tsx`, `landing.tsx`, `profile-form.tsx`, `app/api/chow/route.ts`.** At 390 × 844 the signed-out invite needed 125 px of scrolling to expose the full button. After account and household setup the sheet reopened at the top, with the request button 610 px below the visible area. The fresh profile prefilled “Your household” as the person and “Your” as the group name.

1. Show group, rough area, nights, food style and ways to join. Keep **Continue to request** in reach. Use **Group details** for the map and longer explanation. Keep required notices and membership boundaries intact.
2. Keep the existing invite-aware Create account path and the sign-in alternative. Ask who is eating, names and optional food notes. Start unknown names empty. Show who sees the notes. Leave payment links, character and colour in profile settings.
3. Return straight to **Finish your request**. Show the household and role choice. If there is one eligible role, show it. Require explicit agreement for a recurring paid spot, including start date and total for the household. Keep hello optional.
4. Show “Request sent · Waiting for a host” with a way back to check it. Only promise notifications that can actually arrive. After approval, open Week with the correct eligibility or start date.

**Pass when** a returning invitee can choose and submit without scrolling past a repeated listing. At 390 × 844 both the signed-out action and the cook request button fit before scrolling. A new invitee reaches the same step after authentication, including the local recovery-code path. Test both account systems, expired links, a changed price, and a pending request. Never show exact addresses, menus or group chat before approval.

## 3. Let friends start a group without guessing the price

**B5, C6, C7 · `group-form.tsx`, `people-view.tsx`.** The local form started with cooks and paid spots selected at £25 per person per week. With subscriptions enabled and a new owner, the button read “Get chow host and create group” and required 1,220 px of scrolling. A free route already exists.

- Try **Everyone cooks** as the default for new groups, with a clear way to offer free or paid spots. This is a product choice to test. Leave existing groups and subscription entitlements alone. Explain any owner subscription separately from what diners agree to pay cooks.
- Split creation into **Your table** (name, nights, food), **Your kitchen** (area and private address), then **How it works** (roles, capacity, contribution rule and review). Keep settings editable and validate each step. Retain the separate map opt-in. End with **Invite people** and **Choose your first night**.
- Move Copy invite or Share and Group settings into the host’s People summary. In the walkthrough they began at 2,141 and 2,905 px. Keep waiting requests prominent. Separate changing or revoking a link from sharing it.

**Pass when** someone can create a cooks-only group without checkout, see the visibility choice, then share an invite from the first screen of People. Check the paid, free-spot and subscription-exempt paths independently. A cancelled checkout must keep the draft.

## 4. Show recipes as soon as someone searches

**Cookbook · `saved-recipes.tsx`, `meal-form.tsx`, `dinner-recipe.tsx`.** The book already contains 162 recipes. At 390 × 844 the first row began at 725 px. Typing “curry no nuts” found 18 matches but pushed the first to 854 px. In a layout trial, collapsing the filters and shortening the repeated introduction brought it to 557 px, with three full matches visible.

- Lead with search, **Filters**, **30 min or less** and the match count. Keep active exclusions, their source and the reminder to check labels visible. Distinguish search terms from exclusions saved on the device. Clearing ordinary filters must preserve saved exclusions.
- Keep the dinner editor’s recipe picker and the book in People. Make the dinner route obvious with **Choose a recipe**. Preserve query, filters and list position on return. For zero results, offer to change the query or filters. Never silently relax exclusions.

**Pass when** the sample search shows at least two full results at 390 × 844 with the keyboard dismissed. Verify a smaller screen, long exclusions, no matches and keyboard navigation. At larger text sizes, prioritise complete text over result count.

## Throughout the work

- **Keep drafts and place · D1–D3, D5–D6.** In the walkthrough, Escape lost a typed group name, Back left the app with a sheet open and switching Week → Money → Week reset the scroll position from 600 px to zero for all four accounts. Close the top layer first and return focus. Guard unsaved changes on Back, Escape, close and outside taps. Keep drafts in memory per account, group and edited item. Clear on save, discard or sign-out. Restore each tab’s position. Check the on-screen keyboard, inline errors and sticky actions together.
- **Test real tasks.** Start with the fixtures in `tests/e2e/smoke.spec.ts` and `tests/e2e/recipe-book.spec.ts`. Add a viewport test for each role at each size above. Assert visible bounds, hit targets, unclipped labels and resulting bookings. Test keyboard-only use, 200% zoom, dark mode and reduced motion. Check the current wide layout separately. At 1366 px the local build still used a 404 px frame. Check for an existing wider layout before starting new desktop work.
- **Check the design with people.** Recruit five people, including a host and a couple. Alternate which version people see first. Ask them to change a pickup, say how many plates to pack, join from an invite, start a free group and find a dinner with an exclusion. Record first tap, time, help and errors in each version. Aim for four of five unaided completions per task and zero unintended charges, wrong diners or disclosures. Treat this as a usability check. Use a larger study for conversion claims.
- **Defer** a navigation redesign and broad Money rewrite. The current Money screen with nothing due was 72–79 words in this fixture. Fix the route to dinner first. Revisit discovery in areas without real listings and a wider desktop design after the core tasks have been tested.

## Basis and scope

Local Chromium walkthrough on 12 December using the built Worker, `npm run start:test`, temporary data and test subscriptions. The fixture had five dinner nights, three upcoming meals, four member households and a separate account without a group. Measurements are CSS pixels at default text size. For each role, the action is the answer row, the full options for joining this week or the cook’s action row. Layout trials changed the rendered page only. These are design proposals. No production traffic, analytics or user interviews were used.

Lettered references point to the November tasks in `chow/UX-PLAN.md`. This order replaces the older schedule. Invite sign-up already opens on Create account, Firebase skips the local recovery code, and push offers, calendar feeds and step-by-step cooking already exist. Keep those improvements.

---

<details>
<summary>November 2026 archive · Original measurements, task references and estimates</summary>
