#!/usr/bin/env bash
# fusen e2e smoke: boots a fake-agent server on an ephemeral root and walks
# the whole loop — carve a seal → board → note → auto-run → thread → reply →
# SSE → a permissions spot-check.
set -euo pipefail

PORT="${SMOKE_PORT:-5876}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(mktemp -d /tmp/fusen-smoke-XXXXXX)"
BASE="http://127.0.0.1:$PORT"
JAR="$ROOT/cookies.txt"      # the seal lives in a session cookie
JAR2="$ROOT/cookies2.txt"

cleanup() { kill "$SERVER_PID" 2>/dev/null || true; rm -rf "$ROOT"; }
trap cleanup EXIT

FUSEN_FAKE_AGENT=1 FUSEN_PORT="$PORT" FUSEN_ROOT="$ROOT" node "$HERE/server.js" >"$ROOT/server.log" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 60); do
  curl -sf "$BASE/api/users" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$BASE/api/users" >/dev/null || { echo "FAIL: server never came up"; cat "$ROOT/server.log"; exit 1; }

jqid() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).$1))"; }

# the API is sealed without a session
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/boards")
[ "$CODE" = "401" ] || { echo "FAIL: expected 401 without a seal, got $CODE"; exit 1; }
echo "· API refuses the sealless (401)"

curl -sf -c "$JAR" -X POST "$BASE/api/users" -H 'content-type: application/json' \
  -d '{"name":"smokey","mark":"煙","ink":"ai"}' >/dev/null
echo "· carved a seal (smokey 煙)"

BOARD=$(curl -sf -b "$JAR" -X POST "$BASE/api/boards" -H 'content-type: application/json' \
  -d '{"name":"smoke","dojoRoot":null}' | jqid id)
echo "· board $BOARD"

# SSE listener up before the note exists so we catch its frames
curl -sN -m 12 -b "$JAR" "$BASE/api/events?board=$BOARD" >"$ROOT/sse.log" 2>/dev/null &
SSE_PID=$!
sleep 0.3

NOTE=$(curl -sf -b "$JAR" -X POST "$BASE/api/boards/$BOARD/notes" -H 'content-type: application/json' \
  -d '{"text":"smoke: make the demo file"}' | jqid id)
echo "· note $NOTE stuck on the board"

for _ in $(seq 1 120); do
  STATUS=$(curl -sf -b "$JAR" "$BASE/api/boards" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).notes.find(n=>n.id==='$NOTE').status))")
  [ "$STATUS" = "review" ] && break
  sleep 0.25
done
[ "$STATUS" = "review" ] || { echo "FAIL: note never reached review (status=$STATUS)"; exit 1; }
echo "· agent ran note to review"

THREAD=$(curl -sf -b "$JAR" "$BASE/api/notes/$NOTE/thread")
for KIND in note status agent_text tool result files; do
  echo "$THREAD" | grep -q "\"kind\":\"$KIND\"" || { echo "FAIL: thread missing kind=$KIND"; exit 1; }
done
echo "· thread carries note/status/agent_text/tool/result/files"

curl -sf -b "$JAR" -X POST "$BASE/api/notes/$NOTE/reply" -H 'content-type: application/json' \
  -d '{"text":"smoke follow-up"}' >/dev/null
for _ in $(seq 1 120); do
  RESULTS=$(curl -sf -b "$JAR" "$BASE/api/notes/$NOTE/thread" | grep -o '"kind":"result"' | wc -l)
  [ "$RESULTS" -ge 2 ] && break
  sleep 0.25
done
[ "$RESULTS" -ge 2 ] || { echo "FAIL: reply never produced a second result"; exit 1; }
echo "· reply resumed the session (2 results)"

# v2: pin a picture + pick a pencil on a fresh note; the files routes serve it
PIXEL="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
PIC_NOTE=$(curl -sf -b "$JAR" -X POST "$BASE/api/boards/$BOARD/notes" -H 'content-type: application/json' \
  -d "{\"text\":\"smoke: study the reference\",\"model\":\"claude-haiku-4-5\",\"attachments\":[{\"name\":\"dot.png\",\"type\":\"image/png\",\"dataB64\":\"$PIXEL\"}]}" | jqid id)
