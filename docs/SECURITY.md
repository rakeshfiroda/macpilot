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
| Local IPC impersonation | Native messaging host checks the extension origin; host ↔ agent authenticated (Phase 3) |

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
- Command audit: the `command_audit` table exists, but nothing writes to it yet. When it is wired up it records type and outcome only, never payloads (e.g. which app was opened).

**Not end-to-end encrypted.** Command integrity is end to end (signatures); confidentiality relies on TLS.
See ADR 0002 for details and the open items.
