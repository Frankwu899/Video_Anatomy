#!/bin/bash
# Video Anatomy — start the app and open it in your browser.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/app/mac/common.sh"
URL="http://localhost:$PORT"
LOG="$SUPPORT/last-start.log"
mkdir -p "$SUPPORT"

answers() { curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$PORT/api/system/status" 2>/dev/null; }
open_browser() {
  [ -n "${VA_NO_OPEN:-}" ] && return 0
  open "$URL" 2>/dev/null || open -a Safari "$URL" 2>/dev/null || true
}

# Already running? Just open it.
if answers; then
  bold "Video Anatomy is already running."
  echo "Opening $URL in your browser."
  open_browser
  [ -z "${VA_NO_PAUSE:-}" ] && pause
  exit 0
fi

load_brew
# First run, something went missing, or a daily yt-dlp update is due: run setup first.
STAMP="$SUPPORT/.yt-dlp-updated"
if ! find_node || ! deps_ok || ! has ffmpeg || { has yt-dlp && has brew && [ -z "$(find "$STAMP" -mtime -1 2>/dev/null)" ]; }; then
  VA_NO_PAUSE=1 bash "$HERE/Setup.command" || { pause; exit 1; }
  load_brew
  find_node || { fail "Node.js is missing. Run Setup.command."; pause; exit 1; }
fi
export PATH="$(dirname "$NODE_BIN"):$PATH"

clear 2>/dev/null
bold "Video Anatomy is starting…"
echo "Keep this window open while you work — closing it stops the app."
echo

# Start the app and keep a copy of its output for troubleshooting.
cd "$APP_DIR"
"$NODE_BIN" --disable-warning=ExperimentalWarning --import tsx server/index.ts > >(tee "$LOG") 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; exit 0' INT TERM HUP

# Wait up to 90 seconds for it to answer, then open the browser.
READY=0
for _ in $(seq 1 180); do
  if answers; then READY=1; break; fi
  kill -0 $SERVER 2>/dev/null || break
  sleep 0.5
done

if [ "$READY" -eq 1 ]; then
  open_browser
  echo
  printf '\033[42;30m  READY  \033[0m  Video Anatomy is running.\n'
  echo
  echo "  Your browser should now show it (it may have opened behind this window)."
  echo "  If you do not see it, copy this into the address bar of Safari or Chrome:"
  echo
  bold "      $URL"
  echo
  echo "  To quit: close this window, or press Control-C."
  wait $SERVER
else
  if kill -0 $SERVER 2>/dev/null; then
    fail "Video Anatomy is taking unusually long to start."
    echo "Try opening $URL in your browser in a minute. If it still does not load,"
  else
    fail "Video Anatomy could not start."
    echo "The reason is in the lines above. If it is not clear,"
  fi
  echo "send this file to the team:"
  echo "    $LOG"
  echo "(In Finder: Go → Go to Folder…, paste the folder part of that path.)"
  wait $SERVER 2>/dev/null
fi
pause
