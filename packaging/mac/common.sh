#!/bin/bash
# Shared by Setup.command and "Start Video Anatomy.command".
# Everything this package installs or stores lives in ONE place outside the unzipped
# folder, so a newer zip picks up the same projects, keys and tools:
#   ~/Library/Application Support/Video Anatomy/
#       data/      your projects, media and settings (never touched by setup)
#       runtime/   a private copy of Node.js, only if your Mac has none that fits

NODE_MAJOR=22
NODE_MIN_MINOR=13
PORT="${PORT:-4317}"

PKG_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="$PKG_ROOT/app"
case "$(uname -s)" in
  Darwin) OS=darwin; SUPPORT="$HOME/Library/Application Support/Video Anatomy" ;;
  Linux)  OS=linux;  SUPPORT="${XDG_DATA_HOME:-$HOME/.local/share}/video-anatomy" ;;
  *)      OS=other;  SUPPORT="$HOME/.video-anatomy" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH=arm64 ;;
  *)             ARCH=x64 ;;
esac
SUPPORT="${VA_SUPPORT_DIR:-$SUPPORT}"
RUNTIME="$SUPPORT/runtime"
export VA_DATA_DIR="${VA_DATA_DIR:-$SUPPORT/data}"

bold()  { printf '\033[1m%s\033[0m\n' "$*"; }
ok()    { printf '  \033[32m✓\033[0m %s\n' "$*"; }
miss()  { printf '  \033[33m•\033[0m %s\n' "$*"; }
fail()  { printf '\n\033[31m%s\033[0m\n' "$*"; }
pause() { [ -t 0 ] && { printf '\nPress Return to close this window.'; read -r _; }; }

# Homebrew is not on PATH in a double-clicked script; add its usual locations.
load_brew() {
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    [ -x "$b" ] && eval "$("$b" shellenv)" && return 0
  done
  command -v brew >/dev/null 2>&1
}

node_ok() {
  local v; v="$("$1" -v 2>/dev/null)" || return 1
  v="${v#v}"
  local major="${v%%.*}" rest="${v#*.}"; local minor="${rest%%.*}"
  [ "$major" -gt "$NODE_MAJOR" ] 2>/dev/null && return 0
  [ "$major" -eq "$NODE_MAJOR" ] 2>/dev/null && [ "$minor" -ge "$NODE_MIN_MINOR" ] 2>/dev/null
}

# Sets NODE_BIN to a usable Node.js (private copy first, then the system one).
find_node() {
  NODE_BIN=""
  if [ -x "$RUNTIME/node/bin/node" ] && node_ok "$RUNTIME/node/bin/node"; then NODE_BIN="$RUNTIME/node/bin/node"; return 0; fi
  local sys; sys="$(command -v node 2>/dev/null)"
  if [ -n "$sys" ] && node_ok "$sys"; then NODE_BIN="$sys"; return 0; fi
  return 1
}

deps_ok()  { [ -d "$APP_DIR/node_modules/express" ] && [ -d "$APP_DIR/node_modules/tsx" ] && [ "$APP_DIR/node_modules/.package-lock.json" -nt "$APP_DIR/package-lock.json" ]; }
has()      { command -v "$1" >/dev/null 2>&1; }

# macOS marks everything from a downloaded zip as "quarantined" and may drop the
# run permission. Once any script here has been started from Terminal, clear both
# for the whole folder so double-clicking works from then on.
repair_package() {
  [ "$OS" = "darwin" ] && xattr -dr com.apple.quarantine "$PKG_ROOT" 2>/dev/null
  chmod +x "$PKG_ROOT/Setup.command" "$PKG_ROOT/Start Video Anatomy.command" 2>/dev/null
  return 0
}
repair_package