ATT=$(curl -sf -b "$JAR" "$BASE/api/boards" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).notes.find(n=>n.id==='$PIC_NOTE').attachments[0].id))")
CODE=$(curl -s -b "$JAR" -o /dev/null -w '%{http_code}' "$BASE/files/att/$PIC_NOTE/$ATT")
[ "$CODE" = "200" ] || { echo "FAIL: pinned image not served ($CODE)"; exit 1; }
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/files/att/$PIC_NOTE/$ATT")
[ "$CODE" = "401" ] || { echo "FAIL: pinned image served without a seal ($CODE)"; exit 1; }
MODEL=$(curl -sf -b "$JAR" "$BASE/api/boards" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).notes.find(n=>n.id==='$PIC_NOTE').model))")
[ "$MODEL" = "claude-haiku-4-5" ] || { echo "FAIL: per-note pencil lost ($MODEL)"; exit 1; }
echo "· pinned image serves with a seal only; per-note pencil sticks"

# v2: a hand column takes parked paper; deleting never moves notes
COL=$(curl -sf -b "$JAR" -X POST "$BASE/api/boards/$BOARD/columns" -H 'content-type: application/json' \
  -d '{"name":"someday"}' | jqid id)
curl -sf -b "$JAR" -X PATCH "$BASE/api/notes/$NOTE" -H 'content-type: application/json' \
  -d "{\"status\":\"$COL\"}" >/dev/null
CODE=$(curl -s -b "$JAR" -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/boards/$BOARD/columns/$COL")
[ "$CODE" = "409" ] || { echo "FAIL: occupied column deletable ($CODE)"; exit 1; }
curl -sf -b "$JAR" -X PATCH "$BASE/api/notes/$NOTE" -H 'content-type: application/json' \
  -d '{"status":"done"}' >/dev/null
CODE=$(curl -s -b "$JAR" -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/boards/$BOARD/columns/$COL")
[ "$CODE" = "200" ] || { echo "FAIL: empty column not deletable ($CODE)"; exit 1; }
echo "· hand column holds parked paper; empty it before it goes"

# v2: the demo agent drew a png and the workspace serves it
[ -f "$ROOT/workspaces/$BOARD/demo-sketch.png" ] || { echo "FAIL: demo sketch missing"; exit 1; }
CODE=$(curl -s -b "$JAR" -o /dev/null -w '%{http_code}' "$BASE/files/ws/$BOARD/demo-sketch.png")
[ "$CODE" = "200" ] || { echo "FAIL: workspace png not served ($CODE)"; exit 1; }
echo "· demo agent drew a png; the workspace serves it"

# perms: a viewer seal can look but not touch
curl -sf -c "$JAR2" -X POST "$BASE/api/users" -H 'content-type: application/json' \
  -d '{"name":"watcher"}' >/dev/null
WATCHER=$(curl -sf -b "$JAR2" "$BASE/api/me" | jqid user.id)
curl -sf -b "$JAR" -X PUT "$BASE/api/boards/$BOARD/members" -H 'content-type: application/json' \
  -d "{\"userId\":\"$WATCHER\",\"role\":\"viewer\"}" >/dev/null
CODE=$(curl -s -b "$JAR2" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/boards/$BOARD/notes" \
  -H 'content-type: application/json' -d '{"text":"sneaky"}')
[ "$CODE" = "403" ] || { echo "FAIL: viewer could stick a note ($CODE)"; exit 1; }
CODE=$(curl -s -b "$JAR2" -o /dev/null -w '%{http_code}' "$BASE/api/notes/$NOTE/thread")
[ "$CODE" = "200" ] || { echo "FAIL: viewer could not read the thread ($CODE)"; exit 1; }
echo "· viewer seal watches (200) but cannot stick (403)"

wait "$SSE_PID" 2>/dev/null || true
grep -q '"type":"note"' "$ROOT/sse.log" && grep -q '"type":"event"' "$ROOT/sse.log" \
  || { echo "FAIL: SSE stream missing frames"; exit 1; }
grep -q '"type":"presence"' "$ROOT/sse.log" \
  || { echo "FAIL: SSE stream missing presence frame"; exit 1; }
echo "· SSE delivered note + event + presence frames"

[ -f "$ROOT/workspaces/$BOARD/fusen-demo.txt" ] || { echo "FAIL: workspace deliverable missing"; exit 1; }
echo "· deliverable landed in the board workspace"

echo "SMOKE PASS"
