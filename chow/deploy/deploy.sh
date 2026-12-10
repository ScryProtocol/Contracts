#!/usr/bin/env bash
# Puts this checkout's build on a server and makes it the one running, or leaves everything as it was.
#
#   deploy/deploy.sh root@server chow.example            # checks, build, upload, switch, verify
#   CHOW_SKIP_CHECKS=1 deploy/deploy.sh root@server chow.example
#
# What it does, in order:
#   1. here: types, lint and the rules' tests (npm run check), then the build;
#   2. here: a release directory with the built Worker, the scripts that run it and the migrations, nothing else;
#   3. there, once: a `chow` user, /opt/chow, /var/lib/chow (the database), /var/backups/chow, /etc/chow/chow.env;
#   4. there: the runtime (Miniflare, deploy/runtime) for this lockfile if it isn't there yet, then the release;
#   5. there: a checked copy of the database as it stands (scripts/backup.mjs), then the switch: /opt/chow/current
#      points at the new release and the service restarts, applying any new migration as it starts;
#   6. there: /api/health must answer ok with the new build's id within a minute. If it doesn't, /opt/chow/current
#      goes back to the release before and the service restarts on it: migrations only add, so the older build runs
#      on the newer schema;
#   7. there: the nginx site (deploy/nginx-chow.conf) if it changed, tested before it is loaded, put back if not;
#   8. from here: the public address answers, serves a file from public/, and refuses the runtime's own paths.
#
# Settings live in /etc/chow/chow.env on the server and are never uploaded from here; the first run writes the file
# from deploy/chow.env.example with APP_ORIGIN and a fresh KEY_SECRET, and says what else to fill in.
#
# Moving in from an older way of running it, once:
#   CHOW_BEFORE_SWITCH='pm2 stop chow-eat'      a command run on the server just before the switch (stop what holds the port)
#   CHOW_IMPORT_FROM=/var/www/app/.wrangler/state   a `wrangler dev --persist-to` directory to copy the database from,
#                                               used only while /var/lib/chow has none; the original is left where it is
set -euo pipefail

TARGET="${1:?usage: deploy/deploy.sh user@server domain}"
DOMAIN="${2:?usage: deploy/deploy.sh user@server domain}"
PORT="${CHOW_PORT:-8792}"
NODE="${CHOW_NODE:-/opt/node22/bin/node}"
KEEP_RELEASES=5

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"
say() { printf '\n== %s\n' "$*"; }
remote() { ssh -o BatchMode=yes "$TARGET" "$@"; }

if [ -n "${NEXT_PUBLIC_BASE_PATH:-}" ]; then
  echo "NEXT_PUBLIC_BASE_PATH is set: this script deploys the build for a site of its own (no path prefix)." >&2
  exit 2
fi

if [ "${CHOW_SKIP_CHECKS:-}" != "1" ]; then
  say "Checks"
  npm run check
fi

say "Build"
npm run build
BUILD_ID="$(cat dist/server/BUILD_ID)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
git diff --quiet HEAD -- . 2>/dev/null && [ -z "$(git ls-files --others --exclude-standard -- . 2>/dev/null)" ] || COMMIT="$COMMIT+changes"
RELEASE="$STAMP-${BUILD_ID:0:8}"

say "Release $RELEASE (commit $COMMIT)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/release/scripts" "$STAGE/release/deploy"
cp -R dist "$STAGE/release/dist"
cp -R drizzle "$STAGE/release/drizzle"
# What runs the Worker, and the operator's tool for the reports people make (README, "Reports and moderation").
cp scripts/serve.mjs scripts/worker-host.mjs scripts/migrate.mjs scripts/backup.mjs scripts/moderate.mjs "$STAGE/release/scripts/"
cp deploy/chow.service deploy/chow-backup.service deploy/chow-backup.timer deploy/nginx-chow.conf deploy/chow.env.example "$STAGE/release/deploy/"
cp deploy/runtime/package.json deploy/runtime/package-lock.json "$STAGE/release/"
printf '{"release":"%s","build":"%s","commit":"%s","at":"%s"}\n' "$RELEASE" "$BUILD_ID" "$COMMIT" "$(date -u +%FT%TZ)" > "$STAGE/release/RELEASE.json"
RUNTIME="$(sha256sum deploy/runtime/package-lock.json | cut -c1-16)"

