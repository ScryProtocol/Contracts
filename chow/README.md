# chow

Chow Site v49 (`df91572fc5c10893ac249686457415a9203b75ff`), using Chow v8's
dinner-group interface, connected to accounts and shared group data.
The frontend is implemented by Claude Opus 5.5 at max effort; the backend and
integration are implemented by Codex.

This checkout serves the v49 welcome screen and app under `/chow`. Existing
`/chow/landing` links remain an alias of the same entry screen. The local
base path, proxy-aware origin checks, email auth, D1 binding, schema and
migrations are retained. Mascot assets, invitations and auth return URLs use
the same base path. No Site registration or publication is needed for local work.

- Chow owns its email/password accounts in the existing D1 database. There is
  no Firebase dependency or signup email-verification step.
- Signup gives a one-time recovery code. Resetting a password needs that code,
  rotates it, and revokes existing sessions. No recovery email is sent.
- Existing ChatGPT-based Chow users can choose “Move an existing ChatGPT
  account” to retain the same household, groups, and balances.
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
  to share (`/chow/g/<id>`), and it and invite links unfurl in chats.
- Each group keeps its own time zone (the device's, for a new one): tonight is
  tonight where the group is, and the calendar feed's times follow it.
- Money says what to pay whom now: weeks that are over, by person, with their
  "how to pay me" note; weeks still running wait under Coming up, and the Money
  dot only shows for something to do.
- Chat is its own table: a message never makes a booking retry, the tab pages
  back through earlier messages and stays where you're reading, and where you've
  read up to follows your account to every device.
- Email, when set up (below): requests and their answers, bookings, nights given
  up, offers and asks, nudges from a cook, and new messages gathered up, each as
  you ask from your household sheet, with a link to change that under every one.
  Forgot your password? A reset link by email, beside the recovery code; and the
  household sheet changes your password or email with your password.

## Email

Notices are saved as things happen and sent every five minutes by the Worker's
cron trigger, or by a timer on a self-hosted deployment. To send real email, set
two secrets on the Worker (`wrangler secret put`, or the hosting platform's
secrets): `RESEND_API_KEY` (a Resend key) and `NOTIFY_FROM` (the From address,
on a domain verified with Resend, e.g. `chow <chow@example.com>`), and the
variable `APP_ORIGIN` (where the app is reached, e.g. `https://pogchamp.tv`) so
the links in email point home. With no provider set, every notice is logged as
one line and marked sent, so nothing piles up.

Self-hosted without cron triggers, set `NOTIFY_SECRET` and run the sender from
a timer (systemd, cron) every few minutes:

```sh
curl -fsS -X POST -H "Authorization: Bearer $NOTIFY_SECRET" https://pogchamp.tv/chow/api/notices
```

It answers with what became of the waiting notices (sent, logged, skipped,
waiting, failed, dropped).
- Each account has a calendar feed to subscribe to once (`/api/calendar`, from
  the People tab): every dinner it cooks or is booked into, kept up as plans change.

Run `npm run dev` for a loopback preview. The starter notes below explain
local sign-in, migration setup, and the Sites runtime. The project uses the
`DB` D1 binding and the migration in `drizzle/`; apply a pending migration only
once to a new local database.

Checks (`npm run check` runs all three; `.github/workflows/chow.yml` runs them and the build on every push and pull
request touching `chow/`). The unit tests import `.ts` files directly, which needs Node 22.18 or later, or 24:

```sh
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm test            # node --test tests/*.test.mjs
```

The HTTP integration tests run against the built Worker on the test port
(5174; `CHOW_PORT` changes it for both sides) with the migrations applied, and
exercise email account recovery, sessions, authorization, concurrent approvals
and reservations, cooking turns, owed nights, usual weeks, settings and the
recipe library with disposable test accounts. They are restricted to the
loopback preview; nothing they make is ever seeded into production.

```sh
npm run build
npm run db:migrate          # the local database under .wrangler/state
npm run start:test &        # the built Worker on 127.0.0.1:5174
npm run test:integration    # waits for /api/health, then runs tests/*integration.mjs in turn
```

`GET /api/health` answers 200 with the build id, whether the database answers,
the tables the app needs that are missing, and the latest migration applied, or
503 when something is wrong; `npm run db:migrate` applies the migrations in
`drizzle/` that a database hasn't had yet (recorded in `schema_migrations`;
`-- --remote` for a Cloudflare D1 database, `-- --baseline` once for a database
that was migrated by hand before the table existed, `-- --dry-run` to look).
A request that fails unexpectedly answers with a short reference
(`… (ref 3f9a1c2b).`) that matches one JSON line in the Worker's log with the
route, action, error and stack.

