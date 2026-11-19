#!/bin/bash
# Builds release/Video-Anatomy-<version>-mac.zip — the standard Mac package.
# Layout and rules: docs/PACKAGING.md.   Usage: npm run package:mac
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
OUT="release"
STAGE="$OUT/stage/Video Anatomy"
ZIP="$OUT/Video-Anatomy-$VERSION-mac.zip"

# macOS ships bash 3.2, which reads a multibyte character right after $name as part of
# the variable name ("unbound variable"). Require ${name} before any non-ASCII character.
if grep -nP '\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]' packaging/mac/*.command packaging/mac/common.sh; then
  echo "Refusing to package: write \${name} before non-ASCII characters (macOS bash 3.2)." >&2; exit 1
fi

echo "Building web app…"
npm run -s build >/dev/null

rm -rf "$OUT/stage" "$ZIP"
mkdir -p "$STAGE/app/mac"

# The software: source + prebuilt web app. node_modules is installed on the Mac by Setup,
# because some components are specific to the machine's processor.
cp -R server shared skills dist "$STAGE/app/"
mkdir -p "$STAGE/app/scripts" && cp scripts/doctor.ts "$STAGE/app/scripts/"
cp package.json package-lock.json LICENSE .env.example "$STAGE/app/"
cp packaging/mac/common.sh "$STAGE/app/mac/"
printf 'Video Anatomy %s (%s), packaged %s\n' "$VERSION" "$COMMIT" "$(date -u +%Y-%m-%d)" > "$STAGE/app/VERSION.txt"

# The three things a person sees.
sed "s/__VERSION__/$VERSION/" packaging/mac/README.txt > "$STAGE/README.txt"
cp packaging/mac/Setup.command "packaging/mac/Start Video Anatomy.command" "$STAGE/"
chmod +x "$STAGE/Setup.command" "$STAGE/Start Video Anatomy.command" "$STAGE/app/mac/common.sh"

# Never ship personal data or secrets.
if find "$STAGE" \( -name '.env' -o -name 'settings.json' -o -name '*.db' -o -name 'node_modules' \) | grep -q .; then
  echo "Refusing to package: found data, secrets or node_modules in the stage." >&2; exit 1
fi

(cd "$OUT/stage" && zip -qr -X "../$(basename "$ZIP")" "Video Anatomy")
rm -rf "$OUT/stage"
echo "Created $ZIP ($(du -h "$ZIP" | cut -f1))"
