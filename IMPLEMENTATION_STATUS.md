# Implementation status

Current state (2026-12-07): Phases 0–5 built; the core round trip, Phase 2 controls, music search/play and push are confirmed on the user's devices. See "Audit 2026-12-07" below for what is open.

Legend: ✅ built and tested · 🟡 built, not yet tested end to end · ⏳ pending · ⛔ blocked

## Phase 0: foundation
| Item | Status | Evidence |
|---|---|---|
| Monorepo (pnpm, turbo, prettier) | ✅ | `pnpm install` works |
| JSON Schema contracts (envelope, signed command, result, state, capabilities, API error) | ✅ | `contracts/schemas` |
| Phase 1 command definitions with full policy metadata | ✅ | `contracts/commands/*.json`, validated against `commands.meta.schema.json` at generation |
| Generated TS types, precompiled validators, TS + Swift catalogs | ✅ | `generate --check` |
| ES256 signing, receiver verification pipeline, state-sync reducer | ✅ | 43 Vitest tests, incl. 21 signed-command + 15 state fixtures |
| Supabase schema + RLS | ✅ | `scripts/test-db.sh` on local PostgreSQL 16; the suite was confirmed to fail when RLS is disabled |
| Docs: SECURITY, ADRs | 🟡 | first versions written |
| CI workflow (TS, RLS tests, macOS Swift job, gitleaks, pnpm audit) | ✅ | GitHub Actions run 47168444992 green; macOS runner has Xcode 16.4 / Swift 6.1.2. Moved on 2026-12-04 from a SHA-256 repo (which Vercel and actions/checkout cannot clone) to a standard SHA-1 repo |
| Dependency matrix | ✅ | docs/ADR/0001 |

## Phase 1: vertical slice
| Item | Status |
|---|---|
| Nitro API: health, device enrollment (device-code flow), pairing (Mac-issued code + fingerprint + Mac approval), realtime token (device- or controller-key signed) | ✅ unit + Postgres integration + HTTP tests against the built server |
| Rate limiting (Postgres fixed window), security headers incl. config-aware CSP | ✅ tested |
| Web: email-code sign-in, link Mac, pair phone (non-extractable WebCrypto key in IndexedDB), control screen (volume slider + mute, truthful command status, offline/stale states) | ✅ Playwright on iPhone viewport (Chromium). Realtime itself not exercised: no Ably account yet |
| Client bundle | ✅ measured: initial JS ≈ 77 KB gzip; Ably (modular) ≈ 39 KB gzip loaded only on the control screen |
| PWA manifest + icons | ✅ installable manifest. No service worker yet (Phase 4), so no offline shell |
| Swift agent: ProtocolKit (verifier ported from TS), SecurityKit (Secure Enclave/Keychain device key, local trust store, SQLite replay store), AgentCore (router, state epoch/revision), AudioKit (Core Audio volume/mute + listeners), CloudAPI, TransportKit (Ably device SDK, ably-pubsub-cocoa 2.0.0), menu bar app | ✅ compiles and **26 XCTest tests pass on GitHub's macos-15 runner** (Xcode 26.3 / Swift 6.2.4, required by ably-pubsub-cocoa 2.x), including the shared signed-command, fingerprint and signed-request fixtures. `MacPilot.app` builds and signs ad hoc in CI. Router logic was tested with a fake audio system |
| Build + tests on the user's Mac | ✅ MacBook Air, macOS 14.4, Xcode 15.4 / Swift 5.10: `swift build && swift test` pass, `MacPilot.app` builds and the menu bar icon appears (reported by the user, 2026-12-04). That was with ably-cocoa 1.2.62. Since the move to ably-pubsub-cocoa 2.0 (needs Xcode 26, so macOS 15.6+), this Mac (macOS 14.4) can no longer build the agent; it runs the ad hoc signed `MacPilot.app` built by CI (artifact `MacPilot-app`) |
| Core Audio on real hardware (read + listeners) | ✅ on the user's MacBook Air: menu shows the MacBook speakers; volume keys and mute update the % and icon live (reported by the user, 2026-12-04). Setting volume/mute via a remote command is still untested on hardware |
| Menu bar UI, linking, pairing approval, Ably connection | ✅ used by the user end to end (2026-12-04) |
| Live services | ✅ deployed at mac-pilot-iota.vercel.app; Supabase sign-in, Mac linking and phone pairing worked on the user's devices (2026-12-04) |
| Realtime connection | 🟡 Ably refused ably-cocoa 1.2.62 with error 40168 (the account is billed by monthly active users and needs SDKs that declare a device/server side). Web moved to `@ably/pubsub-device` 3.3.0 / `@ably/pubsub-server` 3.3.0, Mac to ably-pubsub-cocoa 2.0.0. ✅ Both connect: the CI-built Mac app and the phone show Connected (user, 2026-12-04) |
| Live round trip iPhone ↔ Mac (Phase 1 acceptance) | ✅ on the user's iPhone + MacBook Air (2026-12-04): the phone slider changes the real Mac volume, Mac volume keys update the phone, mute and unmute from the phone work, and it works with the phone on mobile data |