The Site's audience is separate from group membership. An owner-private Site
must have its visitor-access policy changed before other people can open group
invitations. Group invitations never bypass that hosting policy.

## Deploying behind nginx

Production is the built Worker (`npm run build`, then `npm start`) on loopback,
with nginx in front at `https://pogchamp.tv/chow`. nginx is the only thing that
may speak for the visitor, so it must pass the public scheme and the visitor's
address, which the Worker reads for its same-origin check and its per-address
sign-in limit (`app/lib/origin.ts`), and drop the headers a visitor could write
to pass as the hosting platform or as another address:

```nginx
location /chow/ {
    proxy_pass http://127.0.0.1:8787;   # the port `npm start` prints
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header CF-Connecting-IP "";
    proxy_set_header oai-authenticated-user-id "";
    proxy_set_header oai-authenticated-user-email "";
    proxy_set_header oai-authenticated-user-full-name "";
    proxy_set_header oai-authenticated-user-full-name-encoding "";
}
```

The Worker protects itself as well. Unless the deployment sets
`TRUST_PLATFORM_HEADERS=1`, which is only right where a hosting platform such
as ChatGPT Sites sets those headers itself, it drops every
`oai-authenticated-user-*` header at its door (`build/sites-worker.ts`,
`app/lib/platform-headers.ts`), so "Move an existing ChatGPT account" is
unavailable self-hosted. The visitor's address is the last hop of
`X-Forwarded-For`, the one nginx appends, so a visitor's own `X-Forwarded-For`
or `CF-Connecting-IP` can't pick their rate-limit bucket. Local variables and
secrets for `npm start` go in `.dev.vars`, which Git ignores. Check a deployment
with the headers a visitor might send:

```sh
curl -H 'oai-authenticated-user-id: probe' -H 'oai-authenticated-user-email: probe@example.com' \
  'https://pogchamp.tv/chow/api/auth?legacy=1'   # must answer {"legacyName":null}
```

`NOMINATIM_CONTACT` (a Worker variable, in `.dev.vars` locally) names who runs this deployment in the User-Agent of area
searches, as Nominatim's usage policy asks; without it the User-Agent carries only the app's address.

### Running it: build, database, secrets, rollback, backups

Everything a second person needs to run or move this deployment.

- **Build.** `npm ci && npm run build` writes the Worker to `dist/server/index.js`, its config to
  `dist/server/wrangler.json` (the D1 binding `DB` and the cron trigger come from `vite.config.ts`), and the client to
  `dist/client/`. CI (`.github/workflows/chow.yml`) runs the types, lint, unit tests, build, migrations and the HTTP
  integration suite on every change under `chow/`; deploy only what it has passed.
- **Run.** `npm start` runs the built Worker through Wrangler on `127.0.0.1` (`npm start -- --port 8787` to pick the port
  nginx proxies to). As a service, a systemd unit with `WorkingDirectory` at this folder, `ExecStart=/usr/bin/npm start --
  --port 8787`, `Restart=always` and the user the files belong to is enough; `journalctl -u chow` then holds the Worker's
  log, where every failure is one JSON line with a `ref` the person saw (`app/lib/report.ts`).
- **Where the data lives.** Self-hosted, the database is Miniflare's local D1: one SQLite file under
  `.wrangler/state/v3/d1/miniflare-D1DatabaseObject/`, shared by `npm start`, `npm run dev` and `npm run db:migrate`.
  Back it up by copying that directory while the Worker is stopped, or with `sqlite3 <file> ".backup chow-$(date +%F).sqlite"`
  while it runs; keep a few days of copies off the box. On Cloudflare's hosted D1 instead, backups are D1 Time Travel
  (`wrangler d1 time-travel restore`) and nothing to copy.
