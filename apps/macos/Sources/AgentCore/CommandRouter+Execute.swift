import AudioKit
import BrowserKit
import Foundation
import ProtocolKit
import SystemKit

extension CommandRouter {
    func execute(_ cmd: VerifiedCommand) async -> RouterOutput {
        await performBounded(id: cmd.envelope.commandId, type: cmd.type, payload: cmd.envelope.payload,
                             controllerId: cmd.envelope.controllerId)
    }

    /// `perform` with the command's time limit from the catalog. Work that is still running when
    /// the limit passes is left to finish on its own; the phone is told the outcome is unknown.
    func performBounded(id: String, type: CommandType, payload: [String: JSONValue], controllerId: String) async -> RouterOutput {
        let ms = CommandCatalog.policies[type]?.timeoutMs ?? 10_000
        let timedOut = RouterOutput(results: [result(id, .failed, error: CommandError(
            code: "TIMED_OUT", message: "Your Mac didn't finish this in time. It may still complete.", retryable: false))])
        return await withTimeout(ms: ms, fallback: timedOut) {
            await self.perform(id: id, type: type, payload: payload, controllerId: controllerId)
        }
    }

    /// Runs one typed command. Called for verified remote commands and for scene steps (which
    /// were validated when the scene was saved and again before it runs).
    func perform(id: String, type: CommandType, payload p: [String: JSONValue], controllerId: String) async -> RouterOutput {
        do {
            switch type {
            // MARK: Audio
            case .audioOutputSetVolume, .audioInputSetVolume:
                let scope: AudioScope = type == .audioOutputSetVolume ? .output : .input
                guard let volume = p["volume"]?.safeIntegerValue else { return invalid(id, "Missing volume.") }
                guard audio.status(scope).volumeSettable else { throw AudioError.volumeNotSettable }
                try audio.setVolume(Int(volume), scope: scope)
                let status = audio.status(scope)
                return await succeed(id, ["volume": .number(Double(status.volume ?? Int(volume)))], changes: audioChanges())

            case .audioOutputMute, .audioOutputUnmute, .audioInputMute, .audioInputUnmute:
                let scope: AudioScope = [.audioOutputMute, .audioOutputUnmute].contains(type) ? .output : .input
                let mute = type == .audioOutputMute || type == .audioInputMute
                guard audio.status(scope).muteSettable else { throw AudioError.muteNotSettable }
                try audio.setMuted(mute, scope: scope)
                return await succeed(id, ["muted": .bool(audio.status(scope).muted ?? mute)], changes: audioChanges())

            case .audioOutputSaveVolume:
                let status = audio.status(.output)
                guard status.hasDevice, let volume = status.volume else { throw AudioError.volumeNotSettable }
                let saved = SavedVolume(volume: volume, muted: status.muted ?? false)
                system.savedVolume.save(saved)
                return RouterOutput(results: [result(id, .succeeded, result: ["volume": .number(Double(saved.volume)), "muted": .bool(saved.muted)])])

            case .audioOutputRestoreVolume:
                guard let saved = system.savedVolume.load() else { throw SystemControlError.nothingSaved }
                guard audio.status(.output).volumeSettable else { throw AudioError.volumeNotSettable }
                // Level first, then mute, so restoring "muted at 40" doesn't blast at 40 for a moment.
                if saved.muted, audio.status(.output).muteSettable { try audio.setMuted(true, scope: .output) }
                try audio.setVolume(saved.volume, scope: .output)
                if !saved.muted, audio.status(.output).muteSettable { try audio.setMuted(false, scope: .output) }
                let status = audio.status(.output)
                return await succeed(id, ["volume": .number(Double(status.volume ?? saved.volume)),
                                          "muted": .bool(status.muted ?? saved.muted)], changes: audioChanges())

            case .systemSetAppearance:
                guard let raw = p["mode"]?.stringValue, let mode = Appearance(rawValue: raw) else { return invalid(id, "Choose dark or light.") }
                guard system.appearance.availability() != .unavailable else { throw SystemControlError.unsupported }
                do {
                    try system.appearance.set(mode)
                } catch let error as SystemControlError {
                    // A refusal changes the capability map (PERMISSION_REQUIRED), so publish it too.
                    var out = RouterOutput(results: [result(id, Self.status(for: error), error: Self.commandError(for: error))])
                    out.state = await publish(appearanceChanges(), now: clock())
                    return out
                }
                return await succeed(id, ["mode": .string(mode.rawValue)], changes: appearanceChanges(expected: mode))

            case .audioOutputSelectDevice, .audioInputSelectDevice:
                let scope: AudioScope = type == .audioOutputSelectDevice ? .output : .input
                guard let uid = p["deviceId"]?.stringValue else { return invalid(id, "Missing device.") }
                try audio.setDefaultDevice(uid, scope: scope)
                return await succeed(id, ["deviceId": .string(audio.status(scope).deviceId ?? uid)], changes: audioChanges())

            // MARK: System
            case .systemGetInfo:
                return RouterOutput(results: [result(id, .succeeded, result: [
                    "model": .string(info.model), "osVersion": .string(info.osVersion),
                    "architecture": .string(info.architecture), "agentVersion": .string(info.agentVersion),
                ])])

            case .stateRequestSnapshot:
                let snap = await state.snapshot(now: clock())
                return RouterOutput(results: [result(id, .succeeded, result: ["revision": .number(Double(snap.revision))])],
                                    state: [snap])

            case .systemSleep:
                // Acknowledge first; the phone shows "Sleeping…" and must not wait for proof (spec 9.1).
                let power = system.power
                return RouterOutput(results: [result(id, .succeeded, result: ["accepted": .bool(true)])],
                                    deferred: {
                                        try? await Task.sleep(nanoseconds: 800_000_000)
                                        try? power.sleepNow()
                                    })

            case .systemLock:
                try system.keys.lockScreen()
                return await succeed(id, ["locked": .bool(true)])

            case .systemKeepAwake:
                guard let enabled = p["enabled"]?.boolValue else { return invalid(id, "Missing enabled.") }
                let now = clock()
                var settings = keepAwake
                settings.enabled = enabled
                if enabled {
                    settings.until = p["durationMinutes"]?.safeIntegerValue.map { now + $0 * 60_000 }
                    if let only = p["onlyWhileCharging"]?.boolValue { settings.onlyWhileCharging = only }
                    if let min = p["minBatteryPercent"]?.safeIntegerValue { settings.minBatteryPercent = Int(min) }
                } else {
                    settings.until = nil
                }
                keepAwake = settings
                onKeepAwakeChange?(settings)
                let changes = powerChanges(now: now)
                return await succeed(id, [
                    "enabled": .bool(keepAwake.enabled),
                    "until": keepAwake.until.map { .number(Double($0)) } ?? .null,
                ], changes: changes)

            // MARK: Display
            case .displaySleep:
                let power = system.power
                return RouterOutput(results: [result(id, .succeeded, result: ["accepted": .bool(true)])],
                                    deferred: {
                                        try? await Task.sleep(nanoseconds: 300_000_000)
                                        try? power.displaySleepNow()
                                    })

            case .displayWake:
                try system.power.displayWakeNow()
                return await succeed(id, ["accepted": .bool(true)])

            case .displayAdjustBrightness:
                guard let direction = p["direction"]?.stringValue else { return invalid(id, "Missing direction.") }
                guard system.keys.hasBuiltInDisplay() else { throw SystemControlError.unsupported }
                try system.keys.stepBrightness(up: direction == "up")
                return await succeed(id, ["direction": .string(direction)])

            // MARK: Apps
            case .appsList:
                let apps = system.apps.installed()
                return RouterOutput(results: [result(id, .succeeded, result: ["apps": .array(apps.map {
                    .object(["bundleId": .string($0.bundleId), "name": .string($0.name)])
                })])])

            case .appsIcon:
                guard let bundleId = p["bundleId"]?.stringValue else { return invalid(id, "Missing app.") }
                guard let png = system.apps.iconPNG(bundleId: bundleId, maxBytes: 17_000) else { throw SystemControlError.appNotFound }
                return RouterOutput(results: [result(id, .succeeded, result: [
                    "bundleId": .string(bundleId), "png": .string(png.base64EncodedString()),
                ])])

            case .appsLaunch:
                guard let bundleId = p["bundleId"]?.stringValue else { return invalid(id, "Missing app.") }
                try await system.apps.launch(bundleId: bundleId)
                return await succeed(id, ["bundleId": .string(bundleId)], changes: StateMapping.apps(system.apps.running()))

            case .appsActivate:
                guard let bundleId = p["bundleId"]?.stringValue else { return invalid(id, "Missing app.") }
                try system.apps.activate(bundleId: bundleId)
                return await succeed(id, ["bundleId": .string(bundleId)], changes: StateMapping.apps(system.apps.running()))

            case .appsQuit:
                guard let bundleId = p["bundleId"]?.stringValue else { return invalid(id, "Missing app.") }
                let requested = try system.apps.quit(bundleId: bundleId)
                return await succeed(id, ["bundleId": .string(bundleId), "requested": .bool(requested)])

            case .appsForceQuit:
                guard let bundleId = p["bundleId"]?.stringValue else { return invalid(id, "Missing app.") }
                let terminated = try system.apps.forceQuit(bundleId: bundleId)
                return await succeed(id, ["bundleId": .string(bundleId), "terminated": .bool(terminated)])

            // MARK: Media and browser (through the Chrome extension)
            case .mediaOpenPlayer:
                if system.browser.status().extensionConnected {
                    let r = try await system.browser.request(op: type.rawValue, params: [:], timeoutMs: Self.browserTimeout(type))
                    return RouterOutput(results: [result(id, .succeeded, result: r)])
                }
                try system.browser.launchChrome(url: URL(string: "https://music.youtube.com/")!)
                return RouterOutput(results: [result(id, .succeeded, result: ["accepted": true])])

            case .mediaPlay, .mediaPause, .mediaToggle, .mediaNext, .mediaPrevious, .mediaSeek, .mediaSetVolume,
                 .mediaSetShuffle, .mediaSetRepeat, .mediaSearch, .mediaPlayTrack, .mediaGetQueue,
                 .mediaPlayCollection, .mediaQueueAdd,
                 .browserListTabs, .browserOpenTab, .browserActivateTab, .browserReloadTab, .browserCloseTabs:
                let r = try await system.browser.request(op: type.rawValue, params: p,
                                                         timeoutMs: Self.browserTimeout(type))
                return RouterOutput(results: [result(id, .succeeded, result: r)])

            case .mediaSleepTimer:
                let now = clock()
                switch p["action"]?.stringValue {
                case "minutes":
                    guard let m = p["minutes"]?.safeIntegerValue, (1 ... 240).contains(m) else {
                        return invalid(id, "Choose 1 to 240 minutes.")
                    }
                    sleepTimer.set(minutes: Int(m), now: now)
                case "endOfTrack":
                    try sleepTimer.setEndOfTrack(session: system.browser.status().session, now: now)
                case "cancel":
                    sleepTimer.cancel()
                default:
                    return invalid(id, "Unknown sleep timer action.")
                }
                scheduleSleepTimer()
                return await succeed(id, sleepTimer.result, changes: ["media.sleepTimer": sleepTimer.state])

            // MARK: Monitoring
            case .monitorSubscribe:
                let now = clock()
                monitorLeases[controllerId] = now + Int64(Self.monitorLeaseSeconds) * 1000
                var output = RouterOutput(results: [result(id, .succeeded, result: ["leaseSeconds": .number(Double(Self.monitorLeaseSeconds))])])
                output.state = await monitorTick()
                return output

            // MARK: Automation, clipboard, links (Phase 5)
            case .automationList, .automationSaveScene, .automationDeleteScene, .automationSaveSchedule,
                 .automationDeleteSchedule, .automationExecute, .automationCancel:
                return try await performAutomation(id: id, type: type, payload: p)

            case .clipboardWrite:
                guard clipboardPolicy.phonesCanSend else { throw ClipboardRefusal.off }
                guard let text = p["text"]?.stringValue else { return invalid(id, "Missing text.") }
                try system.clipboard.writeText(text)
                return RouterOutput(results: [result(id, .succeeded, result: ["characters": .number(Double(text.count))])])

            case .clipboardRead:
                guard clipboardPolicy.phonesCanRead else { throw ClipboardRefusal.off }
                guard let key = p["publicKey"]?.stringValue else { return invalid(id, "Missing key.") }
                switch system.clipboard.readText() {
                case .empty:
                    return RouterOutput(results: [result(id, .succeeded, result: ["empty": true])])
                case .privateItem:
                    throw ClipboardRefusal.privateItem
                case .text(let full):
                    let text = String(full.prefix(Self.clipboardMaxCharacters))
                    // Bound to the phone's one-off key, which is inside this signed command.
                    let sealed = try SealedReply.seal(text, to: key, context: key)
                    return RouterOutput(results: [result(id, .succeeded, result: [
                        "empty": false, "publicKey": .string(sealed.publicKey), "box": .string(sealed.box),
                        "characters": .number(Double(text.count)), "truncated": .bool(text.count < full.count),
                    ])])
                }

            case .clipboardHistory:
                guard clipboardPolicy.historyOn else { throw ClipboardRefusal.off }
                guard let key = p["publicKey"]?.stringValue else { return invalid(id, "Missing key.") }
                let fitted = ClipboardHistoryBuffer.fit(system.clipboardHistory.recent())
                if fitted.items.isEmpty { return RouterOutput(results: [result(id, .succeeded, result: ["count": 0])]) }
                // [{"text","at","cut"}], newest first, sealed to the phone's one-off key like clipboard.read.
                let list: [[String: Any]] = fitted.items.map { ["text": $0.text, "at": $0.at, "cut": $0.cut] }
                let json = String(decoding: try JSONSerialization.data(withJSONObject: list), as: UTF8.self)
                let sealed = try SealedReply.seal(json, to: key, context: key)
                return RouterOutput(results: [result(id, .succeeded, result: [
                    "count": .number(Double(fitted.items.count)), "publicKey": .string(sealed.publicKey),
                    "box": .string(sealed.box), "truncated": .bool(fitted.truncated),
                ])])

            case .systemOpenURL:
                guard let raw = p["url"]?.stringValue, let url = URL(string: raw),
                      let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
                    return invalid(id, "Only http and https links can be opened.")
                }
                try system.urls.open(url)
                return RouterOutput(results: [result(id, .succeeded, result: ["opened": true])])

            case .monitorUnsubscribe:
                monitorLeases[controllerId] = nil
                var output = RouterOutput(results: [result(id, .succeeded, result: ["active": .bool(monitorLive)])])
                output.state = await monitorTick()
                return output
            }
        } catch let error as AudioError {
            return RouterOutput(results: [result(id, Self.status(for: error), error: Self.commandError(for: error))])
        } catch let error as BrowserError {
            return RouterOutput(results: [result(id, Self.status(for: error), error: Self.commandError(for: error))])
        } catch let error as AutomationError {
            return RouterOutput(results: [result(id, .rejected, error: Self.commandError(for: error))])
        } catch let error as ClipboardRefusal {
            return RouterOutput(results: [result(id, error == .off ? .rejected : .failed, error: Self.commandError(for: error))])
        } catch is SleepTimer.Failure {
            return RouterOutput(results: [result(id, .rejected, error: CommandError(
                code: "NOTHING_PLAYING", message: "Nothing is playing in YouTube Music on the Mac.", retryable: false))])
        } catch is SealedReply.Failure {
            return invalid(id, "The phone's key is not valid.")
        } catch let error as SystemControlError {
            return RouterOutput(results: [result(id, Self.status(for: error), error: Self.commandError(for: error))])
        } catch {
            return RouterOutput(results: [result(id, .failed, error: CommandError(
                code: "INTERNAL_ERROR", message: "The command failed on the Mac.", retryable: true))])
        }
    }

    static func status(for error: AudioError) -> CommandStatus {
        switch error {
        case .volumeNotSettable, .muteNotSettable: return .unsupported
        case .unknownDevice: return .rejected
        case .noOutputDevice, .noInputDevice, .coreAudio: return .failed
        }
    }

    static func commandError(for error: AudioError) -> CommandError {
        switch error {
        case .noOutputDevice:
            return CommandError(code: "NO_OUTPUT_DEVICE", message: "This Mac has no audio output device right now.", retryable: true)
        case .noInputDevice:
            return CommandError(code: "NO_INPUT_DEVICE", message: "This Mac has no microphone right now.", retryable: true)
        case .volumeNotSettable:
            return CommandError(code: "VOLUME_NOT_SETTABLE", message: "This device does not allow volume changes.", retryable: false)
        case .muteNotSettable:
            return CommandError(code: "MUTE_NOT_SETTABLE", message: "This device has no mute control.", retryable: false)
        case .unknownDevice:
            return CommandError(code: "UNKNOWN_DEVICE", message: "That audio device is no longer connected.", retryable: false)
        case .coreAudio(let status):
            return CommandError(code: "AUDIO_ERROR", message: "Core Audio error \(status).", retryable: true)
        }
    }

    /// Leaves the phone (which waits timeout + 4 s) time to receive the Mac's answer.
    static func browserTimeout(_ type: CommandType) -> Int {
        max(1000, (CommandCatalog.policies[type]?.timeoutMs ?? 5000) - 500)
    }

    static func status(for error: BrowserError) -> CommandStatus {
        switch error {
        case .chromeNotInstalled: return .unsupported
        case .notConnected, .timeout, .invalidResponse, .remote: return .failed
        }
    }

    static func commandError(for error: BrowserError) -> CommandError {
        switch error {
        case .notConnected:
            return CommandError(code: "EXTENSION_NOT_CONNECTED",
                                message: "The MacPilot Chrome extension is not connected. Open Chrome on the Mac and check the extension.",
                                retryable: true)
        case .chromeNotInstalled:
            return CommandError(code: "CHROME_NOT_INSTALLED", message: "Google Chrome is not installed on this Mac.", retryable: false)
        case .timeout:
            return CommandError(code: "BROWSER_TIMEOUT", message: "Chrome did not answer in time.", retryable: true)
        case .invalidResponse:
            return CommandError(code: "BROWSER_ERROR", message: "Chrome sent an answer MacPilot could not read.", retryable: false)
        case .remote(let code, let message):
            return CommandError(code: code, message: message, retryable: false)
        }
    }

    static func status(for error: SystemControlError) -> CommandStatus {
        switch error {
        case .accessibilityRequired, .automationDenied: return .permissionDenied
        case .unsupported: return .unsupported
        case .nothingSaved: return .rejected
        case .appNotFound, .appNotRunning, .protectedApp: return .rejected
        case .failed: return .failed
        }
    }

    static func commandError(for error: SystemControlError) -> CommandError {
        switch error {
        case .accessibilityRequired:
            return CommandError(code: "PERMISSION_REQUIRED",
                                message: "Allow MacPilot in System Settings › Privacy & Security › Accessibility on the Mac.",
                                retryable: false)
        case .automationDenied:
            return CommandError(code: "PERMISSION_REQUIRED",
                                message: "Allow MacPilot to control System Events in System Settings › Privacy & Security › Automation on the Mac.",
                                retryable: false)
        case .nothingSaved:
            return CommandError(code: "NOTHING_SAVED",
                                message: "No volume has been remembered yet. Add a “Remember the volume” step before this one.",
                                retryable: false)
        case .unsupported:
            return CommandError(code: "UNSUPPORTED", message: "This Mac does not support that.", retryable: false)
        case .appNotFound:
            return CommandError(code: "APP_NOT_FOUND", message: "That app is not installed on this Mac.", retryable: false)
        case .appNotRunning:
            return CommandError(code: "APP_NOT_RUNNING", message: "That app is not running.", retryable: false)
        case .protectedApp:
            return CommandError(code: "PROTECTED_APP", message: "MacPilot does not quit this app remotely.", retryable: false)
        case .failed(let message):
            return CommandError(code: "FAILED", message: String(message.prefix(200)), retryable: true)
        }
    }
}
