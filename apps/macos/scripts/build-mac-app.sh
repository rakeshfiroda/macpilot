#!/usr/bin/env bash
# Builds MacPilot.app (menu bar agent) from the Swift package and signs it ad hoc, or with
# MACPILOT_SIGN_IDENTITY. Both are for running on your own Mac only. Distribution needs a
# Developer ID certificate and notarization, which this script does not do.
#
#   apps/macos/scripts/build-mac-app.sh            -> apps/macos/build/MacPilot.app
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${MACPILOT_VERSION:-0.1.0}"
# CI sets the build to its run number; local builds are 0, so any published build counts as newer.
BUILD="${MACPILOT_BUILD:-0}"
COMMIT="${MACPILOT_COMMIT:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}"
# Where "Update and Restart" looks for MacPilot.json and MacPilot.zip (CI's release "mac-latest").
UPDATE_URL="${MACPILOT_UPDATE_URL:-https://github.com/rakeshfiroda/macpilot/releases/download/mac-latest}"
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
# Shipped inside the app so the in-app updater re-signs updates with the same entitlements.
cp MacPilot.entitlements "$OUT/Contents/Resources/MacPilot.entitlements"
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
  <key>MacPilotCommit</key><string>${COMMIT}</string>
  <key>MacPilotUpdateURL</key><string>${UPDATE_URL}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppleEventsUsageDescription</key><string>MacPilot switches Dark Mode on and off when you ask from your phone.</string>
</dict>
</plist>
PLIST

# Ad hoc unless MACPILOT_SIGN_IDENTITY names a certificate (e.g. "MacPilot Local"); see sign-mac-app.sh.
scripts/sign-mac-app.sh "$OUT" "${MACPILOT_SIGN_IDENTITY:--}"
echo "Built $(pwd)/$OUT"