say "Server: first-time setup (does nothing when already done)"
remote "DOMAIN='$DOMAIN' NODE='$NODE' bash -s" <<'REMOTE'
set -euo pipefail
"$NODE" -e 'const [a, b] = process.versions.node.split(".").map(Number); if (a < 22 || (a === 22 && b < 18)) { console.error(`Node ${process.versions.node} is too old: 22.18 or later.`); process.exit(1); }'
id chow >/dev/null 2>&1 || useradd --system --home-dir /var/lib/chow --no-create-home --shell /usr/sbin/nologin chow
install -d -o root -g root -m 755 /opt/chow /opt/chow/releases /opt/chow/runtime
install -d -o chow -g chow -m 700 /var/lib/chow /var/backups/chow
install -d -o root -g chow -m 750 /etc/chow
if [ ! -f /etc/chow/chow.env ]; then
  umask 027
  { echo "# chow's settings. See deploy/chow.env.example in the release for what each one is."
    echo "APP_ORIGIN=https://$DOMAIN"
    echo "KEY_SECRET=$(openssl rand -hex 32)"
  } > /etc/chow/chow.env
  chown root:chow /etc/chow/chow.env
  chmod 640 /etc/chow/chow.env
  echo "Wrote /etc/chow/chow.env with APP_ORIGIN and a new KEY_SECRET. Add the rest there (Firebase, mail, recipes)."
fi
REMOTE

say "Runtime $RUNTIME"
if remote "test -d /opt/chow/runtime/$RUNTIME/node_modules/miniflare"; then
  echo "already on the server"
else
  # Installed here and copied over: the same packages the tests ran on, and nothing compiled on a small server.
  mkdir -p "$STAGE/runtime"
  cp deploy/runtime/package.json deploy/runtime/package-lock.json "$STAGE/runtime/"
  (cd "$STAGE/runtime" && npm ci --omit=dev --no-audit --no-fund)
  remote "mkdir -p /opt/chow/runtime/$RUNTIME.partial"
  rsync -a --delete "$STAGE/runtime/" "$TARGET:/opt/chow/runtime/$RUNTIME.partial/"
  # Readable by the service's own user (the staging directory here is private, and rsync carries that over).
  remote "chown -R root:root /opt/chow/runtime/$RUNTIME.partial && chmod -R a+rX,go-w /opt/chow/runtime/$RUNTIME.partial && rm -rf /opt/chow/runtime/$RUNTIME && mv /opt/chow/runtime/$RUNTIME.partial /opt/chow/runtime/$RUNTIME"
fi

say "Upload"
remote "mkdir -p /opt/chow/releases/$RELEASE"
rsync -a --delete "$STAGE/release/" "$TARGET:/opt/chow/releases/$RELEASE/"

say "Switch"
remote "RELEASE='$RELEASE' RUNTIME='$RUNTIME' BUILD_ID='$BUILD_ID' PORT='$PORT' NODE='$NODE' DOMAIN='$DOMAIN' KEEP='$KEEP_RELEASES' BEFORE_SWITCH=$(printf %q "${CHOW_BEFORE_SWITCH:-}") IMPORT_FROM=$(printf %q "${CHOW_IMPORT_FROM:-}") bash -s" <<'REMOTE'
set -euo pipefail
NEW="/opt/chow/releases/$RELEASE"
chown -R root:root "$NEW"
chmod -R a+rX,go-w "$NEW"
ln -sfn "/opt/chow/runtime/$RUNTIME/node_modules" "$NEW/node_modules"
# The release running now, to go back to: none on a first deploy (readlink -f names a path even when nothing is there).
PREVIOUS=""
if [ -L /opt/chow/current ]; then PREVIOUS="$(readlink -f /opt/chow/current)"; fi
if [ "$PREVIOUS" = "$NEW" ] || [ ! -d "$PREVIOUS" ]; then PREVIOUS=""; fi

# People still on a page from the release before ask for its hashed files for a while yet: they come along.
if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS/dist/client/_next/static" ]; then
  cp -Rn "$PREVIOUS/dist/client/_next/static/." "$NEW/dist/client/_next/static/" 2>/dev/null || true
