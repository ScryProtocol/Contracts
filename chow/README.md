# chow

Dinner groups: neighbours take turns cooking, and everyone eats all week. Chow v8's dinner-group interface on
accounts and shared group data. Production is https://chow.eat.

- **The app** is a Cloudflare Worker (vinext, React) with a D1 (SQLite) database. Edit under `app/`.
- **In production** the built Worker runs under `scripts/serve.mjs` on a server of our own, behind nginx
  (see [Running it](#running-it)). `npm run dev` is for working on it; nothing of the dev server is in production.
- **Sign-in** is by Firebase Authentication where the deployment is set up for it (production is), and chow's own
  email-and-password accounts where it isn't (a fresh checkout, CI). See [Sign-in](#sign-in).

What it does:

- One account manages one or two diners, with separate dietary notes.
- Hosts choose singles, couples, or mixed groups and approve join requests.
- Discovery uses one geographic hotspot enclosing all of a group's approximate
  locations. Addresses and group conversations require accepted membership.
- Discovery includes example groups for singles, couples, and mixed households
  in the regular map and list. They have no separate mode or badge, remain
  previews, and cannot receive requests.
- Cooking turns and paid weekly spots cover diners according to the group's
  contribution rule. Couple bookings reserve both selected places atomically.
- A night nobody is cooking offers both ways in from its card: “I'll cook”,
  beside “Ask for dinner” (“Change”, once that household has asked).
- Money records confirm transfers made elsewhere; Chow does not move money.
- Hosts can remove a household, writing off what it still owed if need be; the
  owner can hand the group to a host or close it; anyone can download their
  data or delete their account from the household sheet.
- The map opens where you last looked (kept on this device only) and the list
  follows the map; Singles or Couples show every group that household could
  join, groups for everyone included; the list counts real groups, and practice
  groups carry the map's stitched edge and say first that they are examples.
- A new group is asked on its own, once it exists, whether to show on the map,
  with the soft patch as neighbours would see it; every listed group has a page
  to share (`/g/<id>`), and it and invite links unfurl in chats.
- Each group keeps its own time zone (the device's, for a new one): tonight is
  tonight where the group is, and the calendar feed's times follow it.
- Money says what to pay whom now: weeks that are over, by person, with their
  "how to pay me" note; weeks still running wait under Coming up, and the Money
  dot only shows for something to do.
- Chat is its own table: a message never makes a booking retry, the tab pages
  back through earlier messages and stays where you're reading, and where you've
  read up to follows your account to every device.
- Each account has a calendar feed to subscribe to once (`/api/calendar`, from
  the People tab): every dinner it cooks or is booked into, kept up as plans change.
- On a wide screen (a laptop, a desktop, a tablet) the same app opens out: the four
  sections down a rail on the left, tonight beside the week, the map in a pane of its
  own beside the list, sheets in the middle. A phone keeps the layout it always had.
- Where a deployment switches them on, chow has two monthly subscriptions of its
  own, paid and managed on Stripe's pages from the household sheet: chow+, a
  person's own, for planning recipes with AI, and chow host, a group owner's, for
  running paid spots in the groups they own. Members and diners pay chow
  nothing. Both are apart from the money members settle between themselves. See
  [chow+ and chow host](#chow-and-chow-host).
- Anyone signed in can report a group, a household in their group or a message
  in its chat to whoever runs chow, and the operator deletes a message, takes a
  group off the map or removes a household from the server. Nothing to set up.
  See [Reports and moderation](#reports-and-moderation).
- A paid group with a cook location in California says what the state asks a
  site to post beside a home kitchen: "Made in a Home Kitchen" with its permit,
  chow's fees and insurance, and where to complain about food safety. Nothing
  changes for any other group. See [California home kitchens](#california-home-kitchens).
- A dinner lists allergens from the 14 UK food law names (chips in the dinner
  form, and anything else as text), and one whose recipe was planned with AI says
  so beside them.
- Every account has a recipe book (People): the recipes it saves from dinners,
  writes by hand or plans with AI, up to 100. The contents read chapter by
  chapter, and a search reads names and ingredients; a recipe's page turns to the
  next, scales every amount to the plates asked for (in a dinner's form, to that
  dinner's), ticks ingredients off, and opens a step at a time at the stove,
  with a timer for each time a step names and the screen kept on. A star, a
  chapter and the cook's own note sit beside a recipe, never in it. One recipe
  or the whole book prints (or saves as a PDF) with a cover and contents.
- A dinner's recipe reads the same way in the dinner's own sheet: a page of the
  book, scaled, ticked off, shared, printed, cooked a step at a time and kept
  in your own book with one press. Its cook is offered the plates booked to
  scale to, and at the stove is told them with the food notes of who's eating.
- Beside it is the chow cookbook: 162 recipes that come with chow, eight dinners
  and a dessert to each of eighteen cuisines, each written for four, to cook
  from, put on a dinner or add to your own book. Desserts are a kind of dish to
  narrow to, in the cookbook and in your own book alike, and a search for
  "dessert" or "pudding" finds them. Either book narrows to a way of eating (vegan,
  vegetarian, pescatarian) and leaves out what someone can't eat: any of the 14
  allergens, or anything else typed in ("kiwi"), also said in the search itself
  ("curry no nuts", "gluten-free"). What's left out is kept on the device. It
  goes by what each recipe names and what its ingredients' names point to, and
  says so: a help in choosing, never a promise. See
  [The recipe book](#the-recipe-book).

## Sign-in

With `FIREBASE_API_KEY` and `FIREBASE_PROJECT_ID` set (the project's web config, see `deploy/chow.env.example`),
Firebase Authentication keeps the passwords and sends the mail about the account itself:

- **Signing up** makes a Firebase user in the browser (Firebase's SDK, fetched only when someone signs in). The browser
  hands chow the ID token; chow checks it and makes its own account and its own session (a host-only, HttpOnly
  cookie), and the browser lets go of Firebase's own sign-in. From then on that cookie is what says who you are.
- **A token is believed** only when its signature and claims check out against Google's published keys for this
  project (`app/lib/firebase-token.ts`), and Firebase, asked just then, still knows the user and the token
  (`app/lib/firebase-auth.ts`). A password reset or change at Firebase ends every older chow session at the next sign-in.
- **Nothing waits for a confirmed email.** No confirmation link is sent and no banner asks for one: a new account
  can put a group on the map, ask to join one found there and plan a recipe at once, and chow's own email about
  groups goes to the address as it was given (each with its link to stop them).
- **Forgot your password?** Firebase emails the reset link, and the new password is chosen on chow's own page for
  Firebase's links, `/auth/action` (`app/auth/action`, `app/components/auth-action.tsx`). The same page confirms an
  email, changes it, and undoes a change. Opening it only reads what the link's one-time code is for; the code is
  used when the button is pressed, so a mail scanner that follows every link can't spend it first.
- **Changing the password or email**, from the household sheet, is done with Firebase after proving the password; a new
  email takes effect when the link sent to it is opened.
- **Deleting the account** removes everything chow holds. The Firebase sign-in goes too when chow's sign-up made it;
  one that existed before (the Firebase project is shared with other apps) stays, and the answer says which. (A
  report the account made to whoever runs chow stays to be dealt with, without who made it or the words they added.)
- **Accounts from before Firebase** keep working: the first sign-in with the old password moves the account across
  (Firebase gets the same email and password, chow lets go of its copy). If Firebase already has that email under
  another password, or the password is forgotten, "Forgot your password?" joins the two: opening the reset link
  Firebase emails proves whose address it is. Until then a Firebase sign-in for that address is turned away (typing
  an address is no proof of owning its account), and the old password still signs in.

In the Firebase console, the project needs **Authentication → Sign-in method → Email/Password** enabled. Add the site's
domain under **Authentication → Settings → Authorized domains** too: links in Firebase's
emails name it as where to come back to (a reset or email change is refused with `auth/unauthorized-continue-uri`
when it isn't listed), and other sign-in methods (Google) cannot be offered without it. The wording and sender of
Firebase's emails are under **Authentication → Templates**; there, **Customize action URL** set to
`https://<the site>/auth/action` makes the links open chow's page rather than Firebase's plain one.

Without those two settings, accounts are chow's own, as they always were: an email and a password, a one-time
recovery code at sign-up, and a reset link by chow's own email. There is no confirmation step there either.

## Email

Two senders, for two kinds of mail:

- **About the account** (reset your password, your email changed): Firebase, where it is set up.
- **About groups** (requests and their answers, bookings, nights given up, offers and asks, nudges from a cook, new
  messages gathered up): chow itself, through [Resend](https://resend.com), as each account asked from its household
  sheet. Every such email has a link to stop them; following it shows a button, and pressing it is what stops them.

Notices are saved as things happen and sent every five minutes (`scripts/serve.mjs` runs the Worker's cron trigger).
To send real email set `RESEND_API_KEY`, `NOTIFY_FROM` (a From address on a domain verified with Resend, e.g.
`chow <chow@example.com>`) and `APP_ORIGIN` (where the app is reached; links are built from it and from nothing a
request says). Without all three, every notice is logged as one line and marked sent, so nothing piles up, and
`GET /api/health` says `"mail":"log"`.

## Notifications on a device

The same notices about groups also go to people's own phones and computers as notifications (Web Push), beside
email or without it, from the same five-minute run. Nothing about the account itself (a reset link, a changed email)
is ever pushed. Each device turns them on for itself: chow offers it once, after someone's first answer to a dinner
(never on arriving), and the household sheet has the switch, with "Send a test". On an iPhone or iPad they need chow
on the home screen first, and chow says how. Tapping one opens the group on the tab it's about, and the dinner.

To switch them on, give the deployment a key pair of its own and say who runs it:

```sh
npm run push:keys          # prints VAPID_PUBLIC_KEY=… and VAPID_PRIVATE_KEY=… for the env file
```

and `VAPID_SUBJECT` (`mailto:you@chow.example` or an `https://` address; the push services ask for it). Without all
three nobody is offered notifications and `GET /api/health` says `"push":"off"`; set but unusable, `"invalid"`, and
health answers 503. A new key pair turns them off on every device until it next opens chow, which then subscribes
again by itself. On Cloudflare, `wrangler secret put` each of the three. The worker that shows them is `public/sw.js`,
registered only on a device that turns them on; it caches nothing.

## chow+ and chow host

chow has two monthly subscriptions of its own, for a deployment that wants them. An account is on one at most. They
are off unless Stripe's four settings are there, and they have nothing to do with the Money tab: what members owe each
other is still settled between them, elsewhere, and chow moves none of it.

| | who it is for | what it unlocks | price in Stripe |
| --- | --- | --- | --- |
| **chow+** | a person, for themselves | planning recipes with AI ("Plan with AI") | $4.99 a month |
| **chow host** | the owner of a group | running paid spots in the groups they own, and everything in chow+ | $19.99 a month |

Which of the two a subscription is is read off the price it is on, each time Stripe is asked (`subscriptionTier` in
`app/lib/plus.ts`), and kept as `tier` on the account's row. A subscription on any other price unlocks nothing here.
That chow host includes chow+ is said in one place (`covers` in `app/lib/plus-tiers.ts`). chow host was first called
chow++, and is still `plusplus` wherever it is stored or sent (the `tier` on a row and in Stripe's metadata,
`STRIPE_PLUS_PLUS_PRICE_ID`, `spot.plusplus`): only the name people read changed, so nothing saved needs migrating.

**chow+ unlocks planning a recipe.** Where a deployment offers it, `POST /api/recipe` needs the account's own chow+
(or chow host): without it the answer is 402, "Plan with AI needs chow+.", before a turn is taken or anything goes to
Anthropic. The planner says so first, with "Get chow+" where the brief would be. It is the account's own, whoever's
group the dinner is in. Writing a recipe by hand, saved recipes and everything else are as open as ever. chow+ is only
offered where recipes can be planned at all (`ANTHROPIC_API_KEY`); with none of Stripe's settings, everyone plans
recipes as before.

**chow host unlocks running paid spots, and it is the group owner's to have.** Members and diners need no subscription:
they ask to join with a paid spot, start, resume and re-price their ongoing one, and add paid spots to a week, and chow
charges them nothing. What is asked is whether **the group's owner** is on chow host, in two places:

- *Pricing the spots.* Making a group with paid spots, giving a free group one need the owner's chow host. Making free, and every other setting, need nothing.
- *A paid spot being taken, by anyone.* Read off the group before and after each change (`spotTaker`), never off an
  action's name, so every way of taking one is covered.

Without it nothing is saved. The owner is told 402, "Paid spots need chow host.", and shown the way to it; anyone else (a
diner asking, a co-host approving or re-pricing) is told 409, "Paid spots are off here until the group’s owner is on
chow host.", and is never offered anything to buy. So that the screens can say it before anyone tries, `GET /api/chow`
marks each group and listing where that is so with `paidSpotsOff`. A free spot, cooking, owing a night, pausing and
leaving need nothing. The owner's row is asked of Stripe again first
once it is two days past what it paid for (`hasTier` in `app/lib/plus.ts`), so a lost "subscription ended" can't keep
spots running; with Stripe out of reach the row is believed, so an outage never blocks dinner.

What was already agreed stays. A paid spot going before the group needed chow host carries on untouched until it is next
started, resumed or re-priced; so does one started under the single chow Plus there was before this (see below). One
started under the owner's chow host is saved marked (`spot.plusplus`), and when that chow host ends (cancelled, unpaid, its
customer deleted, or the group handed to an owner who has none; a failed card Stripe is still retrying, and "ends on a
date", still count) every marked spot in the group pauses at its next daily roll, exactly as if its household had
paused it: weeks under way, payments already marked and plates they booked themselves keep their spots, and money
already owed is untouched. That roll reads rows only and asks Stripe nothing, so a row gone stale rolls on until a paid
spot is next taken in one of that owner's groups. Only its own household is shown a spot's mark. Practice groups run on
the device and are never asked.

The household sheet has a row for each, under its own mark (a plus for chow+, the owner's crown for chow host): its
name, one button, and one line saying who it is for ("For you: plan dinners with AI.", "For groups you own: run paid
spots. Members pay chow nothing.") or where the account stands. "Get chow+" and "Get chow host" go straight to Stripe's
Checkout, and "Manage" to Stripe's Customer Portal (the card, receipts, changing between the two, cancelling); Stripe sends the
browser back with `?plus=done` or `?plus=back`. An account on chow+ that asks for chow host is not sent to pay for a
second subscription: it lands on the portal's own page for moving the one it has to the other price, where Stripe says
what that costs before anything changes. Wherever an owner's change waits on chow host (a price in the group form, a paid
request to approve, a paid spot of their own), the same button stands where the save button would be: no confirm step,
and paying finishes the tap. Back from Checkout with chow host on, what they were doing is saved for them (kept in that
tab for half an hour, and only ever one of those changes). chow never sees a card and loads nothing of Stripe's into
the page. It keeps one row an account (`chow_plus`: the Stripe customer, how the subscription stands, which of the two
it is for, when it is paid to), and Stripe is given the account's email and id to make that customer with. Every
webhook about a subscription, and every return from Stripe's pages, does one thing: asks Stripe how that customer's
subscription stands and writes the answer down, so an event that arrives twice, late or out of order changes nothing (a
customer deleted at Stripe is simply forgotten). A failed card keeps a subscription while Stripe is still retrying it
and loses it when Stripe gives up. Deleting a chow account deletes its Stripe customer first, which cancels the
subscription at once with no refund (the sheet says so before they do); while Stripe can't be told, the account stays,
so nobody is billed for an account that has gone.

To switch them on, in Stripe (in test mode first):

1. Create two products, each with a monthly price: chow+ at $4.99 and chow host at $19.99. Copy the two prices' ids
   (`price_…`). The prices live in Stripe, not here: chow never shows an amount, Checkout does before anything is paid.
2. Save the Customer Portal's settings once (portal sessions fail until then), with cancelling allowed, and with
   customers allowed to switch plans between those two prices: moving from chow+ to chow host happens on the portal's page.
3. Limit customers to one subscription, and have a subscription cancelled when its payment retries run out.
4. Add a webhook endpoint at `https://<this site>/api/stripe` for `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` and
   `customer.deleted`, and copy its signing secret (`whsec_…`).
5. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PLUS_PRICE_ID` (chow+) and `STRIPE_PLUS_PLUS_PRICE_ID`
   (chow host): test keys in `.dev.vars`, live ones in `/etc/chow/chow.env` (then `systemctl restart chow`); on
   Cloudflare, `wrangler secret put` each. `deploy/chow.env.example` carries chow's own two price ids. The key and the
   signing secret are secrets and never belong in Git; a price id is not one.

`GET /api/health` then says `"plus":"test"` or `"plus":"live"`; `"off"` with none of the four, and `"incomplete"` with
only some of them, or with one price given for both (nobody is offered either, nothing is asked for, and health still
answers ok). On a machine of your own, `stripe listen --forward-to localhost:8787/api/stripe` forwards test-mode events
and prints the `whsec_…` to use.

**Coming from the single chow Plus.** Before this there was one subscription, which each household needed to take a
paid spot, set with `STRIPE_PRICE_ID`. That setting is no longer read: until both new ones are set, health says
`"incomplete"` and nothing is gated. Migration `0015_plus_tiers` adds `tier` and counts every subscription there
already was as chow+, until Stripe is next asked about its customer and its price says what it really is; one on a
price that is neither of the two then unlocks nothing while still being billed, so move such subscriptions to the
chow+ price in Stripe (or cancel them) as part of switching over. Households no longer need anything for a paid spot:
their ongoing spots carry on, and the old mark on them (`spot.plus`) pauses nothing and is shown to nobody. Paid spots
in a group whose owner isn't on chow host yet can't be newly taken, resumed or re-priced until they are.

Not here yet: tax (VAT, Stripe Tax), trials and promotion codes, terms and privacy wording that names Stripe, the
prices shown in chow itself (Checkout shows them before anything is paid), a notice when the end of an owner's chow host
pauses a group's spots (Stripe's own emails to the owner, and the line in People, say it for now), and a word to a
group's hosts when its owner hands it to someone who isn't on chow host.

## California home kitchens

In California a home cook may sell meals with a county or city permit, as a "microenterprise home kitchen operation"
(Health & Safety Code §113825, §§114367 to 114367.6), and a site that lists one has things to post beside it
(§114367.6). chow treats **a group whose spots cost and that has a cook location in California** as one
(`isCaHomeKitchen` in `app/lib/home-kitchen.ts`, by an outline of the state, so there is nothing to set). For those
groups, and no others:

- **Its info card gains three rows** (`app/components/home-kitchen-facts.tsx`): on the People tab, in Find's sheet and
  on its public page (`/g/<id>`). "Made in a Home Kitchen" with the permit's number and issuing agency, the year's
  permit limits and a link to the California Department of Public Health (CDPH); chow's fees, insurance and delivery, in
  one fixed sentence (`HK_DISCLOSURE`); and how to complain about food safety. Its link preview ends "Made in a Home
  Kitchen", with the permit once posted.
- **Group settings ask for the permit**: number, issuing agency (one tap for LA County), and optionally a business name
  and an address to show everyone. All optional, but a number is posted only with its agency and with "Share with
  health agencies" switched on, which the law has chow ask first; when that was agreed is kept (`homeKitchen` in the
  group's own document, so no table or column).
- **"Catering" is refused** in its name, description, business name, and its dinners' menus and notes, on the server
  and in the form.
- **Reports can be about "Food safety or hygiene"**, with CDPH's complaint page linked from the form. Such a report
  keeps the permit as posted then; `moderate show` prints it. After three unrelated ones about a kitchen in a calendar
  year the law has chow give that kitchen's name and permit number to the issuing agency within two weeks: that part
  is the operator's to do by hand.
`/california-home-kitchens` says all of it on one static page for anyone signed out, linked from the landing page and
from each of those rows. The numbers and links live in `app/lib/home-kitchen.ts`: `HK_LIMITS` holds the year's limits
(the sales cap is adjusted every January; CDPH publishes the new one), and `CDPH` its pages.

Not done by the code: registering with CDPH as an internet food service intermediary (form CDPH 9144), which the law
asks of a site that lists home kitchens, and telling cooks in writing a month ahead if chow's fees for them ever rise.

## Reports and moderation

Anyone signed in can tell whoever runs chow that something is wrong, and it needs no setting: it is on wherever chow
runs.

- **A group**, from the last line of its People tab, or of its public page (`/g/<id>`).
- **A household** in a group of theirs, from the small flag by it in People.
- **A message** in that group's chat, from the small flag on it.

One of four reasons (five for a [California home kitchen](#california-home-kitchens), which adds "Food safety or
hygiene"), a few words of their own if they like, and Send. A report is a row of its own (`reports`, see
`app/lib/moderation.ts`) holding what was reported as it stood then: the group's name; a household's name; or who said
a message, and what. Never an address or a food note. Nothing about the group changes and nobody in it is told.
Reporting the same thing again changes the report already open. `POST /api/reports` takes them: same-origin JSON and a
session, ten at once and then one every six minutes an account.

`GET /api/health` says how many are open (`"reports":{"open":2}`, never what they say), and each one made is a line in
the server's log (`"where":"reports"`), so whatever watches either can tell you to look.

Reading them, and acting, is done on the server itself with `scripts/moderate.mjs`, as root or the `chow` user:

```sh
cd /opt/chow/current
alias moderate='node --no-warnings scripts/moderate.mjs --port 8792 --data /var/lib/chow'
moderate                                          # the open reports, oldest first
moderate show 3f9a1c2b                            # one report: what it is about as that stands now, and what can be done
moderate delete-message <message id>              # out of its group's chat for everyone, and out of mail not yet sent
moderate unlist <group id>                        # off the map and its public page, and held off: its hosts can't list it again
moderate relist <group id>                        # lifts that hold; a host lists it again when they choose
moderate remove-household <group id> <account id> # out of that group, as a host's "remove anyway" does it
moderate dismiss 3f9a1c2b                         # looked at, nothing to do
moderate list --all                               # with the ones dealt with in the last 90 days
```

`show` prints the ids and the exact lines to run. Deleting a message, unlisting a group and removing a household each
close every open report about it; a closed report is kept 90 days and then goes. A household removed this way leaves
as one a host removes anyway: the nights it still cooked wait for a replacement cook with every booking kept, what was
owed with it on it is written off (Money says "written off by chow"), and it is told by chow. A group's owner can't be
removed from it: take the group off the map instead. A group held off the map carries on by invite link, and its
settings say why "On the map" can't be chosen.

There is no password to set because there is nothing to guess. The tool asks the running server through a door of its
own, `POST /api/moderation`, which opens to one key: the server makes it the first time anyone knocks and keeps it in
its database (`operator_key`), and the tool reads it straight off the database file (reading only, which is safe while
the server runs, as the nightly backup does). So whoever can read that file is the operator, and nobody else is: no
session opens the door, nginx passes none of it on from outside (`deploy/nginx-chow.conf`), and every change is made
by the server itself, by the same rules as any other. What the operator did is one line each in the log
(`"where":"moderation"`), by id, never by content.

On a checkout, `node scripts/moderate.mjs` finds `npm start` by itself (port 8787, `.wrangler/state`). On Cloudflare
there is no file to read: after one knock, `wrangler d1 execute <db> --remote --command "SELECT key FROM operator_key"`
gives the key, and `--url https://<the site> --key <it>` uses it.

When an account is deleted, its name and the words it added come off the reports it made, which stay to be dealt
with; reports about it stay until they are dealt with. An account's own copy of its data lists the reports it made.

## The recipe book

An account's saved recipes (`saved_recipes`, at most 100 a head), read as a book. `GET /api/recipes` lists them as
the contents do (what each takes, its star and chapter, and its ingredients' names and the allergens it names, for the
search and the filters), `?id=` reads one in
full and `?all=1` every one in full, which is what printing the book asks for. `POST` saves a recipe (the same one
twice is one row), `PUT ?id=` changes it, `DELETE ?id=` removes it, and `PATCH ?id=` marks its place in the book with
any of `{ starred, chapter, note }`: a chapter's name is up to 30 characters ("" for none) and a note up to 500.
Every route works on the signed-in account's own rows, and the writes are same-origin only.

- **A recipe's place in the book is kept beside it, never in it** (`starred`, `chapter`, `note`: columns of their
  own, `drizzle/0017_book.sql`). Marking one changes neither the recipe's text and fingerprint nor when it was saved,
  and a dinner that uses the recipe carries none of it. Chapters are only names on recipes: one exists while a recipe
  is filed under it. A download of your data holds each recipe with its star, chapter and note.
- **Scaling is on the page, not in the book** (`app/lib/recipe-scale.ts`). Asking for other plates multiplies the
  amount each ingredient leads with and writes it as a cook measures: grams and millilitres to round numbers, spoons
  and counts to kitchen fractions, a range at both ends, "2 x 400 g" by its count, and a count that's sized by the
  count itself ("1 small bunch" doubled is "2 small bunches"). An amount in words ("a pinch")
  stays as written and the page says so; the method, the times and the estimate per serving never change. From a
  dinner's form, Use this recipe puts the recipe on the dinner for as many as the page shows.
- **Cook it** (`app/components/cook-mode.tsx`) is the recipe a step at a time. Timers come from the step's own words
  ("simmer for 20 minutes"; a range offers its lower end), count against the clock so a sleeping phone doesn't lose
  them, and ring with a sound and a buzz where the device has one. The screen is kept on with the Screen Wake Lock
  API where the browser has it. Nothing of this is saved: closing the recipe ends its timers.
- **A dinner's recipe is the same page** (`app/components/dinner-recipe.tsx`, which draws `RecipePage` in the
  dinner's sheet): on a board in its cook's colour, with its marks in the colour of the day. It isn't in the reader's
  book, so there's no star, chapter, note, edit or page to turn; Save to recipe book keeps a copy as written, with the
  same `POST` as any other. Whoever cooks or hosts is offered the plates booked to scale to. While it's cooked from,
  the stove is all the sheet shows, and for the dinner's own cook, until the dinner has happened, it says the plates
  booked and the food notes of everyone booked at its top. What the device's books leave out is said at the top of
  the page here too.
- **A recipe is read for what its own words say** (`app/lib/recipe-read.ts`): which of the 14 allergens it holds, and
  the food style it suits. The allergens it names are taken at their word, and its ingredients' names are read for
  the ones it doesn't: butter is dairy whoever forgot to say so, and a jar points to what's usually in it (soy sauce
  to soy and wheat, stock to celery, a Thai curry paste to shrimp, Worcestershire sauce to fish). Words that only look
  the part are let be ("butter beans", "coconut milk", "pine nuts", "rice noodles"), and an ingredient that says what
  it's free of is believed ("gluten-free pasta", "vegan mayonnaise"). The style is the strictest the words allow:
  vegan only with nothing from an animal, honey included. The reading leans towards finding too much, since it's what
  hides a recipe from someone with an allergy, and it can't see inside a packet, so every screen that uses it says to
  check the labels. Nothing of it is stored: it's read again from the recipe each time.
- **Narrowing the contents.** Vegetarian shows vegan dishes too, and Pescatarian both: a style shows what suits it.
  Free from takes the 14 as chips and anything else as a word, which is looked for at the start of each word of the
  ingredients ("kiwi" finds "kiwis"); a word that names one of the 14 is that one ("milk" is Dairy, "shellfish" is
  Crustaceans and Molluscs, "nuts" is Tree nuts and Peanuts). A search can say the same in words ("no nuts",
  "dairy-free", "without kiwi", "vegan"), and what it's understood to leave out is said under it. What Free from
  leaves out is kept in the device's own storage (`chow.book.avoid`), never sent, and both books and every later
  visit go by it; a recipe opened some other way that holds any of it says so at the top of its page.
- **A recipe's page and its editor say what was read.** The page shows the style, and under the allergens named,
  any its ingredients point to that aren't ("Its ingredients also point to dairy (crème fraîche)"). The editor names
  allergens as a dinner's form does, the 14 as chips and anything else in words, and offers to name the ones the
  ingredients typed so far point to, so a recipe that's kept names them all and is found right.
- **The chow cookbook** (`app/lib/cookbook.ts`, the recipes in `app/lib/cookbook/`) is on no server: it's part of
  the app, fetched the first time the cookbook is opened, and adding a recipe from it saves a copy with the same
  `POST` as any other, which is then the cook's own. Its chapters are its cuisines. Each recipe says its food style
  and names its allergens in the words of the 14, and neither is taken on trust: `tests/cookbook.test.mjs` reads
  every recipe again and fails on an allergen its ingredients point to that it doesn't name, or a style its words
  don't bear out. It also holds the cookbook to the limits the server keeps a recipe to, to amounts that scale, and
  to a spread: in each file of sixteen dinners, at least five vegan, three vegetarian, three with fish and three with
  meat, five on the table in half an hour, five without gluten and six without dairy. A recipe has no nutrition
  estimate, so a dinner that uses one never reads as planned with AI. To add to it, write the recipe in one of the
  files and run that test, or `node scripts/check-cookbook.mjs <file>` while writing.
- **Desserts** are a kind of dish (`app/lib/recipe-kind.ts`), read from a recipe's name like a curry or a soup and
  stored nowhere, so the cook's own puddings sort themselves as the cookbook's do: "Desserts" is the last chip of the
  contents' kinds of dish, a dessert's tile draws a cake, and a search for "dessert", "pudding", "sweets" or "afters"
  finds them. A word of its own says so ("tiramisu", "brownies", "cheesecake"), or the sweet thing a dish is named
  for: an "apple tart" is a dessert and a "leek tart" a bake, a "pork and apple pie" stays a bake, and "fish cakes",
  a "Yorkshire pudding" and a "salmon mousse" are dinner. What a dish comes with never makes a dessert of it ("pork
  belly with apple compote"). The cookbook's desserts are one file (`app/lib/cookbook/desserts.ts`), one to each
  cuisine and filed in its chapter with that cuisine's dinners. The same test holds them to their own spread: every
  one says it's a dessert in its name and none has meat or fish, at least five are vegan, eight without gluten, six
  without dairy, nine without eggs, nine without nuts or peanuts and three on the table in half an hour; and no
  dinner's name may read as a dessert. Soaking, standing and chilling count as preparation, so a time is honest about
  when to start. Plan with AI plans a dessert when the brief asks for one.
- **Printing** (`app/components/recipe-print.tsx`) draws the recipe, or the whole book with a cover and a contents
  page, outside the app and only for the printer, then opens the browser's own print dialog: saving the book as a PDF
  is that dialog's "Save as PDF". Printing any other screen is as it was.

## Working on it

Node 22.18 or later (the tests and the server import `.ts` files directly).

```sh
npm ci
npm run dev                 # the dev server, with hot reload, on http://localhost:5173
npm run check               # types, lint, the rules' tests (node:test), the component tests (vitest)
```

Against the built Worker, as production runs it:

```sh
npm run build
npm run start:test &        # scripts/serve.mjs on 127.0.0.1:5174, on an empty database of its own in a temp directory
npm run test:integration    # every HTTP flow, with disposable accounts (tests/*integration.mjs)
npm run test:e2e            # in a real browser: sign up, a group, tonight claimed, a guest joins and books
npm run test:firebase       # sign-in by Firebase, against a stand-in for it on this machine; its own Worker and database
```

`npm start` is the same server on port 8787 with the local database under `.wrangler/state` (shared with `npm run
dev`) and settings from `.dev.vars` beside `package.json` (`KEY=VALUE` lines; Git ignores it). The test servers read
no settings file, start on an empty database, and refuse to start with a mail provider set; `npm run start:test`
refuses a live Stripe key too, and otherwise gives chow+ and chow host made-up settings that reach only a stand-in for
Stripe on this machine (`tests/stripe-stub.mjs`). Paid spots need their group owner's chow host there, so the integration
tests with a priced group play that stand-in themselves and give its owner chow host first (`tests/plus-http.mjs`).
`CHOW_CHROME` points the
browser tests at a Chromium of your own where Playwright's can't be downloaded. CI
(`.github/workflows/chow.yml`) runs all of the above on every push and pull request touching `chow/`.

The app is served at the root of its own address. To build it for a path instead (`https://example.com/chow/`), set
`NEXT_PUBLIC_BASE_PATH=/chow` for the build and the tests (`app/lib/base-path.ts`).

After changing `db/schema.ts`, `npm run db:generate` writes the migration; the server applies it as it next starts.
Migrations only ever add: an older build must keep running on a newer schema (that is what makes going back safe).

`GET /api/health` answers 200 with the build id, which optional parts are switched on (never a value), whether the
database has every table and trigger, whether its schema is the one this build was made for, whether notices are
going out, and how many reports are waiting to be looked at; 503 when any of the first four is wrong. A request that fails unexpectedly answers with a short reference
(`… (ref 3f9a1c2b).`) that matches one JSON line in the server's log with the route, action, error and stack.

## Running it

Production is the built Worker under `scripts/serve.mjs`, as a systemd service on loopback, with nginx in front.

`serve.mjs` hosts the Worker in workerd through Miniflare's library, and nothing of `wrangler dev` is around it: no
database explorer, no `/cdn-cgi/` trigger paths, no inspector, no file watcher. It does what a hosting platform would
otherwise do: applies the migrations the database hasn't had before serving, runs the Worker's five-minute cron
trigger (which sends the waiting notices), and asks its own `/api/health` every half minute, exiting when the runtime
has stopped answering so systemd starts a fresh one.

| What | Where on the server |
| --- | --- |
| Releases, and the one running | `/opt/chow/releases/<time>-<build>/`, `/opt/chow/current` |
| The runtime (Miniflare, 28 packages) | `/opt/chow/runtime/<lockfile hash>/node_modules` |
| The database (one SQLite file) | `/var/lib/chow/v3/d1/miniflare-D1DatabaseObject/` |
| Settings and secrets | `/etc/chow/chow.env` (see `deploy/chow.env.example`) |
| Nightly backups, the last 14 | `/var/backups/chow/` |
| The service, and its log | `chow.service` (user `chow`), `journalctl -u chow` |
| The nginx site | `/etc/nginx/sites-available/<domain>` (from `deploy/nginx-chow.conf`) |

### Deploying

```sh
deploy/deploy.sh root@server chow.eat
```

It runs the checks and the build here, uploads a release holding only the built Worker, the scripts that run it and
the migrations, takes a checked backup of the database, points `/opt/chow/current` at the new release and restarts
the service, and then insists: `/api/health` must answer ok with the new build's id within a minute, or
`/opt/chow/current` goes back to the release before and the service restarts on that. Then it installs the nginx
site if it changed (tested before it is loaded, put back if the test fails) and checks the public address from
outside. Nothing is uploaded from `.dev.vars`; settings are edited on the server (`/etc/chow/chow.env`, then
`systemctl restart chow`).

Going back by hand: `ln -sfn /opt/chow/releases/<older> /opt/chow/current && systemctl restart chow`. The last five
releases are kept. If a release went out with a bad migration, restore the backup from before it as well (below).

### nginx

nginx is the only thing that may speak for the visitor, so the site file (`deploy/nginx-chow.conf`) has it name the
site itself (`Host`, fixed: chow's same-origin check and links rest on it), say who the visitor is
(`X-Forwarded-Proto`, and `X-Forwarded-For` with the visitor's address appended last, which is the hop chow reads for
its sign-in limits), drop the headers a visitor could write to pass as a hosting platform or another address, refuse
any address holding a backslash or `cdn-cgi`, and send `Strict-Transport-Security`. The other security headers
(Content-Security-Policy, no framing, no sniffing, referrer and permissions policies) are the app's own
(`app/lib/security-headers.ts`). Anything else the site serves beside chow goes in
`/etc/nginx/snippets/<domain>-extra.conf`, which the site file includes when it exists.

Unless the deployment sets `TRUST_PLATFORM_HEADERS=1`, which is only right where a hosting platform such as ChatGPT
Sites sets those headers itself, the Worker also drops every `oai-authenticated-user-*` header at its own door
(`build/sites-worker.ts`, `app/lib/platform-headers.ts`), and "Move an existing ChatGPT account" isn't offered.

### Backups

`chow-backup.timer` runs `scripts/backup.mjs` every night: SQLite writes a consistent copy of the database while the
server runs, the copy is opened and checked (integrity, and that every group in it reads), and the last 14 are kept
in `/var/backups/chow/`. The deploy script takes one more before every switch.

**These copies are on the same machine as the database.** Copy them somewhere else as well (rsync or rclone from a
timer, to storage that isn't this server): a backup that dies with the disk is not one. Nothing does that yet.

Restoring: stop the service, put a copy in place of the database file, start it.

```sh
systemctl stop chow
cd /var/lib/chow/v3/d1/miniflare-D1DatabaseObject
rm -f *.sqlite-wal *.sqlite-shm
install -o chow -g chow -m 600 /var/backups/chow/chow-<when>.sqlite "$(ls *.sqlite | grep -v metadata)"
systemctl start chow
node /opt/chow/current/scripts/backup.mjs --check /var/backups/chow/chow-<when>.sqlite    # look at a copy without restoring it
```

The database file's name comes from the database id in `vite.config.ts`: change that id and the server opens a new,
empty database beside the old one.

### Checking a deployment

```sh
curl -fsS https://chow.eat/api/health                    # ok, the build id, what is switched on, the migration
curl -sI https://chow.eat/sw.js                           # text/javascript, and no long Cache-Control
journalctl -u chow -n 50                                  # the server's log
systemctl list-timers chow-backup.timer                   # when the next backup runs
curl -s --path-as-is -o /dev/null -w '%{http_code}\n' 'https://chow.eat/..\cdn-cgi/explorer/api/d1/database'   # 400
curl -H 'oai-authenticated-user-id: probe' 'https://chow.eat/api/auth?legacy=1'                                 # {"legacyName":null}
curl -s -o /dev/null -w '%{http_code}\n' -X POST 'https://chow.eat/api/moderation'                              # 404: the operator's door is never passed on
```

Never run the test suites against a deployment: they make and delete accounts. They start servers of their own.

### On Cloudflare instead

The same build deploys to Cloudflare Workers with a hosted D1: a real database id in place of the placeholder in
`vite.config.ts`, `npm run db:migrate -- --remote`, the settings as `wrangler secret put <NAME>`, and the cron
trigger and backups (D1 Time Travel) become Cloudflare's to run. Nothing in the app is specific to the server above.

`NOMINATIM_CONTACT` names who runs this deployment in the User-Agent of area searches, as Nominatim's usage policy
asks; without it the User-Agent carries only the app's address.

The app installs to a home screen: `app/manifest.ts` is the web manifest, served at `/manifest.webmanifest`, and the
icons in `public/icons/` come from `node scripts/make-icons.mjs` (needs `rsvg-convert`), which renders Simmer's face from
`public/favicon.svg`. Zen Maru Gothic is served from `app/fonts/` (SIL Open Font License, `app/fonts/OFL.txt`) rather than
fetched from Google Fonts.

See `IMPLEMENTATION.txt` for storage, privacy, and contribution details.
The platform authentication reference below is used only by the legacy-account
migration option. Normal Chow sign-in uses `/api/auth` and a secure HttpOnly cookie.

## Runtime reference: Vinext starter

What the project was started from, kept for the parts still in use (the dev server, the build, the hosting platform's
identity headers). Where it and the sections above disagree about running the built Worker, the sections above are right.

A clean full-stack starter running on [vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`
- Portable: Windows, macOS, or Linux; no Bash required
- Managed Linux: managed Linux runtime with Bash, `flock`, `curl`, `sha256sum`, and GNU `timeout`
- Git is required only for publishing

## Sites Lifecycle

The Sites initializer copies the shared starter and selects managed-linux only when `SITES_MANAGED_LINUX_CONTAINER=1`; otherwise it selects portable. It saves the selection only in ignored `.sites-runtime/execution-profile.json`. Both profiles copy/configure first, then use the plugin's separate `install-dependencies.mjs` step to measure installation independently. Edit source under `app/` and follow the Sites skill for installation, preview, builds, and publishing.

Run `node <plugin-root>/scripts/configure-execution-profile.mjs` only when the profile is unknown for the current checkout and environment. Profile changes do not alter tracked source or require reinstalling otherwise-valid dependencies; restart an existing preview to use the new selection. Do not commit or upload `.sites-runtime/`.

This starter does not use `wrangler.jsonc`.

`install:ci` runs `npm ci` once against the shared lockfile, disables parent-workspace discovery, and includes required dev/optional dependencies despite production/omit settings. Sharp defaults to prebuilt binaries unless explicitly configured otherwise. Do not overlap installers.

- **Portable:** Preserve host HOME, npm cache, registry, proxy, temporary paths, retry/concurrency settings, and lifecycle-script policy. Use `--prefer-offline --no-audit --no-fund`.
- **Managed Linux:** Use the existing project-local HOME/cache/tmp setup and Linux install lock, tarball preflight, and timeout. Restore the image-seeded npm cache only when its lockfile hash matches; retain network fallback. Builds keep their existing timeout. These helpers are not invoked by the portable profile.

`scripts/sites-env.mjs` preserves the caller's HOME, npm cache, proxy, XDG, and temporary-directory configuration while defaulting Wrangler and Miniflare state to the checkout. If npm reports an unwritable cache, select a writable path with `npm_config_cache` for that install. The `dev` and `start` scripts also keep Wrangler logs inside the checkout. Generated `.sites-runtime/` and `.wrangler/` directories are disposable and ignored by Git.

On portable, `npm run dev` uses `vinext dev` with HMR, starting at port 5173. Vinext records the running server in ignored `.vinext/` state, rejects an ordinary duplicate launch, and recovers stale state after a stopped process; exactly simultaneous starts can race. Pass `--port <port>` or `--hostname <host>` after `npm run dev --` when needed; keep portable previews on loopback.

For browser QA on managed Linux, use `sites-preview start`. The project's dev script runs Vite and accepts the supervisor's `--host 0.0.0.0 --port 4173 --strictPort` arguments. The internal browser uses `http://terminal.local:4173/`; it is not a user-facing URL. The supervisor owns the preview lifecycle. The ignored local profile survives the supervisor's cleared process environment.

The portable profile simulates ChatGPT sign-in only for loopback development requests. Visit `/signin-with-chatgpt?return_to=/` to sign in as `local_seedy` (`seedy@sites.test`, display name `Seedy`) and `/signout-with-chatgpt?return_to=/` to sign out. The development cookie preserves that identity across server restarts. Mock auth is disabled in the managed-linux profile and is not included in production builds; hosted authentication remains dispatch-owned.

The Worker uses `vinext/server/fetch-handler`, including Vinext's config-aware image handling. After building, `npm start` runs that Worker on `127.0.0.1` under `scripts/serve.mjs` (see Running it, above), sharing the database in `.wrangler/state` with the dev preview; it does not deploy the site or simulate sign-in. Pass `npm start -- --port <port>` to select a different port.

Local previews use Miniflare's placeholder `Request.cf` metadata without a network lookup. Set `CLOUDFLARE_CF_FETCH_ENABLED=true` to opt into fetching preview metadata; this setting does not change hosted request metadata.

Local tool usage metrics are disabled by default. Set `WRANGLER_SEND_METRICS=true` to opt in.

## Included Shape

- edit site code under `app/`
- `app/chatgpt-auth.ts` provides optional dispatch-owned ChatGPT sign-in helpers
- `ANTHROPIC_API_KEY` is an optional server-only secret for recipe planning with Claude (`/api/recipe`). Set it as a Worker secret; it is never committed or sent to the browser. Without it, Plan with AI shows as unavailable.
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/index.ts` reads the D1 binding from the Cloudflare Worker environment
- `db/schema.ts` holds the Drizzle tables; `drizzle/` holds the migrations generated from it
- `@cloudflare/workers-types` provides Worker types; `cloudflare-env.d.ts` declares optional `DB`/`BUCKET` bindings—update these declarations if binding names change
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

Signed-in visitors receive both `oai-authenticated-user-id` and `oai-authenticated-user-email`. Private Sites require every visitor to sign in; public Sites may also have anonymous visitors, for whom neither header is present.

The user ID is stable for the same user on the same Site and different across Sites. Use it as the durable user key; use email and name for display or contact purposes.

SIWC-authenticated workspace sites may also receive `oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty `name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by `oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const userId = requestHeaders.get("oai-authenticated-user-id");
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use the returned `userId` as the stable user key for user-owned records; do not use email as a durable identifier.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send anonymous visitors through Sign in with ChatGPT.
- In a Server Component, start sign-in with `<a href={chatGPTSignInPath(returnTo)} target="_top">`. The auth helper module is server-only; do not import it into a Client Component.
- Do not use `fetch`, XHR, a client-side router, or a framework link that can prefetch the sign-in route. SIWC must start as a top-level navigation.
- Never request the AuthAPI authorization endpoint directly. The dispatch-owned `/signin-with-chatgpt` route must start the SIWC flow.
- Use `chatGPTSignOutPath(returnTo)` for browser sign-out links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the OAuth cookies, and identity header injection. Do not implement app routes for those reserved paths. Routes that do not import and call the helper remain anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the Sites hosting platform's access policy controls for workspace-wide restrictions, or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write actions tied to the current ChatGPT user. Leave public content anonymous.

## Local D1 migrations

Generate SQL with `npm run db:generate` after changing `db/schema.ts`. The server applies every pending migration in
`drizzle/` as it starts and records it in `schema_migrations`, so there is nothing to run by hand; `npm run db:migrate`
does the same for a database nobody is serving (`-- --dry-run` to look, `-- --remote` for a Cloudflare D1 database).

## Diagnostic Commands

- `npm run install:ci`: perform the one locked dependency install
- `npm run dev`: start the Vite/Vinext development server
- `npm run build`: build the deployable Sites artifact
- `npm run start`: run the built Worker locally, as production does (`scripts/serve.mjs`)
- `npm run db:generate`: generate Drizzle migrations after schema changes

When using the Sites plugin, follow its skill instructions for installation, builds, and publishing. These npm commands remain available for standalone use.

The portable build runs Vinext directly without a host `timeout` command. The managed-linux build uses `scripts/build-verified.sh` and its existing `SITES_BUILD_TIMEOUT` setting.

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