## Phase 2: core system controls
| Item | Status |
|---|---|
| Contracts: 18 new typed commands (audio output/input devices, mic level and mute, sleep, lock, Remote Access Mode, display sleep, brightness, apps list/icon/launch/activate/quit/force quit, monitoring leases) and the Phase 2 state (power, battery, monitor, apps, permissions) | ✅ generated TS + Swift; 46 protocol tests; `contracts:check` |
| Mac: SystemKit (IOPS battery, IOPM idle-sleep assertion, `pmset sleepnow`/`displaysleepnow` with fixed arguments, CGEvent lock shortcut and brightness keys behind Accessibility, CPU/memory/disk sampling, NSWorkspace apps with a protected-app list), KeepAwakePolicy, router handlers, monitoring leases (sampling only while a phone holds a 30 s lease) | ✅ compiles; Swift tests with fakes pass on CI (Xcode 26) |
| Mac UI: redesigned menu (status glyph, battery, audio, Remote Access Mode, pairing, safety, Accessibility banner, last remote action) and a Settings window (General, Remote Access, Permissions, Phones) | ✅ compiles on CI and used on the user's Mac |
| Web: device screens with bottom tabs (Control, Apps, Monitor, More), Control Centre tiles, pointer-capture sliders, bottom-sheet confirmations (sleep, force quit), audio device pickers, app list with lazily fetched icons, live monitor with bounded sparklines and lease renewal only while visible | ✅ typecheck, 37 unit tests, Playwright offline flow; connected screens checked visually with a fake session |
| Media and Automations tabs | Media: Phase 3 (below). Automations: ⏳ Phase 5 |
| Device test on the user's MacBook Air M1 + iPhone (2026-12-04) | ✅ the user reported that everything on the checklist works: output/input device switching, mic level and mute, brightness up/down, lock, display off, Remote Access Mode, apps list, icons, open and quit, live monitor. The first build reported no built-in display, so the Brightness card was hidden; fixed by detecting displays on the main thread (commit 77a56b9). Sleep was optional; it was not reported separately |

