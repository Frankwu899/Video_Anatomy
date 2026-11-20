#!/bin/bash
# Video Anatomy — setup and environment check for macOS.
# Safe to run as often as you like: it only installs what is missing.
set -u
source "$(cd "$(dirname "$0")" && pwd)/app/mac/common.sh"

clear 2>/dev/null
bold "Video Anatomy — setup"
echo "Checking this Mac. Anything missing is installed for you."
echo

if [ "$OS" != "darwin" ] && [ -z "${VA_PKG_ALLOW_NON_MAC:-}" ]; then
  fail "This package is for macOS."; pause; exit 1
fi
if ! curl -fsS -m 10 -o /dev/null https://nodejs.org/dist/ 2>/dev/null && ! curl -fsS -m 10 -o /dev/null https://registry.npmjs.org/ 2>/dev/null; then
  ONLINE=0
else
  ONLINE=1
fi
mkdir -p "$SUPPORT" "$VA_DATA_DIR" "$RUNTIME"
load_brew
PROBLEMS=0

# ---------- 1. Node.js (runs the app) ----------
if find_node; then
  ok "Node.js $("$NODE_BIN" -v)"
else
  miss "Node.js $NODE_MAJOR.$NODE_MIN_MINOR or newer not found — downloading a private copy (about 50 MB, no password needed)"
  SUMS="$(curl -fsSL "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/SHASUMS256.txt")"
  LINE="$(printf '%s\n' "$SUMS" | grep -E "node-v[0-9.]+-$OS-$ARCH\.tar\.gz$" | head -1)"
  FILE="${LINE##* }"; WANT="${LINE%% *}"
  if [ -z "$FILE" ]; then
    fail "Could not find a Node.js download. Check your internet connection and run Setup again."; PROBLEMS=1
  else
    TMP="$RUNTIME/$FILE"
    curl -fL --progress-bar "https://nodejs.org/dist/latest-v$NODE_MAJOR.x/$FILE" -o "$TMP"
    GOT="$(shasum -a 256 "$TMP" | cut -d' ' -f1)"
    if [ "$GOT" != "$WANT" ]; then
      rm -f "$TMP"; fail "The Node.js download was incomplete or altered. Run Setup again."; PROBLEMS=1
    else
      rm -rf "$RUNTIME/node" "$RUNTIME/node.tmp"; mkdir -p "$RUNTIME/node.tmp"
      tar -xzf "$TMP" -C "$RUNTIME/node.tmp" --strip-components=1 && mv "$RUNTIME/node.tmp" "$RUNTIME/node"
      rm -f "$TMP"
      if find_node; then ok "Node.js $("$NODE_BIN" -v) installed"; else fail "Node.js could not be installed."; PROBLEMS=1; fi
    fi
  fi
fi

# ---------- 2. ffmpeg (previews, recognition, draft videos) and yt-dlp (Discover, download from links) ----------
NEED=""
has ffmpeg && has ffprobe && ok "ffmpeg" || NEED="$NEED ffmpeg"
has yt-dlp && ok "yt-dlp" || NEED="$NEED yt-dlp"
if [ -n "$NEED" ]; then
  if ! has brew; then
    miss "Homebrew is needed to install:$NEED"
    echo "    Homebrew is the standard Mac installer for these tools. Its installer will ask"
    echo "    for your Mac password and may install Apple's Command Line Tools (a few minutes)."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    load_brew
  fi
  if has brew; then
    for tool in $NEED; do
      miss "Installing ${tool}..."
      if brew install "$tool"; then
        ok "${tool} installed"
      elif [ "$tool" = "yt-dlp" ]; then
        # Optional: needed for Discover and downloading from links. The app works without it.
        miss "yt-dlp could not be installed. Everything works except Discover and downloading from links."
      else
        fail "${tool} could not be installed."; PROBLEMS=1
      fi
    done
  else
    fail "Homebrew is not available, so$NEED could not be installed."
    echo "  Install Homebrew from https://brew.sh and run Setup again."
    PROBLEMS=1
  fi
fi

# Video sites change often and an old yt-dlp stops working with them. Keep it current,
# at most once a day, and never let a failed update block setup.
STAMP="$SUPPORT/.yt-dlp-updated"
if has yt-dlp && [ -z "$(find "$STAMP" -mtime -1 2>/dev/null)" ]; then
  if has brew && brew list --formula yt-dlp >/dev/null 2>&1; then
    miss "Checking for a newer yt-dlp..."
    brew upgrade yt-dlp >/dev/null 2>&1
    ok "yt-dlp $(yt-dlp --version 2>/dev/null)"
  fi
  touch "$STAMP" 2>/dev/null
fi

# ---------- 3. The app's own components ----------
if [ -n "$NODE_BIN" ]; then
  export PATH="$(dirname "$NODE_BIN"):$PATH"
  if deps_ok; then
    ok "App components"
  else
    miss "Installing app components (about a minute)…"
    (cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error) && ok "App components installed" || { fail "App components could not be installed. Check your internet connection and run Setup again."; PROBLEMS=1; }
  fi
fi

echo
if [ "$PROBLEMS" -eq 0 ]; then
  bold "Everything is ready."
  echo "Double-click “Start Video Anatomy.command” to open the app."
  echo "Your projects are kept in: $VA_DATA_DIR"
else
  bold "Setup did not finish."
  [ "$ONLINE" -eq 0 ] && echo "This Mac appears to be offline. Setup needs the internet the first time."
  echo "Fix the item marked above and run Setup again — finished steps are not repeated."
fi
[ -z "${VA_NO_PAUSE:-}" ] && pause
exit "$PROBLEMS"
