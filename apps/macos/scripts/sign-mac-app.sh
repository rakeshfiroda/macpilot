#!/usr/bin/env bash
# Signs MacPilot.app (the Chrome helper first, then the app).
#
#   sign-mac-app.sh path/to/MacPilot.app [identity]
#
# identity "-" (the default) signs ad hoc: macOS then knows the app only by a hash of its exact
# contents, so every new build looks like a different app and loses Accessibility and Keychain
# access. Signing with the same certificate each time (for example a self-signed "MacPilot Local"
# code-signing certificate made in Keychain Access) keeps those permissions across updates.
set -euo pipefail
APP="${1:?usage: sign-mac-app.sh path/to/MacPilot.app [identity]}"
IDENTITY="${2:--}"

codesign --force --sign "$IDENTITY" --options runtime --timestamp=none --identifier dev.macpilot.host \
  "$APP/Contents/MacOS/MacPilotHost"
ENTITLEMENTS="$APP/Contents/Resources/MacPilot.entitlements"
if [ -f "$ENTITLEMENTS" ]; then
  codesign --force --sign "$IDENTITY" --options runtime --timestamp=none --identifier dev.macpilot.agent \
    --entitlements "$ENTITLEMENTS" "$APP"
else
  codesign --force --sign "$IDENTITY" --options runtime --timestamp=none --identifier dev.macpilot.agent "$APP"
fi
codesign --verify --strict "$APP"