fi

install -m 644 "$NEW/deploy/chow.service" "$NEW/deploy/chow-backup.service" "$NEW/deploy/chow-backup.timer" /etc/systemd/system/
sed -i "s|--port [0-9]* |--port $PORT |; s|^ExecStart=[^ ]*/node |ExecStart=$NODE |" /etc/systemd/system/chow.service
sed -i "s|^ExecStart=[^ ]*/node |ExecStart=$NODE |" /etc/systemd/system/chow-backup.service
systemctl daemon-reload

if [ -n "$BEFORE_SWITCH" ]; then
  echo "Before the switch: $BEFORE_SWITCH"
  bash -c "$BEFORE_SWITCH"
fi
if [ -n "$IMPORT_FROM" ] && ! ls /var/lib/chow/v3/d1/miniflare-D1DatabaseObject/*.sqlite >/dev/null 2>&1; then
  [ -d "$IMPORT_FROM/v3/d1" ] || { echo "Nothing to import: $IMPORT_FROM/v3/d1 is not there." >&2; exit 1; }
  mkdir -p /var/lib/chow/v3
  cp -a "$IMPORT_FROM/v3/d1" /var/lib/chow/v3/d1
  chown -R chow:chow /var/lib/chow
  chmod -R go-rwx /var/lib/chow
  echo "Imported the database from $IMPORT_FROM (left where it was, too)."
fi

# A checked copy of the database as it stands, before anything new touches it.
if ls /var/lib/chow/v3/d1/miniflare-D1DatabaseObject/*.sqlite >/dev/null 2>&1; then
  (cd "$NEW" && runuser -u chow -- "$NODE" --no-warnings scripts/backup.mjs --data /var/lib/chow --to /var/backups/chow --keep 30)
else
  echo "No database yet in /var/lib/chow: this release starts an empty one."
fi

ln -sfn "$NEW" /opt/chow/current.new && mv -T /opt/chow/current.new /opt/chow/current
systemctl enable chow.service chow-backup.timer >/dev/null 2>&1
systemctl restart chow.service
systemctl start chow-backup.timer

healthy() {
  for _ in $(seq 1 60); do
    if curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q "\"build\":\"$1\""; then return 0; fi
    sleep 1
  done
  return 1
}
if healthy "$BUILD_ID"; then
  echo "Healthy on $RELEASE:"
  curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health"; echo
else
  echo "The new release did not come up healthy. Its last words:" >&2
  journalctl -u chow -n 30 --no-pager >&2 || true
  curl -sS -m 5 "http://127.0.0.1:$PORT/api/health" >&2 || true; echo >&2
  if [ -n "$PREVIOUS" ]; then
    ln -sfn "$PREVIOUS" /opt/chow/current.new && mv -T /opt/chow/current.new /opt/chow/current
    systemctl restart chow.service
    echo "Put back $(basename "$PREVIOUS")." >&2
  else
    systemctl stop chow.service
    echo "There was no release before this one to go back to: the service is stopped." >&2
  fi
  exit 1
fi

# The nginx site: only when it differs, tested before it is loaded, put back when the test fails.
SITE="/etc/nginx/sites-available/$DOMAIN"
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  echo "No certificate for $DOMAIN yet: nginx is left as it is. Point the domain here, run certbot --nginx -d $DOMAIN, and deploy again."
else
  TLS="    listen [::]:443 ssl; # managed by Certbot\n    listen 443 ssl; # managed by Certbot\n    ssl_certificate /etc/letsencrypt/live/$DOMAIN/fullchain.pem; # managed by Certbot\n    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem; # managed by Certbot\n    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot\n    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot"
  # Anything else this site serves beside chow (a redirect, say) lives in its own snippet, and is kept.
  EXTRA=""
  [ -f "/etc/nginx/snippets/$DOMAIN-extra.conf" ] && EXTRA="    include /etc/nginx/snippets/$DOMAIN-extra.conf;\n"
  sed -e "s|__DOMAIN__|$DOMAIN|g; s|__PORT__|$PORT|g; s|^__TLS__\$|$TLS|; s|^__EXTRA__\$|$EXTRA|" "$NEW/deploy/nginx-chow.conf" > /tmp/chow-site.new
  if [ -f "$SITE" ] && cmp -s /tmp/chow-site.new "$SITE"; then
    echo "nginx: unchanged."
  else
    mkdir -p /root/nginx-backups
    [ -f "$SITE" ] && cp -a "$SITE" "/root/nginx-backups/$DOMAIN.$RELEASE"
    install -m 644 /tmp/chow-site.new "$SITE"
    [ -e "/etc/nginx/sites-enabled/$DOMAIN" ] || ln -s "$SITE" "/etc/nginx/sites-enabled/$DOMAIN"
    if nginx -t 2>/tmp/chow-nginx-test; then
      systemctl reload nginx
      echo "nginx: site updated and loaded."
    else
      cat /tmp/chow-nginx-test >&2
      if [ -f "/root/nginx-backups/$DOMAIN.$RELEASE" ]; then cp -a "/root/nginx-backups/$DOMAIN.$RELEASE" "$SITE"; else rm -f "$SITE" "/etc/nginx/sites-enabled/$DOMAIN"; fi
      echo "nginx refused the new site file: the one before is back, and nginx was not reloaded." >&2
      exit 1
    fi
  fi
  rm -f /tmp/chow-site.new /tmp/chow-nginx-test
fi

# Old releases go, the newest few stay: the one running, and the ones to go back to.
ls -1d /opt/chow/releases/*/ 2>/dev/null | sort | head -n -"$KEEP" | while read -r old; do
  [ "$(readlink -f "$old")" = "$(readlink -f /opt/chow/current)" ] || rm -rf "$old"
