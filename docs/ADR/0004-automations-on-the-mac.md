# ADR 0004: Scenes and schedules are stored on the Mac

Status: accepted (Phase 5 part 1, 2026-12-05)

## Context
The spec sketches database tables for scenes, schedules and automation runs. MacPilot's security
model is that the cloud never authorizes a command on its own: the Mac verifies every command
against a paired phone's key. A schedule stored in Postgres would be a command the cloud can create
or change, and the Mac would run it with nobody's signature on it.

## Decision
- Scene and schedule definitions, and the recent run log, live in a JSON file on the Mac
  (Application Support). They change only through signed commands from a paired phone
  (`automation.saveScene`, `saveSchedule`, `delete*`), checked like any other command.
- Steps are existing typed commands from a fixed list (sound, music, lock, brightness, Remote Access
  Mode, display off, sleep, open/quit app, open http(s) link) plus a wait of 1–30 s (60 s per
  scene). No shell, no force quit, no nested scenes. Sleep and display-off may only be last.
- A scene with a high-risk step (sleep) needs `confirmed: true` from the phone. A schedule that runs
  such a scene must be approved in MacPilot on the Mac; the approval is tied to a digest of the
  steps, trigger and conditions, so any change needs approval again.
- Runs happen on the Mac (at most 2 at once, one per scene, loop guard, cooldown). Progress and the
  last result are published in device state; `automation.cancel` stops a run. Pause, emergency stop
  and going offline stop the engine.
- The phone caches the last list locally to show scenes while the Mac is offline.

## Consequences
- No Supabase tables or migrations for automations; the cloud cannot see or change them.
- Editing needs the Mac online. Schedules keep running while the phone is off or offline.
- Definitions are per Mac and not synced between Macs.
- Clipboard: `clipboard.read` replies are sealed to a one-off phone key (ECDH P-256, HKDF-SHA256,
  AES-256-GCM, context = the phone's public key), so Ably relays only ciphertext for that reply.
  This is one reply, not end-to-end encryption of the system. Clipboard text is never stored or
  audited with its content; reading is off by default and turned on in Mac Settings.
- Clipboard history (`clipboard.history`, 2026-12-06): a second switch, off by default and only
  with reading on, makes the Mac app remember its last 20 copied texts **in memory only** (never
  on disk or in logs), by checking the pasteboard's change count once a second. Items password
  managers mark private are skipped. Cleared when the Mac locks or sleeps, when MacPilot quits and
  when the switch goes off. The phone gets the list only when History is tapped, sealed the same
  way as `clipboard.read`, and forgets it when the sheet closes.
