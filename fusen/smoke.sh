#!/usr/bin/env bash
# fusen e2e smoke: boots a fake-agent server on an ephemeral root and walks
# the whole loop — board → note → auto-run → thread → reply → SSE.
set -euo pipefail

PORT="${SMOKE_PORT:-5876}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(mktemp -d /tmp/fusen-smoke-XXXXXX)"
BASE="http://127.0.0.1:$PORT"

cleanup() { kill "$SERVER_PID" 2>/dev/null || true; rm -rf "$ROOT"; }
trap cleanup EXIT

FUSEN_FAKE_AGENT=1 FUSEN_PORT="$PORT" FUSEN_ROOT="$ROOT" node "$HERE/server.js" >"$ROOT/server.log" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 60); do
  curl -sf "$BASE/api/boards" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$BASE/api/boards" >/dev/null || { echo "FAIL: server never came up"; cat "$ROOT/server.log"; exit 1; }

jqid() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).$1))"; }

BOARD=$(curl -sf -X POST "$BASE/api/boards" -H 'content-type: application/json' \
  -d '{"name":"smoke","dojoRoot":null}' | jqid id)
echo "· board $BOARD"

# SSE listener up before the note exists so we catch its frames
curl -sN -m 12 "$BASE/api/events?board=$BOARD" >"$ROOT/sse.log" 2>/dev/null &
SSE_PID=$!
sleep 0.3

NOTE=$(curl -sf -X POST "$BASE/api/boards/$BOARD/notes" -H 'content-type: application/json' \
  -d '{"text":"smoke: make the demo file"}' | jqid id)
echo "· note $NOTE stuck on the board"

for _ in $(seq 1 120); do
  STATUS=$(curl -sf "$BASE/api/boards" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).notes.find(n=>n.id==='$NOTE').status))")
  [ "$STATUS" = "review" ] && break
  sleep 0.25
done
[ "$STATUS" = "review" ] || { echo "FAIL: note never reached review (status=$STATUS)"; exit 1; }
echo "· agent ran note to review"

THREAD=$(curl -sf "$BASE/api/notes/$NOTE/thread")
for KIND in note status agent_text tool result files; do
  echo "$THREAD" | grep -q "\"kind\":\"$KIND\"" || { echo "FAIL: thread missing kind=$KIND"; exit 1; }
done
echo "· thread carries note/status/agent_text/tool/result/files"

curl -sf -X POST "$BASE/api/notes/$NOTE/reply" -H 'content-type: application/json' \
  -d '{"text":"smoke follow-up"}' >/dev/null
for _ in $(seq 1 120); do
  RESULTS=$(curl -sf "$BASE/api/notes/$NOTE/thread" | grep -o '"kind":"result"' | wc -l)
  [ "$RESULTS" -ge 2 ] && break
  sleep 0.25
done
[ "$RESULTS" -ge 2 ] || { echo "FAIL: reply never produced a second result"; exit 1; }
echo "· reply resumed the session (2 results)"

wait "$SSE_PID" 2>/dev/null || true
grep -q '"type":"note"' "$ROOT/sse.log" && grep -q '"type":"event"' "$ROOT/sse.log" \
  || { echo "FAIL: SSE stream missing frames"; exit 1; }
echo "· SSE delivered note + event frames"

[ -f "$ROOT/workspaces/$BOARD/fusen-demo.txt" ] || { echo "FAIL: workspace deliverable missing"; exit 1; }
echo "· deliverable landed in the board workspace"

echo "SMOKE PASS"
