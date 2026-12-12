# chow — improvement plan, round two

Date: 2026-11-10. Scope: `chow/` at `11e12a1` on `main`, plus the uncommitted email-confirmation work. This
replaces the plan of 2026-11-07, most of which landed on Nov 8 (`git show 11e12a1:chow/PLAN.md` has it in full; what
it left open is folded in below and listed under "Carried over").

How it was made: five audits of the committed build on throwaway databases (every flow walked in a real browser at
phone size; the server rules and data growth, measured; a security review with live probes on loopback; the client
code and build output; tests, CI and operations), and outside reading on how real dinner co-ops run. Production was
never contacted. Each finding says how it is known: **reproduced** (run during the audit), **read** (in the code, at
the line given) or **inferred** (follows from the code; needs a look at the box). The scripts and 316 screenshots are
in `/workspaces/chow-audit-2026-11-10/` (outside the repository, on this machine only): `server/`, `security/`,
`client/`, `ops/`, `ux/shots/`.

Sizes: S is under half a day, M one to two days, L three or more.

## Progress

Kept here so a run that stops midway can pick up where it left off: a row means the item's "done when" holds on
`main`. Work top to bottom unless a row says otherwise.

**2026-11-27: production moved off the dev server, sign-in moved to Firebase, live at https://chow.eat.** All of it
is in the working tree, deployed from there, and not committed (see "Still open"). `README.md` describes how it runs.