## Phase 3: Chrome and YouTube Music: ✅ accepted on device (2026-12-05)
| Item | Status |
|---|---|
| Contracts: 18 commands (`media.*` play/pause/toggle/next/previous/seek/volume/shuffle/repeat/search/playTrack/getQueue/openPlayer, `browser.*` listTabs/openTab/activateTab/reloadTab/closeTabs), `media.session` and `browser` state, local IPC message schema | ✅ generated TS + Swift; 48 protocol tests |
| Mac: `MacPilotHost` native messaging host (only the MacPilot extension origin), Unix socket link to the agent (0700 folder, 0600 socket, same-uid and code-signature check of the host), BrowserBridge, Chrome detection, Settings › Chrome (install/remove the host manifest, show the bundled extension) | ✅ compiles; 50 Swift tests pass on CI (Xcode 26); CI checks the bundle and that the host refuses other callers. ✅ runs on the user's Mac: host installed, extension connected |
| Chrome extension (WXT, MV3, vanilla TS): background coordinator, YouTube Music adapter (page controls + Media Session, search box, result/queue scraping), tabs (no incognito, host only, http(s) only for opening), popup diagnostics | ✅ typecheck, unit tests on models of the classic and new YouTube Music layouts and fake Chrome APIs. ✅ on the real page (extension 0.3.2): search and play confirmed |
| Web: Media tab (artwork, progress interpolated from the Mac's timestamp, seek, transport, repeat, Mac volume, search, up next, setup states) and Chrome tabs on the Apps tab (switch, reload, multi-select close with confirmation, open link); results checked against their schemas | ✅ typecheck, unit tests, build. ⏳ device test |
| Shuffle and player volume | ❌ reported unsupported (YouTube Music's shuffle is not a readable toggle; player volume is not reachable from a content script). The phone uses the Mac's system volume |
| Acceptance: search a song on the iPhone and start playback on the Mac, with nothing streamed to the phone | ✅ passed on the user's iPhone and MacBook Air (2026-12-05, extension 0.3.2). The phone has no audio element, so nothing plays there |
| Device test 1 (2026-12-05, user's MacBook Air + Chrome) | ✅ Chrome integration and the extension connect: popup shows helper Connected and Mac app Running. ❌ YouTube Music page "not recognised": no selector matched, not even the player bar. Likely cause: the page renders inside shadow roots. Extension 0.3.1 searches shadow roots (open, and closed via `chrome.dom`) and the Page check reports page structure; ⏳ retest |
| Device test 2 (2026-12-05, extension 0.3.1) | ❌ Still not recognised. The Page check showed the real cause: YouTube Music no longer has `ytmusic-player-bar`; it uses `ytmusic-wiz-player-controls` and `ytmusic-track-info` (only 2 shadow roots). Extension 0.3.2 finds the new controls by their accessible labels (old selectors kept first), needs only the video and search box to be usable, falls back to the media element for play/pause, names any unrecognised buttons on the phone, derives search rows from song links, and the Page check outlines the player's structure (no song text). Covered by tests on a model of the new layout |
| Device test 3 (2026-12-05, extension 0.3.2) | ✅ The user reported that it works: a song searched on the iPhone played on the Mac. Transport, seek, repeat, queue and the Chrome tab controls are built and unit-tested but were not reported individually; ⏳ not yet confirmed on device |

## Phase 4: complete PWA experience
| Item | Status |
|---|---|
| Home Screen app: service worker (offline shell, versioned caches, never `/api`), update bar ("A new version is ready · Reload"), install card (Install button where the browser offers one, Share › Add to Home Screen steps on iPhone), theme-color per appearance, mobile fixes (16 px inputs, no tap flash/pull-to-refresh fights, touch-action) | ✅ e2e: worker registers, caches shell + build files and no API; `sw.js` served no-cache. ⏳ install and offline launch on the user's iPhone |
| Offline state: last known Mac state kept per user and Mac, shown with "Showing last known values from …"; app-wide "No internet connection" notice; controls stay disabled until the Mac is live | ✅ unit + e2e (offline notice). ⏳ device test |
| Dashboard: widgets (Favorites, Now Playing, Sound, Mac Actions, Brightness, Microphone, Battery), Customize sheet (show/hide, reorder), "Hide unsupported controls" (by the Mac's capabilities), two columns on tablets/desktops | ✅ unit + e2e (hide, reorder, kept after reload). ⏳ device test |
| Favorites: one-tap actions (lock, display off, play/pause, next, Remote Access 1 h, mute, YouTube Music) and up to 8 starred apps from the Apps tab | ✅ typecheck, unit (labels/capabilities). ⏳ device test |
| Settings tab (replaces More): this Mac, Control tab options, command history, appearance (Dark/Light/System), connection diagnostics, this phone, install, account and sign-out | ✅ e2e (appearance kept after reload). ⏳ device test |
| Command history: "This phone" (last 100, kept on the phone) and "All phones" (audited commands in `command_audit`, reported by phones with a signed request) | ✅ unit + API tests (auth, signature, other users, unknown types, stale times, idempotency, no payload stored). ⏳ device test |
| Web Push notifications | Built later, in Phase 5 part 2 (below) |

## Speed (2026-12-05, after "commands feel delayed")
Causes found by reading the code (not yet measured on the user's devices): macOS App Nap on the
windowless agent, three stacked delays (250 + 150 + 250 ms) before a YouTube Music change reached the
phone, and controls that waited for the Mac before reacting.
| Change | Status |
|---|---|
| Agent holds a `userInitiatedAllowingIdleSystemSleep` activity while connected and not paused, so it is not App Napped (idle sleep still allowed) | ✅ builds in CI. ⏳ device test |
| Extension reports page changes at once (then once more after 150 ms); coordinator and agent publish the first change at once and coalesce bursts (100 ms / 150 ms); page polling step 50 ms | ✅ extension unit tests (burst test added). ⏳ device test |
| Play/pause and mute show the requested state at once with a pending ring (after 120 ms) until the Mac's state catches up; failures revert | ✅ typecheck, e2e. ⏳ device test |
| Mac response time measured per command on the phone: Settings › Connection "Mac response" (median of the last 10) and per entry in Activity | ✅ unit tests. ⏳ real numbers from the user's devices |

## Phone UI redesign (2026-12-05, from the approved mockups; web only)
| Area | What changed | Status |
|---|---|---|
| Shared | Large titles, segmented controls, confirm sheets, swipe-down sheets (follow the finger, flick or 30% to close), rows with icon squares, higher-contrast grey text | ✅ typecheck, lint, e2e. ⏳ device test |
| Music | Tab renamed Music; setup checklist; search with recent searches (this phone, last 10); "Starting…" on the tapped song; Now Playing card; Up Next; full-screen player (blurred artwork, seek, volume, repeat, output, queue); mini player on other tabs | ✅ unit (checklist, recent searches), e2e renders. ⏳ device test with music playing (needs the Mac; not reachable in CI) |
| Control | Device name + live status title, Customize in the header; tinted Now Playing card; 2-column tiles (on = filled, pending = "Sending…"); favorites share play/pause and mute state with the player; drag-to-reorder by the grip (arrow keys too); Sleep confirm sheet | ✅ e2e (keyboard reorder, hide, persisted). ⏳ touch drag on device |
| Apps | Open / All apps; 4-column icon grid with front-most dot and favorite badge; tap = bring to front, hold = actions (front, favorite, quit, force quit with confirms) | ✅ e2e switch. ⏳ long press on device |
| Monitor | CPU and memory cards, battery / disk / temperature tiles; new CPU page (2-minute chart, tap or drag to read a point, average and peak) and Power page (battery ring, time only from the Mac's estimate, Remote Access Mode with duration, only-while-charging and stop-below) | ✅ unit (battery text, stats), e2e renders. ⏳ device test |
| Settings | Grouped rows with icons, inline appearance switch, sign-out confirm; new Connection page (typical answer time, last 10 answers with slow ones marked, diagnostics); Activity grouped by day with icons and ms | ✅ unit (icons for every command, day grouping, slow rule), e2e |
| Start | Login: six code boxes over one real one-time-code input (paste/autofill, auto-submit), resend timer; My Macs: online state and last known battery / volume / Remote Access from this phone's cache; Pairing: real fingerprint in groups | ✅ e2e (code fill signs in, wrong code, resend disabled), unit (fingerprint groups) |
| All tabs | No horizontal scrolling at the iPhone 15 width | ✅ e2e check on every tab |

## Motion pass and volume fix (2026-12-05, after "slider jumps back")
| Change | Status |
|---|---|
| Volume slider no longer jumps back: the value you set is held until the Mac confirms it (earlier commands finishing mid-drag can no longer release it; 3 s safety net; failures glide back with the error) | ✅ unit tests (HeldValue). ✅ device test on the user's iPhone (2026-12-05): "slider works smoothly now, no jump back" |
| Slider on an interruptible spring (follows the finger 1:1, glides from where it is for taps, keys and the Mac's own volume keys), grows while held, rubber-bands past 0/100, level icon | ✅ unit tests (spring). ✅ device: confirmed smooth on the user's iPhone (2026-12-05) |
| Press feedback now shows on iPhone (iOS needs a touchstart listener for :active); text buttons dim, rows highlight | ✅ build. ⏳ device |
| Tabs cross-fade without the old wait; sub-pages push/pop; tab icon pop; segmented thumb slides; switches stretch; tile icons/labels cross-fade; numbers glide; live charts scroll; notices slide open/closed; sheet swipe hands its speed to a spring; artwork flies between mini player and player; theme change cross-fades | ✅ typecheck, e2e (every tab renders, no overflow). ⏳ device feel |
| Mic mute: Mic tile in the Control tab's Mac section and a "Mute Mic" favorite (added once to existing layouts), sharing state with the Microphone card | ✅ unit (favorite, prefs), e2e (disabled while offline). ⏳ device test |

## Phase 5 part 1: scenes, schedules, clipboard (2026-12-05; ADR 0004)
| Feature | Status |
|---|---|
| Contracts: `automation.*`, `clipboard.write/read`, `system.openURL`, state `automation` | ✅ generated, protocol tests |
| Scenes on the Mac: store, step allowlist, sleep last, confirmation for high risk, runner with wait/continue-on-error/cancel, at most 2 runs | ✅ Swift unit tests in CI (see CI run). ⏳ device |
| Schedules: time of day (days or one date, DST-safe), battery below, charger, app opened/quit, wake; conditions; missed → skip or run on wake; cooldown; loop guard; Mac approval for sleep schedules | ✅ Swift unit tests in CI. ⏳ device |
| Mac Settings: Automations tab (approve, on/off, recent runs) and Clipboard tab; menu shows schedules waiting for approval | ✅ builds in CI. ⏳ device |
| Clipboard: send text / open a link on the Mac; read the Mac's clipboard (off by default, refuses password-manager items, reply sealed to the phone) | ✅ unit tests (TS and Swift, shared fixture). ⏳ device |
| Phone: Scenes and Clipboard widgets, Automations page, scene editor (templates, drag reorder, step settings), schedule editor | ✅ unit, e2e (renders offline, no overflow). ⏳ device |
| Clipboard history (Mac memory only, off by default, sealed to the phone); phone card redesign: every button answers (setup steps when off), History sheet | ✅ unit (TS), e2e (offline). ✅ Swift on the user's Mac (2026-12-06, Xcode 15.4): all targets compile and all 71 Swift tests pass, incl. both clipboard-history tests. This was checked with the Ably transport stubbed, because ably-pubsub-cocoa 2.0 needs Xcode 26, and with two older-compiler tweaks to temporary copies only. ⏳ App bundle: needs Xcode 26 (CI, blocked by GitHub billing; or macOS 15.6+ on the Mac). ⏳ device |
| Scenes pinned first on Control as a row of one-tap buttons (progress in the button) | ✅ unit, e2e. ⏳ device |
| Not in part 1: notifications (web push), developer actions | ⏳ part 2 |

## In-app updates (2026-12-06)
| Item | Status |
|---|---|
| CI publishes each fully green push to main as release `mac-latest` (MacPilot.zip, then MacPilot.json: commit, build, SHA-256, size); Info.plist stamped with `MacPilotCommit`, run number and update URL | ⏳ first publish on merge |
| Mac: "Update and Restart" (menu card + Settings › General › Updates): checks on launch, every 6 h and on menu open; downloads, checks size + SHA-256, bundle id and commit; signs with the user's certificate; refuses a signer change; old app to the Trash; relaunch after exit | ✅ CI build/tests · ✅ in-app update to build 98 on the user's Mac (2026-12-06; installed and running) |
| Limits: works while the repo is public (release downloads need no login); not notarized; the first update from an ad hoc build asks for permissions once more | documented |

## Phase 5 part 2: push notifications (2026-12-06)
Kinds chosen by the user: automations (scene or schedule finished or failed — runs started from the phone notify too since 2026-12-06, except ones the phone cancelled; schedule needs approval), low battery (below 40% by default), security (pairing approved/rejected, refused commands). Mac offline and developer actions: not built.
| Item | Status |
|---|---|
| `push_subscriptions` table: own rows only (RLS), no notification content stored; gone subscriptions and 10 failures in a row removed | ✅ RLS tests (`scripts/test-db.sh`) |
| Server words every notification from typed Mac events (device-signed `POST /devices/<id>/notify`); push-service allowlist; 30/h per Mac and 6/h per tag; test send 5 per 10 min | ✅ unit + API tests |
| Mac event shapes shared via `contracts/fixtures/push-events.json` (Swift produces, server accepts) | ✅ TS and Swift (CI) |
| Mac: run results, approval reminders (once per 12 h per schedule), low battery (fires once, re-arms on power or +5%; threshold in Settings › Power), refusals for bad signature / replay / untrusted phone (one report per 10 min with a count; expired commands left out) | ✅ Swift tests (CI) · ⏳ device |
| Phone: service worker shows pushes and opens same-origin paths only; Settings › Notifications: on/off from a tap, kinds, test, Home Screen guidance on iPhone Safari; removed on sign-out | ✅ e2e (subscription faked: headless Chromium has no push service) · ⏳ device |
| Needs from the user: VAPID keys in Vercel, the migration applied | ✅ done by the user (2026-12-06) |
| Device test (2026-12-06): Home Screen app signed in with the project's 8-digit email code (fixed the same day: the code screen accepts 6–10 digits), paired, **test notification received on the iPhone** | ✅ |
| Tapping the notification opened MacPilot (2026-12-06) | ✅ device |
| Mac-sent automation notification: a scene run from the phone (wait 5 s, volume 50%) with the app closed → "“Scene” ran" received on the iPhone (2026-12-06, Mac build 98) | ✅ device |
| Fixed the same day from device testing: editing a saved scene was always refused (extra `updatedAt` field); drag handles on iPhone; schedule "In N min" shortcuts added | ✅ CI · ⏳ drag on device |
| Not yet seen on device: low-battery, refused-command and approval-reminder notifications | ⏳ |

## Game Mode (2026-12-06, user request)
Two ordinary scenes, added with one tap from Control › Scenes (or Automations › Scenes) after a sheet that lists every step. **Game Mode:** quit Google Chrome, Claude and Visual Studio Code (normal Quit; an app with unsaved work may stay open to ask), open Steam, unmute, volume 90%. **Game Mode Off:** quit Steam, open Chrome, Claude and VS Code, volume 50% (the earlier level is not remembered). Both can be edited, scheduled and stopped like any scene and notify when they finish.
| Item | Status |
|---|---|
| Presets pass the Mac's payload schema and scene rules; offered until a scene named "Game Mode" exists; also listed as editor templates | ✅ unit + e2e |
| `gamepad` scene icon (contract enum); a Mac app from before it refuses the icon, so the phone retries the same scenes with the bolt icon | ✅ unit · ⏳ device |
| Mac: inside a scene, quitting an app that is already closed counts as done (a direct Quit from the phone still says "not running") | ✅ Swift test (CI) · ⏳ device |
| External-monitor brightness at 100% (asked for): **not built**, see Known limitations | — |
| Device test: Add Game Mode, run it, run Game Mode Off | ⏳ |

## Audit 2026-12-07 (read-only review of the whole repository, then features chosen by the user)
Confirmed findings:
- **Removing a phone on the Mac never reaches the server.** The Mac refuses that phone's commands, but the phone can still get realtime tokens (it can read the Mac's state and presence) and notifications. There's no phone list or Remove button on the phone. **Open: not selected (deferred).**
- **Link/pair code attempt limit isn't enforced** (`failed_attempts` is never incremented; per-user and per-IP rate limits still apply). **Open: deferred.**
- **No general command time limit on the Mac, and quitting didn't leave presence.** Selected, batch 1.
- **A 2 s timer ran even with clipboard history off, and the Chrome helper retried every 3 s without back-off.** Selected, batch 1.
- **The CSP allowed `unsafe-inline` scripts.** Selected, batch 2.
- **The Mac doesn't read the catalog's `capability`/`confirmation` fields.** Unsupported hardware still fails with UNSUPPORTED, every command needs a paired phone's signature, and confirmation happens on the phone. Low risk; no change.

| Feature (user's catalogue) | Approval | Status |
|---|---|---|
| Mac command timeouts + clean quit (CMD-009, MAC-016) | APPROVED | built + tested (CI), on main; ⏳ device check |
| Trim background work, stale docs, unused `qrcode` (PERF-014) | APPROVED | built + tested (CI), on main |
| CSP without inline-script allowance (SEC-018) | APPROVED | built + tested (unit + e2e), on main; ⏳ Safari check |
| Restore previous volume (AUD-007), Dark/Light mode (DSP-010), battery health + top apps (MON-010/011/024), charging complete (PUSH-006), low storage / high CPU (ALERT-002/003) | APPROVED | built + tested (Swift CI, unit, e2e), on main; ⏳ device check (Dark Mode needs one more update after the first, for the Automation entitlement) |
| Artists/albums/playlists search (YTM-002..004), Play next / Add to queue (QUE-004/005), music sleep timer (MED-020) | APPROVED | built + tested (extension DOM fixtures, Swift CI, unit, e2e); extension 0.4.0; ⏳ device check on the real YouTube Music page |
| Server-side phone removal + phone list (PAIR-010/011, SEC-011) | DEFERRED | open |
| Code attempt limit (PAIR-015) | DEFERRED | open |
| Restart / Shut down (PWR-004/005), shuffle (MED-018), Mac offline notification (PUSH-004) | DEFERRED | not built |
| Everything else in the catalogue (developer tools, remote desktop/input, files, AI, OAuth, passkeys, distribution signing) | NOT_REVIEWED | not built |

## Screen On, and an old MacPilot copy (2026-12-21)
The user's menu screenshot showed "Error 40168" in a menu from the Phase 1 app (ably-cocoa 1.x, which Ably refuses on this account), running beside the current app. The old copy can't take commands; it most likely starts at login from its build folder.

| Item | Status |
|---|---|
| Mac menu warns when another copy of MacPilot is running (path, Quit It, Show in Finder) | ✅ Swift test (CI) · ⏳ device |
| `display.wake` (Screen On): public `IOPMAssertionDeclareUserActivity`, like touching a key; shows the lock screen if the Mac locked | ✅ Swift test (CI) · ⏳ device |
| `display.asleep` state from the Mac's screens sleep/wake notifications; the phone's Display tile switches to Screen On while the screen is off (both tiles on older Macs) | ✅ Swift test, unit, e2e · ⏳ device |
| Screen On favorite (not auto-added) and scene step | ✅ unit |

## Known limitations / decisions
- Brightness of third-party external monitors is not offered (asked for in Game Mode, 2026-12-06). It needs DDC/CI through private macOS APIs, which this project does not use. MacPilot's brightness control covers the built-in display only.
- Each command has a time limit on the Mac (its catalog `timeoutMs`); past it the phone is told the result is unknown (`TIMED_OUT`), and work already started may still finish.
- CI builds are ad hoc signed, so installing one by hand makes macOS ask again for Keychain and Accessibility access. Fix (2026-12-06): `apps/macos/scripts/update-mac-app.sh` downloads the latest successful CI build and re-signs it with a self-signed "MacPilot Local" code-signing certificate kept in the user's login keychain. The designated requirement then becomes `identifier "dev.macpilot.agent" and certificate leaf = …`, which stays the same across updates. It quits the app, moves the old copy to the Trash and opens the new one. ✅ Trial signing of the CI build verified on the user's Mac. ⏳ The first real update (the permissions are granted once more for the certificate-signed app, then should persist). `build-mac-app.sh` signs with `MACPILOT_SIGN_IDENTITY` when set.
- QR scanning happens with the iPhone camera, which opens the pairing URL. There is no in-app scanner yet, so in the installed app the code is typed.
- Supabase sessions are stored in localStorage (as supabase-js does). Commands also need the
  non-extractable controller key, so a stolen session token alone cannot control a Mac.
- CSP: inline scripts are allowed only by their SHA-256 hash, computed for each page as it is served (`server/plugins/csp.ts`; the repair page has its own). There is no `'unsafe-inline'` for scripts (since 2026-12-07); styles still allow inline (Vue's inline styles can't run code).
- Dashboard layout, favorites and the phone's command list are stored on each phone, not synced between phones.
- The account activity log is written by the phones from what they saw; the Mac does not sign these records.
- Signing/notarization/Sparkle require an Apple Developer ID (not available yet).
- Command authenticity is enforced with ES256 signatures; transport confidentiality relies on TLS to Ably.
  The system is **not** end-to-end encrypted.

- Lock Screen and Brightness post the same key events as the keyboard (no public API on Apple Silicon); they need the Accessibility permission, which the user grants on the Mac.
- Scenes and schedules are stored on the Mac, not in Supabase (ADR 0004). Editing needs the Mac online; a sleeping Mac runs nothing until it wakes.
- MacPilot cannot wake a sleeping Mac. Remote Access Mode only prevents idle sleep; closing the lid still sleeps the Mac.

- YouTube Music is driven through its own page (clicks and the search box), not an API. If YouTube changes the page, the extension reports `incompatible` and the selectors in `apps/extension/lib/ytm/selectors.ts` need an update.
- Chrome may block playback that does not follow a click on the Mac (autoplay policy). MacPilot reports `AUTOPLAY_BLOCKED` instead of claiming playback started.
- Albums, artists and playlists (extension 0.4.0) are recognised from the result's link (`browse/MPRE…`, `channel/UC…`, `playlist?list=…`). The filter chips and Play next / Add to queue are found by their **English** labels; another YouTube Music language gets a clear `LANGUAGE_UNSUPPORTED` error. If a result is no longer on screen, its page is opened on the Mac (`navigating`) and the phone says to tap again if it doesn't start. Play next / Add to queue reports "Sent to YouTube Music" when the queue can't be read back to confirm it. None of this has been checked on the real page yet; the selectors were written from the page's known structure.
- The music sleep timer runs on the Mac in memory: it works with the phone closed, and quitting MacPilot clears it. "End of this song" pauses when the next song starts, so up to about a second of it may play.

## Manual verification still required
- Phase 5 part 1 on the user's Mac and iPhone: run a scene, a time schedule, a battery or app trigger, Mac approval of a sleep schedule, clipboard send and read.
- Phase 3 controls beyond search and play (confirmed): transport, seek, repeat, queue, Chrome tabs.
- Phase 4 on the user's iPhone: install to Home Screen, launch without a connection, update prompt after a deploy, Customize, favorites, Settings, command history, light appearance.
