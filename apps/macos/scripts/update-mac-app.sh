#!/usr/bin/env bash
# Updates /Applications/MacPilot.app in place of replacing it by hand, signed with your own
# certificate so macOS keeps Accessibility and Keychain access across updates.
#
#   apps/macos/scripts/update-mac-app.sh                     latest successful CI build of main (uses gh)
#   apps/macos/scripts/update-mac-app.sh ~/Downloads/MacPilot-app.zip   a build you downloaded
#   apps/macos/scripts/update-mac-app.sh apps/macos/build/MacPilot.app  a local build
#
# Needs a code-signing certificate in your login keychain, named "MacPilot Local" by default
# (Keychain Access › Certificate Assistant › Create a Certificate…, type Code Signing), or
# MACPILOT_SIGN_IDENTITY. The certificate never leaves your Mac.
# The previous app goes to the Trash, so you can put it back.
set -euo pipefail

IDENTITY="${MACPILOT_SIGN_IDENTITY:-MacPilot Local}"
REPO="${MACPILOT_REPO:-rakeshfiroda/macpilot}"
DEST="${MACPILOT_APP_PATH:-/Applications/MacPilot.app}"
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d -t macpilot-update)"
trap 'rm -rf "$WORK"' EXIT

say() { printf '› %s\n' "$*"; }
fail() { printf 'Update stopped: %s\n' "$*" >&2; exit 1; }

# 1. Get the new app.
src="${1:-}"
if [ -z "$src" ]; then
  command -v gh >/dev/null || fail "gh is not installed. Download MacPilot-app from GitHub and pass the file: $0 ~/Downloads/MacPilot-app.zip"
  run_id="$(gh run list -R "$REPO" --workflow CI --branch main --status success --limit 1 --json databaseId --jq '.[0].databaseId')"
  [ -n "$run_id" ] && [ "$run_id" != null ] || fail "no successful CI build of main found"
  sha="$(gh run view "$run_id" -R "$REPO" --json headSha --jq '.headSha[0:7]')"
  say "Downloading MacPilot-app from CI run $run_id (commit $sha)…"
  gh run download "$run_id" -R "$REPO" -n MacPilot-app -D "$WORK/download" || fail "download failed (is gh signed in? run: gh auth login)"
  src="$WORK/download"
fi
[ -e "$src" ] || fail "$src does not exist"

# Unpack: a GitHub artifact zip holds MacPilot.zip, which holds MacPilot.app (Safari may have
# unzipped the outer one already).
mkdir -p "$WORK/x"
case "$src" in
  *.app) ditto "$src" "$WORK/x/MacPilot.app" ;;
  *.zip) ditto -x -k "$src" "$WORK/x" ;;
  *) [ -d "$src" ] || fail "expected a .zip, a .app or a folder: $src"; ditto "$src" "$WORK/x" ;;
esac
inner="$(find "$WORK/x" -maxdepth 3 -name MacPilot.zip -type f | head -1)"
[ -n "$inner" ] && ditto -x -k "$inner" "$WORK/x"
app="$(find "$WORK/x" -maxdepth 3 -name MacPilot.app -type d | head -1)"
[ -n "$app" ] || fail "no MacPilot.app found in $src"
[ -x "$app/Contents/MacOS/MacPilot" ] && [ -x "$app/Contents/MacOS/MacPilotHost" ] || fail "$src is not a complete MacPilot.app"

# 2. Sign it with your certificate (before touching the installed app).
say "Signing with \"$IDENTITY\"…"
"$HERE/sign-mac-app.sh" "$app" "$IDENTITY" 2>"$WORK/sign.log" || {
  cat "$WORK/sign.log" >&2
  fail "couldn't sign with \"$IDENTITY\". Check that the certificate is in your login keychain (Keychain Access › My Certificates)."
}
codesign -d -r- "$app" 2>/dev/null | grep -q 'certificate' || fail "the signature has no certificate requirement; permissions would still reset"

# 3. Quit the running app, replace it, open it.
if pgrep -xq MacPilot; then
  say "Quitting MacPilot…"
  osascript -e 'tell application id "dev.macpilot.agent" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do pgrep -xq MacPilot || break; sleep 0.5; done
  pgrep -xq MacPilot && fail "MacPilot is still running. Quit it from its menu, then run this again. Nothing was changed."
fi
if [ -d "$DEST" ]; then
  old="$HOME/.Trash/MacPilot $(date '+%Y-%m-%d %H.%M.%S').app"
  mv "$DEST" "$old"
  say "Previous app moved to the Trash."
fi
ditto "$app" "$DEST"
open "$DEST"
version="$(defaults read "$DEST/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo '?')"
say "Updated: $DEST (version $version), signed with \"$IDENTITY\"."
