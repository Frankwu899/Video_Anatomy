#!/bin/bash
# Video Anatomy — start the app and open it in your browser.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/app/mac/common.sh"
URL="http://localhost:$PORT"

# Already running? Just open it.
if curl -fsS -m 2 -o /dev/null "$URL/api/system/status" 2>/dev/null; then
  echo "Video Anatomy is already running."; open "$URL" 2>/dev/null; exit 0
fi

load_brew
# First run, or something went missing: do the setup first.
if ! find_node || ! deps_ok || ! has ffmpeg; then
  VA_NO_PAUSE=1 "$HERE/Setup.command" || { pause; exit 1; }
  load_brew; find_node || { fail "Node.js is missing. Run Setup.command."; pause; exit 1; }
fi
export PATH="$(dirname "$NODE_BIN"):$PATH"

clear 2>/dev/null
bold "Video Anatomy is starting…"
echo "It opens in your browser at $URL"
echo "Keep this window open while you work. To quit: close this window, or press Control-C."
echo

# Open the browser as soon as the app answers.
( for _ in $(seq 1 60); do
    curl -fsS -m 1 -o /dev/null "$URL/api/system/status" 2>/dev/null && { [ -z "${VA_NO_OPEN:-}" ] && open "$URL" 2>/dev/null; exit 0; }
    sleep 0.5
  done ) &

cd "$APP_DIR" && exec "$NODE_BIN" --disable-warning=ExperimentalWarning --import tsx server/index.ts
