# Security overview

Trust boundaries: (1) phone browser, (2) Vercel/Nitro, (3) Supabase, (4) Ably, (5) Mac agent,
(6) Chrome extension + native host. Only (5) can act on the Mac, and it trusts only keys it approved locally.

| Threat | Mitigation |
|---|---|
| Stolen session token | Token alone can't sign commands; needs the non-extractable controller key on that browser |
| Stolen phone (unlocked) | Revoke the controller on the Mac (works offline) or on the web; high-risk commands need confirmation |
| Compromised Ably/Supabase account | Can't forge signatures or add trusted controllers; can drop/delay messages (DoS) and read payloads |
| Replay | commandId + nonce store, ≤60 s TTL, expiry checks, persisted across restarts |
| Malicious payload | JSON Schema per command, size caps, closed allowlist, no shell |
| Cross-account data access | RLS + automated tests (`scripts/test-db.sh`) |
| Channel abuse | Ably tokens scoped per device and role (`capabilityFor`) and short-lived |
| XSS on dashboard | Strict CSP (precompiled validators, no eval), no third-party scripts |
| Local IPC impersonation | Native host accepts only the MacPilot extension origin; the agent accepts only its own signed host binary over a private socket (Phase 3, below) |

## Phase 2 system access
- **Sleep and display sleep** run `/usr/bin/pmset sleepnow` / `displaysleepnow` with fixed arguments
  (no user input reaches the command line). Sleep needs confirmation on the phone; the Mac acknowledges
  first and acts 0.8 s later.
- **Lock screen and brightness** post the system's own key events (Control-Command-Q; the brightness
  keys) and need the Accessibility permission. MacPilot asks for it only from a click on the Mac and
  never reads screen contents or other apps' UI.
- **Apps**: addressed by bundle id only (pattern-checked); no paths or arguments. MacPilot, Finder,
  loginwindow, Dock, SystemUIServer and similar system processes cannot be quit remotely. Force quit
  is high risk and needs confirmation on the phone.
- **Remote Access Mode** holds a `PreventUserIdleSystemSleep` assertion only while enabled, connected,
  not paused, and within the battery/power limits; it expires on its own.
- **Monitoring** samples only while a phone holds a 30 s lease; nothing is stored.
- Command audit: phones report moderate- and high-risk commands to `command_audit` with a signed request (since Phase 4). Only the type and outcome are recorded, never payloads (e.g. which app was opened).

## Phase 3 browser access
- **Path:** phone → Ably → agent → Unix socket → `MacPilotHost` → Chrome native messaging → extension.
  Chrome starts the host only for the extension ID in the host manifest; the host also checks the
  caller origin it is given and exits otherwise.
- **Agent ↔ host socket:** `~/Library/Application Support/MacPilot/browser.sock` in a 0700 folder,
  socket 0600. The agent accepts a peer only if it runs as the same user (`getpeereid`) and its code
  (from the peer's audit token) is the `MacPilotHost` inside the running MacPilot.app with a valid
  signature. One host at a time; frames are length-prefixed JSON capped at 256 KB (1 MB toward Chrome).
- **Allowlists on every hop:** the host forwards only the local message kinds and the 18 ops in
  `contracts/schemas/local-message.schema.json`; the agent re-validates each field and rebuilds the
  media session from known fields only (lengths capped, https artwork only).
- **Extension permissions:** `nativeMessaging`, `tabs`, `alarms`, `scripting`, and host access to
  `https://music.youtube.com/*` only. No cookies permission, no access to other sites' content.
- **YouTube Music:** controlled through its own page (button clicks, search box, the media element).
  The extension does not read cookies, call YouTube endpoints, or run code in the page's JavaScript world.
- **Tabs:** incognito tabs are never listed or changed. Listings carry the title (≤120 characters) and
  host name only, never full URLs. Only http(s) links can be opened; closing tabs needs confirmation
  on the phone.
- **Privacy:** song titles, artists, artwork links, search results and tab titles pass through Ably to
  the phone, like other state. Nothing is stored in Supabase.

## Phase 4 phone app (PWA)
- **Service worker** (`apps/web/server/routes/sw.js.ts`, versioned per build): caches only the app
  shell (`/`), the hashed `/_nuxt/` build files, icons and the manifest. It never handles `/api/*`,
  non-GET requests or other origins (Supabase, Ably), so sessions, tokens, commands and device data
  are never cached by it. Nothing is queued for later: when offline, commands are not sent.
- **Data kept on the phone** (localStorage, per user and Mac): the last known state for offline
  display (device, power, audio, display, what was playing, capabilities; playback is stored as
  paused), dashboard layout and favorites, and a log of the last 100 commands sent from this phone
  (type, status, time, error code and message; never payloads or results). Sign-out removes all of
  it. Appearance and the dismissed install tip are not tied to a user and stay.
- **Account activity log** (`command_audit`): for commands whose policy has `audit: "metadata"`
  (sleep, lock, display off, Remote Access Mode, app launch/quit/force quit, open/close tabs, open
  YouTube Music), the phone reports the outcome to `POST /api/v1/devices/:id/activity`. It needs the
  Supabase session **and** a signature by a controller key paired with that Mac. The server takes the
  risk level from the protocol catalog, stores type, status, times and an error code (no payload),
  ignores repeats of the same command id, and rate-limits each phone. These records are what the
  phones reported, not a record signed by the Mac.

**Not end-to-end encrypted.** Command integrity is end to end (signatures); confidentiality relies on TLS.
See ADR 0002 for details and the open items.
