#!/bin/bash
# Builds release/Video-Anatomy-<version>-windows.zip — the standard Windows package.
# Layout and rules: docs/PACKAGING.md.   Usage: npm run package:windows
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
OUT="release"
STAGE="$OUT/stage-win/Video Anatomy"
ZIP="$OUT/Video-Anatomy-$VERSION-windows.zip"

# Windows PowerShell 5.1 reads BOM-less scripts in the system code page: keep scripts ASCII.
if grep -nP '[^\x00-\x7F]' packaging/windows/*.ps1 packaging/windows/*.cmd packaging/windows/README.txt; then
  echo "Refusing to package: Windows scripts and README must be plain ASCII." >&2; exit 1
fi

echo "Building web app…"
npm run -s build >/dev/null

rm -rf "$OUT/stage-win" "$ZIP"
mkdir -p "$STAGE/app/windows"

# The software: source + prebuilt web app. node_modules is installed on the PC by Setup,
# because some components are specific to the machine's processor.
cp -R server shared skills dist "$STAGE/app/"
mkdir -p "$STAGE/app/scripts" && cp scripts/doctor.ts "$STAGE/app/scripts/"
cp package.json package-lock.json LICENSE .env.example "$STAGE/app/"
cp packaging/windows/common.ps1 packaging/windows/setup.ps1 packaging/windows/start.ps1 "$STAGE/app/windows/"
printf 'Video Anatomy %s (%s), packaged %s\r\n' "$VERSION" "$COMMIT" "$(date -u +%Y-%m-%d)" > "$STAGE/app/VERSION.txt"

# The three things a person sees.
sed "s/__VERSION__/$VERSION/" packaging/windows/README.txt > "$STAGE/README.txt"
cp packaging/windows/Setup.cmd "packaging/windows/Start Video Anatomy.cmd" "$STAGE/"

# Windows line endings for everything a Windows tool or person reads directly.
for f in "$STAGE/README.txt" "$STAGE"/*.cmd "$STAGE"/app/windows/*.ps1; do
  sed -i 's/\r$//; s/$/\r/' "$f"
done

# Never ship personal data or secrets.
if find "$STAGE" \( -name '.env' -o -name 'settings.json' -o -name '*.db' -o -name 'node_modules' \) | grep -q .; then
  echo "Refusing to package: found data, secrets or node_modules in the stage." >&2; exit 1
fi

(cd "$OUT/stage-win" && zip -qr -X "../$(basename "$ZIP")" "Video Anatomy")
rm -rf "$OUT/stage-win"
echo "Created $ZIP ($(du -h "$ZIP" | cut -f1))"