| Landed | Where |
| --- | --- |
| Today 1: the explorer answered from the internet on the pogchamp.tv copy (`/chow/..\cdn-cgi/…`, `Host: localhost`). Closed. The nginx logs kept (14 days) show only `GET …/d1/database` listings from this workspace's own addresses, no query | nginx, then 0.1 |
| Today 3, 4, 5: `public/` is served; chow's own mail was never set up (`"mail":"log"`); no live group has a marked payment, so none is stuck | `/api/health`, the box |
| 0.0 The confirmation work is finished rather than parked: Firebase sends the link (2.1) | `app/lib/firebase-*.ts`, `drizzle/0007_firebase.sql` |
| 0.1 and Phase 1 (the "stays on the box" branch): nothing of `wrangler dev` runs. The built Worker is hosted by `scripts/serve.mjs` (workerd through Miniflare's library: no explorer, no `/cdn-cgi/` handlers, no inspector, no watcher), as its own Unix user under systemd, behind an nginx site with a fixed `Host` | `scripts/serve.mjs`, `scripts/worker-host.mjs`, `deploy/` |
| 0.2 `public/` is served by the Worker (the `ASSETS` binding); the smoke test asserts a mascot, Leaflet and `window.L` | `scripts/worker-host.mjs`, `tests/e2e/smoke.spec.ts` |
| 0.3 Settings load from one env file; health says which parts are on, never a value; links in mail come from `APP_ORIGIN` only, and without it mail counts as off | `app/api/health/route.ts`, `app/lib/notify.ts`, `app/api/auth/route.ts` |
| 0.4 The server runs the cron trigger itself; health turns 503 when a notice has waited over 30 minutes | `scripts/serve.mjs`, `app/api/health/route.ts` |
| 0.5 "Remove anyway" keeps the spot of a week under way and writes off after dropping; no change can save a group at odds with its own marks. Not done: a co-host's write-off still marks their own debt to the leaver | `app/lib/domain.ts`, `tests/remove-anyway.test.mjs` |
| 0.6 in part: the forgot form no longer asks for a password it has no field for; arriving by invite or to start a group opens on "Create account"; with Firebase there is no recovery code to lose. Not done: `email-auth.tsx` has no component tests (the browser tests cover it) | `app/components/email-auth.tsx` |
| 0.7 Only failures count, after the check, so one address spends its own allowance; a reset token's account id keys nothing | `app/api/auth/route.ts`, `tests/firebase/sign-in.mjs` |
| 0.8 Test servers start on an empty database in a temporary directory, read no settings file, and refuse a mail provider | `scripts/start-test.mjs`, `scripts/firebase-tests.mjs` |
| 0.9 in part: the database is out of the checkout (`/var/lib/chow`); a nightly, self-checked copy, 14 kept. Not done: copies off the box, a weekly restore drill | `scripts/backup.mjs`, `deploy/chow-backup.*` |
| 0.10 Health compares the applied migration with the build's own and checks tables and triggers; the server exits when the runtime stops answering and systemd restarts it; releases sit behind a symlink, and a deploy that isn't healthy within a minute is put back | `app/api/health/route.ts`, `scripts/serve.mjs`, `deploy/deploy.sh` |
| 0.11 in part: `concurrency`, `permissions`, the schema drift check, the Firebase tests. Not done: a Playwright cache, a bundle budget, and CI has still never run | `.github/workflows/chow.yml` |
| 2.1 Email confirmation, built on Firebase and then switched off (2026-11-29): nothing waits for a confirmed email, no confirmation link is sent, and mail about groups goes to an address as given. One check stays: a Firebase sign-in takes over an account from before Firebase only once a reset link has proven the address | `app/api/auth/route.ts`, `app/api/chow/route.ts`, `app/lib/notify.ts`, `tests/firebase/sign-in.mjs` |
| 2.4 The stop-email link shows a button; POST acts; mail carries one-click unsubscribe headers. `RESEND_URL` is honoured for loopback only | `app/api/notices/route.ts`, `app/lib/notify.ts` |
| 3.5 in part (push): every group notice goes to each device that turned notifications on, within five minutes, with or without Resend; offered after a first answer, never on first visit; iOS told about the home screen; a tap opens the group, tab and dinner. Pure Web Crypto (VAPID, aes128gcm against RFC 8291's example), no dependency. Not done: the offline shell, the second half | `app/lib/web-push.ts`, `app/lib/notify-push.ts`, `app/api/push/route.ts`, `public/sw.js`, `app/components/push.tsx`, `drizzle/0008_push.sql` |
| 5.1 Tonight mode (2026-12-11, with the recipe book): a recipe opens a step at a time in large type, with a timer for each time a step names and the screen kept awake (Cook it, on a recipe's page in the book). A dinner's recipe is that same page in the dinner's sheet, and its cook opens it from there with the plates booked and the food notes at the top | `app/components/cook-mode.tsx`, `app/components/dinner-recipe.tsx`, `tests/components/cook-mode.test.tsx`, `tests/components/meal-detail.test.tsx` |
| 7.1 Calendar and stop-email keys are HMACs with `KEY_SECRET`; chow's own reset links don't exist where Firebase resets. Not done: a "New calendar link" button | `app/lib/auth-crypto.ts` |
| 7.4 Content-Security-Policy, no framing, referrer and permissions policies from the Worker; HSTS from nginx | `app/lib/security-headers.ts`, `deploy/nginx-chow.conf` |
| 9.2 The README is rewritten around what runs now | `README.md` |
| pogchamp.tv/chow redirects to chow.eat (302); its copy is stopped, not removed (`/var/www/chow`). Both of its accounts also exist on chow.eat | nginx on the box |

**Still open, first:** commit and push (Today 2: this Codespace still holds the only copy of the source, now with all
of the above uncommitted; the server has built files only), then let CI run. Copies of the backups off the box. A mail
provider for chow's own email (`RESEND_API_KEY`, `NOTIFY_FROM`), or it stays logged only. In the Firebase console: add
`chow.eat` to the authorized domains and set the email templates' sender name. Then the rest below, from 2.2 on.

## Where it stands

The product is in better shape than its plumbing. The interface is polished and the rules are careful; the way it
is run is where the risk is.

| Check | Result on Nov 10 |
| --- | --- |
| Working tree | red: `tsc` fails at `app/api/chow/route.ts:113` and `tests/notices.test.mjs` cannot load, both from the half-done confirmation work |
| At `11e12a1` | 306 unit, 15 component, 13 integration files and the browser smoke all pass; lint clean |
| Remote | nothing of chow is pushed: `main` is 330 commits ahead of `origin/main` with no common ancestor, so CI has never run |
| Cold load, signed in | 17 requests, 309 KB; 258 KB of gzipped JS; Week usable in 2.5 s on a throttled phone (150 ms, 1.6 Mbps, 4× CPU) |
| A group's row | grows 13.2 KB a week with a recipe on each dinner (6.75 KB without) and stops accepting changes at 750 KB: week 57 (week 111 without) |
| One booking, server CPU | 56 ms at six months, 142 ms at a year, 456 ms at two |
| Dependencies | 23 outdated (vinext 1.0.0-beta.5 against 1.4.4, wrangler 4.92 against 4.159); `npm audit` lists 33, the one critical in `next`, which is not in the Worker |

Leave alone, because the audits tried to break them and could not: password and session handling, server-side
authorisation (26 actions as a stranger and 17 as a member against host-only targets were all refused), the privacy
projection and the coarse map grid, compare-and-swap writes with notices gated on the write, time zones and DST, the
sheets' keyboard handling, "Saving…" and kept drafts on every failed save, the usual week's "when you save" preview,
the "Show it on the map?" step, the group page, and the copy voice.

## At a glance

| | What | Size | Why here |
| --- | --- | --- | --- |
| Today | Five checks on the production box | minutes | they say how urgent Phase 0 is |
| 0 | Safe and green | twelve S | a database door, blank pictures, a broken reset form, a bug that bricks a group |
| 1 | Off the dev server | M | the cause of most of Phase 0 |
| 2 | Mail people can trust | M to L | every reminder after it rides on the sender |
| 3 | The week runs itself | L | the biggest gap for members: nothing happens by the clock |
| 4 | The first week | M | where new people fall out |
| 5 | Cooking, eating, paying | M to L | what a group uses every week once it is going |
| 6 | Fast at two years old | L | 6.1 and 6.2 are cheap and worth doing early |
| 7 | Privacy and abuse | M | 7.1 at once if check 1 found the door open |
| 8 | Reach | M | accessibility, groups outside the UK, weak signal |
| 9 | Housekeeping | M | template leftovers, a true README, tests where the logic is |

## Today: five checks on the production box

None of these could be checked from here. Each takes minutes.

1. **Can the internet run SQL on the database?** `npm start` is `wrangler dev` (`package.json:17`), a development
   server. Wrangler 4.92 serves a database explorer under `/cdn-cgi/explorer/api/`, on by default, guarded only by a
   local-looking `Host`. The README's nginx block (`README.md:130-142`) forwards the visitor's `Host` and the raw
   path, and the dev server reads `\` as `/`, so `/chow/..\cdn-cgi/…` sent with `Host: localhost` gets through
   wherever chow's server block is the default for its listener (the copy in `local/nginx/pogchamp.conf` has one TLS
   server block, so it would be). Reproduced twice: here against a local instance (listed the database, ran a
   `SELECT`), and by the security audit through a real nginx with the README's block (read a password-hash row;
   `CREATE TABLE` and `DROP TABLE` succeeded).

   ```sh
   curl -s --path-as-is -H 'Host: localhost' 'https://pogchamp.tv/chow/..\cdn-cgi/explorer/api/d1/database'
   ```

   JSON naming `DB` means it is open. Close it with 0.1, then search the nginx access logs for `cdn-cgi`. If it was
   used, treat the database as copied: do 7.1 first (it kills every link that can be forged from a stored password
   hash), then ask members to change their passwords.
2. **Is there a second copy of the code?** As far as this checkout shows, the Codespace holds the only one (no chow
   commit is on any remote branch as of the last fetch, on Aug 1), on a disk that is 94% full. Push to a private
   remote (`git push origin main` is refused, the histories are unrelated; a new repository or branch works). Done
   when `git branch -r --contains HEAD` prints a branch.
3. **Do the pictures and the map load?** The built Worker answers every file from `public/` under `/chow` with an
   empty 200: no mascots, no map ("The map couldn’t load right now."), no icons, no favicon (reproduced;
   `ux/shots/02-find-raw-as-served.png`). `npm run dev` serves them, which is how it hid, and the smoke test never
   looks at an image. Fix in 0.2.

   ```sh
   curl -so /dev/null -w '%{size_download}\n' https://pogchamp.tv/chow/mascots/simmer.svg   # 2662 is right, 0 is the bug
   ```
4. **Does any email leave?** Three separate reasons it may not. `npm start` reads `dist/server/.dev.vars`, not the
   `chow/.dev.vars` the README names (reproduced: with the file where the README says, only `DB` is bound and the
   sender answers 503), and a build empties `dist/`. The cron trigger never fires under `wrangler dev` (its own log
   says so), so only the README's timer sends anything. And with no provider set every notice is "logged and marked
   sent", silently, so "Forgot your password?" mails nothing. Call the sender as the README shows and read `provider`
   in the answer; `systemctl list-timers | grep -i chow`; confirm `APP_ORIGIN` is set (0.3).
5. **Is any group stuck?** "Remove anyway" on a household with a paid spot leaves the group refusing every change
   for good (0.5). `node /workspaces/chow-audit-2026-11-10/server/bricked.mjs <a copy of the production .sqlite>`
   should print `"stuck":0` (the local database: 0 of 129).

## Phase 0 — Safe and green (S each, in this order)

- **0.0 Park the half-done confirmation work on a branch**, with all of its files: the journal is tracked but
  `drizzle/0006_verified.sql` and its snapshot are not, so `git commit -am` would leave a journal naming a missing
  file and `scripts/migrate.mjs:53` would throw. It is finished in 2.1. Done when `npm run check` passes on `main`.
- **0.1 Close the dev server's doors.** Set `X_LOCAL_EXPLORER=false` in `scripts/sites-env.mjs` (checked here: the
  explorer then answers 404). In nginx: a fixed `proxy_set_header Host pogchamp.tv;` instead of `$host`, a 400 for
  any URI holding a backslash, `%5c` or `cdn-cgi`, and a default server that drops hosts it does not know. Run chow
  as its own Unix user: `--inspector-port 0` opens an unauthenticated debugger on a random loopback port (the audit
  attached and read `NOTIFY_SECRET`). Put all of it in the README's nginx block. Done when the curl of check 1
  answers 400 or 404 and an integration test asserts the explorer path is not 200.
- **0.2 Serve `public/`.** Add `assets: { binding: "ASSETS" }` to the Worker config (`vite.config.ts:17-40`): vinext
  resolves static files only `if (env?.ASSETS)` (`node_modules/vinext/dist/server/app-router-entry.js:49`). Two
  audits made the change on a copy and every file served. Have the smoke assert a mascot's `naturalWidth` and
  `window.L` with tiles stubbed. Done when `curl -s $ORIGIN/chow/vendor/leaflet.js | wc -c` prints 147552 and the
  smoke fails without the binding.
- **0.3 Secrets that load, links that cannot be pointed elsewhere.** `npm start` passes `--env-file` with an
  absolute path to `chow/.dev.vars` (a relative one is not found). `/api/health` says which optional settings are
  present (`mail: "resend" | "log"`, `origin`, `recipes`), never their values. Links in mail come from `APP_ORIGIN`
  only: `app/api/auth/route.ts:197` falls back to the request's `Host`, so a `forgot` posted with
  `Host: evil.example` mails the victim a genuine reset email pointing there, and the token works on the real site
  (reproduced). Without `APP_ORIGIN`, mail counts as off. Done when health on the box says `mail: "resend"` and the
  host-header test queues no foreign link.
- **0.4 Mail that is seen to go.** Commit a systemd service and timer for `POST /api/notices` (today it is README
  prose) and have health report `notices: { unsent, oldestMinutes }`, 503 past 30 minutes. Done when stopping the
  timer turns health red.
- **0.5 "Remove anyway" must not brick the group.** `member.remove` marks the leaver's unpaid lines paid
  (`app/lib/domain.ts:1035-1038`), then `dropMember` deletes their spots from this Monday on (`:817`); the marked
  lines vanish and `checkLedger` (`:1563`) refuses every later change, `group.close` included (reproduced:
  `server/p8-remove.mjs` on the rules, `server/r10-remove-http.mjs` over HTTP). Same root: a paid member whose
  running-week lines are all received can neither leave nor be removed until Monday. Keep spots in weeks that have
  started or have marked lines (the rule `pauseSpot` uses, `:153-157`), write off after dropping, and end
  `changeGroup` with `need(!changesTransfer(g, g))` so no change can ever save a group that contradicts its own
  marks. While there: a co-host's write-off must not mark their own debt to the leaver paid. Done when p8 is a
  passing test in `tests/` and check 5 prints 0.
- **0.6 Getting back in.** "Email me a reset link" answers "Use at least 8 characters for your password." on a form
  with no password field, because `newPw` is true in forgot mode (`app/components/email-auth.tsx:51,71`), so the
  reset mail that landed on Nov 8 cannot be asked for (walkthrough; read). Closing "Save your recovery code" with ✕
  or Escape discards the code for good, and the code is cut off in its field. People arriving by invite or "Start a
  group" land on "Welcome back" and are told "Email or password isn’t right." A reset or a password change leaves
  the old recovery code working. Fix the four and give `email-auth.tsx` its first component tests. Done when a test
  sends `forgot` from an empty form.
- **0.7 One address cannot lock everyone out.** `rateLimit` (`app/api/auth/route.ts:142-161`) counts refused
  attempts in all three buckets: 520 failed logins from one address locked every address out of login, signup and
  `forgot` within 38 seconds (reproduced, `server/r5-lockout.mjs`); 20 wrong passwords, or 20 forged reset tokens
  naming an account id that fellow members can see (`:208`), lock one person out. Count toward `global` only what
  the other two buckets allowed, count failures only, and never key a bucket on an unauthenticated id. Done when
  r5's victim signs in.
- **0.8 Tests never touch a real database.** `start:test` runs `npm start` on `.wrangler/state`
  (`package.json:17-18`): the developer's database and, on the box, production's, where `README.md:193-198` offers
  the suite as the deployment check. The local database holds 496 `@example.test` accounts and 32 listed test
  groups from past runs. Migrate into a fresh temporary `--persist-to`, and refuse to start when `RESEND_API_KEY`
  is set. Done when `.wrangler/state` is unchanged after `npm run test:integration`.
- **0.9 Backups that exist.** Move the database out of the checkout (`README.md:233` calls `.wrangler/` disposable
  while `:175` puts the database there), add a nightly `.backup` timer with a copy off the box, and a restore drill
  that boots a Worker on last night's copy and compares row counts. The file's name derives from the placeholder
  database id (`vite.config.ts:8`): changing that id opens an empty database, so say so beside it. Done when the
  drill passes weekly.
- **0.10 A health check that knows, and a server that comes back.** Health stays green with migrations missing
  (`app/api/health/route.ts:9` lists none of `messages`, `chat_seen`, `notices`; reproduced as `200 ok` while
  signed-in loads answered 500): compare the applied tag with the build's journal and check the three triggers of
  `drizzle/0003`. After `kill -9` of `workerd` wrangler stays up and requests hang, so `Restart=always` never fires:
  a timer probes health and restarts. Build into `releases/<sha>` behind a symlink, because touching `dist/` makes
  the running server reload itself and the README's build, migrate, restart order then runs new code on the old
  schema. Done when a killed `workerd` recovers within a minute.
- **0.11 Let CI run for the first time.** After the push, read the first run. Add `concurrency` with
  cancel-in-progress, `permissions: contents: read`, a Playwright cache, `drizzle-kit generate` followed by
  `git diff --exit-code drizzle/` (two seconds; no drift today) and a bundle budget (`chow-client` is 482 KB raw,
  127 KB gzip). Done when a red test blocks a merge on GitHub.

## Phase 1 — Off the dev server (M)

Most of Phase 0 is a patch over one fact: production is a development tool. It is single-threaded (one slow write
blocks every request), six processes and 554 MB at rest, grows with use, exposes debugging endpoints by default, gains
new ones with upgrades, and makes wrangler, miniflare, undici and ws the production attack surface.

**Recommended: Cloudflare Workers (the paid plan, about $5 a month) with hosted D1, deployed by CI, on its own
subdomain.** The code already is a Worker. Cron triggers fire, backups become D1 Time Travel, and checks 1 and 4 and
items 0.4, 0.9 and 0.10 stop being things to maintain. Paid, because scrypt at this strength took about 300 ms of
CPU here against the free plan's 10 ms (inferred from the published limits; measure on the day).

1. A real database id and name in place of the placeholder (`vite.config.ts:8`), and the assets binding (0.2).
2. Create the database; `npm run db:migrate -- --remote`.
3. Rehearse the move: last night's backup into a scratch D1, row counts compared per table and one group's document
   byte for byte. Generated columns and the three triggers are the part to watch.
4. Secrets with `wrangler secret put`; `APP_ORIGIN` as a variable.
5. `scheduled()` has never run anywhere: `build/sites-worker.ts:44` has no catch and the local trigger answers 500.
   Test it with `wrangler dev --test-scheduled` first.
6. A route. `chow.<domain>` if the DNS zone is on Cloudflare; otherwise nginx keeps the door and proxies to the
   Worker, and `app/lib/origin.ts` must take the public host from a header only nginx can set. Its own origin also
   ends the shared cookie: chow's session is `Path=/` on a host that serves other apps, so a script hole in any of
   them reads chow (inferred).
7. A deploy job after the checks that ends by reading `/api/health`; redirect the old `/chow/` (calendar links
   included); keep the box read-only for a week.

Done when a merge to `main` is live within minutes with nobody on the box, and the checks under "Today" have nothing
left to find.

If it has to stay on the box: keep Phase 0, pin wrangler, repeat "Today" after every wrangler upgrade, and budget an
L for a Node server later (a D1 shim behind about 90 call sites and 13 `cloudflare:workers` imports).

## Phase 2 — Mail people can trust (M to L)

- **2.1 Finish email confirmation (M).** Superseded on 2026-11-29: confirmation is no longer asked for at all (see
  Progress). As planned then, for the record. What exists: the tokens, `chow_accounts.verified` with migration 0006, the
  sender holding group mail back from unconfirmed addresses, the words of the mail. Missing: the routes, the gates,
  the screen, the tests and the `scripts/mail-sink.mjs` its comments mention.
  - Confirm on a button, by POST with the token. Never on GET or on page load: scanners follow links.
  - Build the link from `APP_ORIGIN` only. Changing the email clears `verified` and mails the new address. A reset
    link never confirms (its token is not bound to the address).
  - Gates, on the server. Recommended: what reaches strangers or costs money waits for confirmation (listing a group
    on the map, asking to join a listed group, planning a recipe, email about groups), and what happens among people
    who shared a link does not (starting an unlisted group, inviting, booking, chat). The work as left gates hosting
    itself, which puts an inbox between a new host and their first group; real groups are three or four households
    who already know each other.
  - "No provider means confirmed" is decided when checked, not written at signup. Rate-limit confirmation mail and
    "Send again" per account and overall.
  - The sign-up sheet stops saying "No emails to confirm". A To do row "Confirm your email" with Send again.
  - `RESEND_URL` is honoured only for a loopback address: it sends the real API key wherever it points.
  - `notify-text.ts` imports `./auth-crypto` without `.ts`, which the unit tests cannot load; keep the words free of
    crypto by moving `VERIFY_DAYS` to a constants file. Migrate the local database before starting (`chow-auth.ts`
    now selects `a.verified`; every signed-in request answers 500 until then).
  - Done when a new account can run a private group at once, cannot list it until it confirms, and the integration
    suite reads the confirmation mail from the sink.
- **2.2 A sender that cannot starve or double (M).** It takes the 300 oldest unsent rows and waiting chat keeps its
  place, so about 60 messages in a quarter of an hour hold back everything behind them, a one-hour reset link
  included; a failing provider does the same; two overlapping runs sent 80 emails for 40 notices; a member who had
  read both messages still got "2 new messages" (`app/lib/notify.ts:69-106`; reproduced, `server/r11-starve.mjs`,
  `server/sender/`, `server/r1-chat.mjs`). Account mail first; claim rows with a run id before sending and mark each
  as it goes; digest only what is newer than `chat_seen`; delete sent rows after 30 days (nothing ever deletes:
  2,015 messages wrote 10,075 rows); write no chat rows for accounts that turned email off. Done when the three
  scripts show the reset sent, 40 for 40, and no digest for the reader.
- **2.3 Tell people what matters, and only that (S to M).** The first change of a week queued 12 "you’re booked in"
  emails for nights three weeks out that the usual week had placed (`app/lib/notices.ts:46` ignores `auto`). Nobody
  is told when a host removes a dinner with bookings, when a booking is cancelled, when the menu, allergens or time
  change after people booked, or when a payment is marked sent (reproduced, `server/p9-misc.mjs`, which needs
  `CHOW_LIB` pointed at a clean tree). Add those four kinds and skip auto plates. Done when p9 prints 0 for the
  first and names recipients for the rest.
- **2.4 Stopping mail takes a press, not a visit (S).** The "manage email" link turns everything off on a bare GET
  or HEAD and never expires (`app/api/notices/route.ts:37-46`; reproduced), so a mail scanner or a forwarded email
  silences an account. GET shows a button, POST acts, and mail carries `List-Unsubscribe` with one-click POST.
- **2.5 Strangers cannot use chow to send mail (S).** One signed-in stranger cycled request and withdraw 25 times in
  1.9 s and queued 50 emails to a listed group's hosts whose subject began with the stranger's household name, an
  advert (reproduced); 25 `forgot` calls queued 19 reset mails to one address; chat accepted 320 messages in 9.5 s.
  A request made again within a day tells nobody, a declined one waits a week, the subject never carries a
  stranger's words, one live reset mail per account, and chat gets a per-account limit.

## Phase 3 — The week runs itself (L)

The largest gap between chow and how these groups work. Everything chow says is a reaction to someone's tap;
nothing happens because it is five o'clock. The cook's only tool is a nudge that mails people once a day, and the
person nudged sees nothing in the app. The software cohousing communities use for shared meals (Gather, Mosaic) is
built on the opposite: the cook owns a sign-up cutoff timed to shopping, and reminders go only to people who have
not answered.

- **3.1 An "answer by" time (S to M).** A dinner can be booked or skipped until midnight on the day
  (`app/lib/domain.ts:1143` checks the date only), so a cook never has a final number. A group default ("noon on the
  day", "8 pm the evening before", "two hours before", "never") which the cook can change for one dinner. After it,
  new plates go through the cook, and a skip is still accepted but says it is late. The card says "Answer by noon".
  Done when the cook's count cannot grow after the time without the cook.
- **3.2 Reminders by the clock (M).** A pure `reminders(group, now)` beside `notices()`, run by the same five-minute
  sender, each with a fixed id (`kind:dinner:account`) and `INSERT OR IGNORE` so nothing is ever sent twice:
  - to people who have not answered, once, the day before answers close;
  - to the cook when answers close: plates at the table and to go, who, and every food note;
  - to the cook two days out with no menu;
  - to everyone booked, on the morning: what, when, where;
  - to cooks, once, when a dinner night three days out has nobody cooking;
  - to whoever owes, when a week closes with something to pay.

  The calendar feed's events get an alarm an hour before. Done when a week with no taps still tells every person
  what they need, once.
- **3.3 The app shows what was asked of you (M).** An "Ask for dinner" adds nothing to the cooks' To do, a pending
  swap shows only at the bottom of "Your night", a nudge reaches nobody in the app, and a removed household is
  dropped on "Find your table" without a word, as is anyone whose session ran out (walkthrough, `75-…`, `68-…`,
  `189-…`). To do rows for asks, offers and nudges; a one-line reason on removal, expiry and deletion; and an
  activity list read from the `notices` table, whose `read` column and account index nothing uses yet.
- **3.4 Links that land, and a Back button (M).** Nothing is in the URL or the history
  (`app/chow-client.tsx:65-74`; no `pushState` anywhere), so Back leaves the app with a sheet open and its draft
  gone, and a link from an email opens whichever tab was last used. `?invite` and `?g` are never cleared, so each
  reload re-selects that group. A history entry per sheet, tab and group in the hash, handled parameters replaced
  away. Done when Back closes a sheet and `/chow/?g=<id>#chat` opens Chat.
- **3.5 A service worker: push, and tonight without signal (M to L).** Web Push on the same notices (VAPID keys as
  secrets, a `push_subscriptions` table), asked for from a button once someone is in a group, never on first visit;
  on iOS it needs the home-screen install the manifest already allows. The same worker caches the shell and the
  last load, read-only, so tonight's address opens without signal; no queued writes.

## Phase 4 — The first week (M)

From the walkthrough; screenshots are in `ux/shots/`.

- **4.1 Tonight first (M).** To do sits above Tonight and repeats it; with three rows the Eat together, Pick up,
  Skip buttons are under the dock, and on a small phone two rows hide the whole card (`126-…`, `173-w320-week`).
  Tonight on top, To do folded to a line, and no row for something already on screen.
- **4.2 A paid spot that starts now (S to M).** A household approved mid-week reads "Neither of you is in this week
  yet" and "You’re not in yet" (`123-…`). Offer "start this week" in one tap at approval.
- **4.3 A member's first cooking night (S to M).** The only place offered is the host's home, named "My kitchen",
  under "No cook location saved yet"; picking it books the host's address, and every card says "My kitchen"
  (`80-meal-form-recipe-used-2`). Name places for their household ("Ada’s kitchen") and lead a first-time cook to
  "Add a cook location".
- **4.4 Invitees (S).** After signing up they are back at the top of a two-screen sheet with "Ask to join" a
  thousand pixels down (`59-…`). A sticky bar.
- **4.5 Starting a group (M).** 3.7 screens and 13 decisions; errors appear one at a time beside Create, far below
  the field they are about; cooking style has no default; the landing page says "it takes two minutes" (`37-…`).
  Three steps with defaults, focus on the first error.
- **4.6 Being asked (S).** "Accept and cook for £20" sits at the bottom of a 1,700 px sheet under the recipe,
  disabled until a place is chosen (`91-…`). The ask first, the usual place preselected.
- **4.7 Telling people apart (S).** The household name is prefilled "Your household" and every household defaults to
  the same mascot and colour, so Money shows two identical faces (`94-…`). An empty required name, rotated defaults.
- **4.8 Something to try (M).** A practice group needs a full sign-up and then shows an empty week with a silent
  host, so booking, Money and offers cannot be tried; on the map the only label is a practice group while a real one
  is an unlabelled dot among twelve (`162-…`, `26-…`). Seed scripted households and a week of dinners, viewable
  signed out, and label real groups first. A practice space whose saved copy fails to parse must not be overwritten
  (`app/lib/demo-groups.ts`).
- **4.9 One place for the rules, and People for people (M).** The same paragraph of rules recurs on four screens;
  People is 3,600 to 4,000 px tall with the invite link at 2,300 and Group settings at 3,500 (`113-…`). One rules
  page, linked; the invite link and settings at the top for hosts.

## Phase 5 — Cooking, eating, paying (M to L)

- **5.1 Tonight mode (M).** A full-screen card for the cook: plates and food notes at the top, the recipe's steps in
  large type, the screen kept awake. The planner already produces structured steps; nothing shows them at the stove.
- **5.2 The week's shopping list (S).** The ingredients of the dinners one cook is making, merged, copied as text,
  on the Menu sheet.
- **5.3 Children and guests (M to L).** A household is one or two adults, fixed once it is in a group, and a
  booking has no extra plate. The long-running co-ops in the reading were mostly families, with half portions for
  children. `children: 0–4` on the household, booked with the adults and counted in seats and portions, never in cover or
  price at first; guests at the cook's invitation per dinner. This is the item that widens who chow is for.
- **5.4 Allergens that match (M).** The dinner form has allergen chips and diners have a free-text note; nothing
  compares them. Give diners the same chips and say so at the two moments it matters: to the cook when the menu is
  saved, to the diner when booking.
- **5.5 A way to reach each other (S).** People shows names and food notes and no number to call when someone does
  not turn up. An optional "how to reach us" on the household, for the group's members only.
- **5.6 Chat that keeps up (S).** Links are plain text, a message is one line, and other people's messages arrive
  after about 15 s. Linkify, allow line breaks, and poll `/api/messages` every few seconds while Chat is open.
- **5.7 Four weeks at a glance (S to M).** Planning ahead is one week arrow at a time. A rota of who cooks which
  night for the four weeks usual weeks already reach.
- **5.8 Money that closes (S to M).** The pay note as a link on every line you owe, Coming up included (it is
  missing there, `94-…`), then "I paid". One net figure per person rather than a total each way. Shares that sum to
  the price: each cook's share is rounded alone (`app/lib/calculations.ts:418`), so £25 over three nights makes
  2,499 and 500 random weeks gave 95 over and 51 under; largest remainder, for weeks from the change on only,
  since past weeks carry marks.

## Phase 6 — Fast at two years old (L; 6.1 and 6.2 are cheap, do them early)

- **6.1 Two caches (S).** `monday()` is 52% of a booking and a date formatter built per dinner 18%
  (`app/lib/calculations.ts:7`, `app/lib/domain.ts:233`). A 14-line prototype (`server/fast-calculations.patch`)
  passed every unit test with identical output: 142 → 21 ms at a year, 456 → 30 ms at two. On the client the same history is
  recomputed on every render: 350 to 460 ms a render on Week or Money at two years, and 1.4 to 5 s on the owner's
  People tab, which runs the whole `group.close` preview each time (`app/components/people-view.tsx:167`). Index
  dinners by week once per group, memoise `openLines`, `todos` and `moneyDue`, preview closing only on the tap.
  Done when a booking costs under 25 ms at 52 weeks and every tab renders in a frame at 104.
- **6.2 The cap must not trap people (M).** At 750,000 bytes (`app/api/chow/route.ts:41`) a group cannot be
  unlisted, closed, left or managed; each attempt answers 422 after one to five seconds (reproduced). Exempt the
  changes that shrink or settle, warn hosts at 600 KB, drop answered join requests after a month and cap waiting
  ones (138 throwaway requests filled someone else's listed group in 90 s, and declining freed nothing), and refuse
  dates more than a year out (a dinner on 9999-12-27 is accepted).
- **6.3 A poll that costs nothing (M).** A 304 costs the server as much as a 200, because the ETag is hashed from
  the finished body (`app/api/chow/route.ts:69-76`), and every load by anyone, signed in or not, parses the whole
  document of every listed group (`:24-32`): 150 anonymous loads of one full listed group took the server from 92 to
  410 MB, and a thousand in a minute stalled it without a crash to restart on (reproduced). ETag from versions, read
  marks and the date before any document is read; a small `listing` column written with each change; listings
  capped and fetched by map bounds; a `closed` column.
- **6.4 One request per tap (M).** Every action is a POST and then a full reload of everything (692 KB for a
  year-old group). Return the changed group from the POST; show the tapped answer and your own chat line at once.
- **6.5 Freeze finished weeks (L).** A `group_weeks` row for each week that is over and fully received, written in
  the same gated batch; the ledger reads frozen lines; weeks with owed nights pending stay live. Done when the
  156-week synthetic group (`server/grow.mjs`) stays under 200 KB.
- **6.6 Retire the old money mechanics (L).** About 300 lines of rules and 990 lines of tests exist only for them.
  Run `server/census.sql` on production first (locally all zero but one coming `swapRequested`); migrate; delete.
- **6.7 Typed actions (M to L).** One `ActionInput` map from the zod schemas for the route, the client and the
  practice space. With it: friendly messages (a 1,001-character message answers `": String must contain at most
  1000 character(s)"`), and a client-made id on `chat.send` and `venue.add` so a retry cannot double them.

## Phase 7 — Privacy and abuse (M)

- **7.1 Keys with a secret (S).** Reset, calendar and manage keys are a plain SHA-256 over the stored password hash
  (`app/lib/auth-crypto.ts:48-62`, `app/lib/chow-auth.ts:21-24`), so any read of `chow_accounts`, a backup included,
  mints a working reset link for every account (reproduced: a token built from the row alone, expiring in ten
  years, was accepted). HMAC with a secret from the environment; a "New calendar link" button.
- **7.2 Deletion that deletes (M).** A refused deletion has already left three of four groups, because groups are
  left one write at a time (`app/api/auth/route.ts:116-117`; reproduced). A completed one leaves the join request
  (names, "severe peanut allergy", the message) on hosts' screens, the street address of a cook location with
  members and its patch on the public listing, copies of chat in `notices`, and membership of closed groups. Try
  every group before writing any; scrub those on leaving, removal and deletion. Clear `chow.*` from the device on
  sign-out and deletion (`chow.place` holds exact coordinates).
- **7.3 Budgets (S).** Writes per account on `POST /api/chow`; a daily site budget for recipe planning (12 an hour
  per free account today, `app/api/recipe/route.ts:15-26`); a lease per address for the area search, which has one
  global lease that a single client can hold.
- **7.4 Headers (S).** The Worker sends no Content-Security-Policy, `frame-ancestors`, `Referrer-Policy` or HSTS.
- **7.5 Small holes (S each).** Calendar text passes bare CR, NUL and U+2028 (`app/lib/calendar.ts:58`: a cook's
  note put 18 bare CRs into another member's feed); the chat digest keeps newlines in `name: text`, so one member
  can forge another's line (`app/lib/notify-text.ts:61-65`); any member's `venue.add` changes the public listing.
- **7.6 Say what chow is (S to M).** A privacy page (what is kept, who sees it, export and deletion: all already
  true), house rules for a group, and a Report link on listings and members that reaches the operator. UK guidance
  treats food provided "on a regular and organised basis" as a food business that registers, free, whether or not
  money changes hands; a publicly listed group with paying non-cooks sits nearer that line than a private swap.
  Link the GOV.UK page from the group form. Not legal advice; a US marketplace for home-cooked meals (Josephine)
  closed in 2018 over food law.

## Phase 8 — Reach: other eyes, other countries, weak signal (M)

- **8.1 Accessibility (M).** The focus ring is 1.6:1 on the app's background (`app/globals.css:158`); 21 card titles
  are spans, so a tab has no headings to move by; 15 inline confirmations replace the pressed button and drop focus
  to the page (one `Confirm` in `ui.tsx`); on screens, unlike sheets, targets fall under 44 px (the to-do ✕ 32,
  week arrows 36); toasts last 4.2 s whatever their length and cover sheet buttons; all 82 font sizes are px, so
  the browser's text size does nothing.
- **8.2 Groups outside the UK (S to M).** `en-GB` is hard-coded (`app/lib/words.ts:44`,
  `app/components/kit.tsx:41,121`) and `relWeek` compares with London's week (`kit.tsx:90-96`): a Los Angeles
  group's current week reads "last week" from Sunday afternoon. One locale per group; default currency from the
  device's zone. Done when a New York group shows "$25", "Nov 5" and "this week" on Sunday night.
- **8.3 Weak signal (S).** No request has a timeout (`app/lib/client.ts:5,12`), so a stalled save hangs. Fifteen
  seconds, a refresh on `online`, and "You’re offline" said plainly.
- **8.4 Cold load (S to M).** Brotli for hashed assets (−44 KB), sheets loaded on demand (−43 KB), fonts no longer
  inlined in the CSS (−9 KB).
- **8.5 Small bugs (S each).** After "Earlier messages" each new message drops one from the middle
  (`app/components/social-views.tsx:40-47`); group settings are diffed against the live group, so a second host's
  newer change is silently reverted (`app/components/group-form.tsx:176-177`); the chosen light or dark mode flashes
  on load; switching tabs loses scroll; the week's menu lists yesterday as "Open night"; `/chow/g/<bad id>` is a
  bare 404; `group.close` refuses after the owner does what its message asked (`app/lib/domain.ts:1056,1148`).
- **8.6 Larger screens (L, optional).** The frame is 27% of a laptop screen. Only if hosts ask.

## Phase 9 — Housekeeping (M)

- **9.1 Starter leftovers.** About 2,000 lines, two dependencies and the second half of the README belong to the
  hosting template: `scripts/connector-preview/**`, `lib/connector*`, `build/connector-preview-*`, `.openai/`,
  `json-rpc-2.0`, `raw-body`, the package name. Some go at once, the rest after `vite.config.ts` and
  `build/sites-worker.ts` stop importing them.
- **9.2 A README that is true.** Ten of the claims checked are wrong or stale, among them where secrets go, "the
  cron trigger sends mail", "migrations only add" (`drizzle/0004` empties every group's chat, so a rolled-back
  Worker shows none) and `.wrangler/` being disposable. On a clean clone `npm run dev` answers 500 until a build
  and a migrate. Split operations into its own page; add a short AGENTS note for chow.
- **9.3 Dependencies.** vinext off the beta, wrangler current, an update bot, `audit=false` out of `.npmrc`.
- **9.4 Tests where the logic is.** No test at all: `group.invite`. Rules-only, never over HTTP: `group.transfer`,
  `member.remove`, `member.joining`, `member.spot`, `venue.remove`, `day.withdraw`, `plan.skipDay`, `todo.*`.
  Untested: a valid reset token, the manage link, a 304, the calendar feed in a real parser, `scheduled()`, and the
  components with the most branches (`week-view`, `usual-week`, `people-view`). 27 unit tests and five integration
  files assume 2030 is in the future. Add a randomised test that a week's shares sum to its price, and one that
  migrates an empty database and asserts the triggers and generated columns: the next generated migration on
  `groups` emits a table rebuild that fails on a generated column and, fixed by hand, silently drops the triggers
  that keep `group_people` in step.
- **9.5 Stricter checks.** `noUncheckedIndexedAccess` (32 errors today) and a type-aware lint rule for floating
  promises.
- **9.6 Dead code.** 18 exports nothing imports, about 95 unreachable lines of `DemoRequest`, 12 unused and 6
  undefined CSS classes, the dark palette written twice.

## Not in this plan

- Actual-cost accounting (the cook enters the shop, diners split it). Co-ops like it, but it is a third money model;
  not before 6.6 removes two old ones.
- Server push for data (SSE, WebSockets). Polling is fine once 6.3 lands.
- A second language: about 2,400 strings with English grammar in code. 8.2 comes first.
- Container tracking, photos, in-app payments, native apps, a redesign.

## Carried over from the first plan

Verification mail at signup is 2.1; web push 3.5; the settled-week freeze 6.5; retiring the old money mechanics 6.6;
typed actions 6.7; the server-side bounding box 6.3; Tonight mode 5.1; the shopping list 5.2; pay links 5.8.