- **Migrations.** `npm run db:migrate` applies, in order, every file in `drizzle/` the database hasn't had and records it in
  `schema_migrations`; `GET /api/health` reports the latest tag, so production and a checkout can be compared.
  Run it after `npm run build` and before restarting the Worker; `--dry-run` lists what would run, `--remote` targets
  the hosted D1 the built Worker is bound to. Migrations only add; none drops data, so an older Worker still runs on a
  newer schema while you roll back.
- **Secrets and variables.** Self-hosted, `npm start` reads `.dev.vars` in this folder (`KEY=VALUE` lines; Git ignores
  it): `ANTHROPIC_API_KEY` (recipe planning), `RESEND_API_KEY` and `NOTIFY_FROM` (email), `NOTIFY_SECRET` (the sender's
  door for a timer), `APP_ORIGIN` (links in email), `NOMINATIM_CONTACT`, and `TRUST_PLATFORM_HEADERS` only where a
  hosting platform sets the identity headers itself. On Cloudflare, `wrangler secret put <NAME>` for each.
- **Roll back.** Keep the previous checkout's build: `git checkout <last good commit>`, `npm ci && npm run build`, restart
  the service. The database needs nothing: migrations are additive and every Worker tolerates columns and tables it
  doesn't know. If a release went out with a bad migration, restore the backup from before it and roll the code back
  together.
- **Check it.** `curl -fsS https://pogchamp.tv/chow/api/health` answers with the build id and the latest migration; the
  header probe above must answer `{"legacyName":null}`; `npm run check` runs the types, lint, the rules' tests and the
  component tests (React Testing Library in jsdom, `tests/components`); against a local `npm run start:test`,
  `npm run test:integration` exercises every HTTP flow and `npm run test:e2e` walks the one flow everything hangs off in a
  real browser (sign up, a group, tonight claimed, a second account joins by invite and books, Money all square; set
  `CHOW_CHROME` to a Chromium of your own where Playwright's can't be downloaded).

The app installs to a home screen: `app/manifest.ts` is the web manifest, served at `/chow/manifest.webmanifest`, and the
icons in `public/icons/` come from `node scripts/make-icons.mjs` (needs `rsvg-convert`), which renders Simmer's face from
`public/favicon.svg`. Zen Maru Gothic is served from `app/fonts/` (SIL Open Font License, `app/fonts/OFL.txt`) rather than
fetched from Google Fonts.

See `IMPLEMENTATION.txt` for storage, privacy, and contribution details.
The platform authentication reference below is used only by the legacy-account
migration option. Normal Chow sign-in uses `/api/auth` and a secure HttpOnly cookie.

## Runtime reference: Vinext starter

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

The Worker uses `vinext/server/fetch-handler`, including Vinext's config-aware image handling. After building, `npm start` runs that Worker locally through Wrangler on `127.0.0.1`, sharing `.wrangler/state` with dev preview and local D1 migrations; it does not deploy the site or simulate sign-in. Use the URL printed by the server. Pass `npm start -- --port <port>` to select a different built-preview port.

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

For a D1-backed local preview, generate SQL with `npm run db:generate`. Build once through the Sites skill's build entrypoint (or `npm run build` for standalone use) to generate `dist/server/wrangler.json`, rebuilding if bindings change. From the project root, apply each pending migration in order:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_example.sql
```

Replace the filename with the pending migration and `DB` with your D1 binding name if different. Use `.wrangler/state`, not `.wrangler/state/v3`; Wrangler adds the versioned directories. Do not replay migrations already applied locally. This updates only the preview database; publishing applies production migrations separately.

`npm run db:migrate` does the same for every pending migration in journal order and records each one, so it is safe to run again; see the checks section above.

## Diagnostic Commands

- `npm run install:ci`: perform the one locked dependency install
- `npm run dev`: start the Vite/Vinext development server
- `npm run build`: build the deployable Sites artifact
- `npm run start`: preview the built Worker locally with D1/R2 support
- `npm run db:generate`: generate Drizzle migrations after schema changes

When using the Sites plugin, follow its skill instructions for installation, builds, and publishing. These npm commands remain available for standalone use.

The portable build runs Vinext directly without a host `timeout` command. The managed-linux build uses `scripts/build-verified.sh` and its existing `SITES_BUILD_TIMEOUT` setting.

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
