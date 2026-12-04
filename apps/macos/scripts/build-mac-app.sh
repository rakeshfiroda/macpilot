#!/usr/bin/env bash
# Builds MacPilot.app (menu bar agent) from the Swift package and signs it ad hoc.
# Ad-hoc signing is for running on your own Mac only. Distribution needs a Developer ID
# certificate and notarization, which this script does not do.
#
#   apps/macos/scripts/build-mac-app.sh            -> apps/macos/build/MacPilot.app
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${MACPILOT_VERSION:-0.1.0}"
BUILD="${MACPILOT_BUILD:-1}"
OUT="build/MacPilot.app"

swift build -c release --product MacPilotAgent
swift build -c release --product MacPilotHost
BIN_DIR="$(swift build -c release --show-bin-path)"
BIN="$BIN_DIR/MacPilotAgent"
# Built Chrome extension (apps/extension: pnpm build), bundled if present.
EXT="${MACPILOT_EXTENSION_DIR:-../extension/.output/chrome-mv3}"

rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
cp "$BIN" "$OUT/Contents/MacOS/MacPilot"
# Chrome native messaging host; the agent only accepts connections from this exact file.
cp "$BIN_DIR/MacPilotHost" "$OUT/Contents/MacOS/MacPilotHost"
if [ -f "$EXT/manifest.json" ]; then
  cp -R "$EXT" "$OUT/Contents/Resources/ChromeExtension"
else
  echo "note: no built extension at $EXT; the app will not include it"
fi
cat > "$OUT/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>dev.macpilot.agent</string>
  <key>CFBundleName</key><string>MacPilot</string>
  <key>CFBundleDisplayName</key><string>MacPilot</string>
  <key>CFBundleExecutable</key><string>MacPilot</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${BUILD}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

codesign --force --sign - --options runtime --timestamp=none --identifier dev.macpilot.host "$OUT/Contents/MacOS/MacPilotHost"
codesign --force --sign - --options runtime --timestamp=none "$OUT"
codesign --verify --strict "$OUT"
echo "Built $(pwd)/$OUT"