done
REMOTE

say "From outside: https://$DOMAIN"
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: expected $3, got $2"; fail=1; fi; }
health="$(curl -fsS -m 15 "https://$DOMAIN/api/health" || true)"
echo "$health"
check "the new build is the one answering" "$(printf '%s' "$health" | grep -c "\"build\":\"$BUILD_ID\"")" 1
check "health says ok" "$(printf '%s' "$health" | grep -c '"ok":true')" 1
check "a file from public/ is served whole" "$(curl -s -m 15 -o /dev/null -w '%{size_download}' "https://$DOMAIN/mascots/simmer.svg")" "$(wc -c < public/mascots/simmer.svg | tr -d ' ')"
# A browser refuses a service worker of any other type, and keeps using an old one while a cache says it may.
worker_headers="$(curl -sI -m 15 "https://$DOMAIN/sw.js")"
check "the notification worker is served as a script" "$(printf '%s' "$worker_headers" | grep -ci '^content-type: text/javascript')" 1
check "and isn't cached for long" "$(printf '%s' "$worker_headers" | grep -ciE '^cache-control:.*(max-age=[1-9]|immutable)')" 0
check "the runtime's own paths are refused" "$(curl -s -m 15 --path-as-is -o /dev/null -w '%{http_code}' "https://$DOMAIN/cdn-cgi/explorer/api/d1/database")" 400
check "a backslash is refused" "$(curl -s -m 15 --path-as-is -o /dev/null -w '%{http_code}' "https://$DOMAIN/..\\cdn-cgi/explorer/api/d1/database")" 400
check "identity headers a visitor writes are dropped" "$(curl -s -m 15 -H 'oai-authenticated-user-id: probe' -H 'oai-authenticated-user-email: probe@example.com' "https://$DOMAIN/api/auth?legacy=1")" '{"legacyName":null}'
# scripts/moderate.mjs knocks on it from the server itself; nginx passes none of it on.
check "the operator's door is closed from outside" "$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"action":"list"}' "https://$DOMAIN/api/moderation")" 404
check "pages carry the security policy" "$(curl -sI -m 15 "https://$DOMAIN/" | grep -ci '^content-security-policy:')" 1
check "and HTTPS-only" "$(curl -sI -m 15 "https://$DOMAIN/" | grep -ci '^strict-transport-security:')" 1
[ "$fail" = 0 ] || { echo; echo "Deployed, but not everything checks out from outside: see WRONG above."; exit 1; }
echo
echo "Deployed $RELEASE to https://$DOMAIN."
