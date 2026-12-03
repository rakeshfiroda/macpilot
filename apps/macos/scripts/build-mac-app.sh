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
BIN="$(swift build -c release --show-bin-path)/MacPilotAgent"

rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
cp "$BIN" "$OUT/Contents/MacOS/MacPilot"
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

codesign --force --sign - --options runtime --timestamp=none "$OUT"
codesign --verify --strict "$OUT"
echo "Built $(pwd)/$OUT"
