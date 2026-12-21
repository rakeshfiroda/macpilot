import AudioKit
import BrowserKit
import Foundation
import ProtocolKit
import SystemKit

/// Everything the capability map depends on.
public struct CapabilityInputs: Equatable, Sendable {
    public var output: AudioEndpointStatus
    public var input: AudioEndpointStatus
    public var accessibility: Bool
    public var hasBuiltInDisplay: Bool
    public var paused: Bool
    public var browser: BrowserStatus
    public var clipboard: ClipboardPolicy
    public var appearance: AppearanceAvailability

    public init(output: AudioEndpointStatus, input: AudioEndpointStatus, accessibility: Bool,
                hasBuiltInDisplay: Bool, paused: Bool,
                browser: BrowserStatus = BrowserStatus(chromeInstalled: false, chromeRunning: false, extensionConnected: false),
                clipboard: ClipboardPolicy = ClipboardPolicy(),
                appearance: AppearanceAvailability = .unavailable) {
        self.appearance = appearance
        self.browser = browser
        self.clipboard = clipboard
        self.output = output
        self.input = input
        self.accessibility = accessibility
        self.hasBuiltInDisplay = hasBuiltInDisplay
        self.paused = paused
    }
}

/// Maps local observations onto the published DeviceState paths and capability map.
/// Objects that change together (battery, memory, device lists) are published as one value at
/// one path, so a patch never leaves a half-updated object on the phone.
public enum StateMapping {
    private static func int(_ v: Int?) -> JSONValue { v.map { .number(Double($0)) } ?? .null }
    private static func str(_ v: String?) -> JSONValue { v.map { .string($0) } ?? .null }
    private static func bool(_ v: Bool?) -> JSONValue { v.map { .bool($0) } ?? .null }

    private static func devices(_ list: [AudioDevice]) -> JSONValue {
        .array(list.map { .object(["id": .string($0.id), "name": .string($0.name)]) })
    }

    public static func audio(_ s: AudioEndpointStatus, scope: AudioScope = .output, devices list: [AudioDevice]? = nil) -> [String: JSONValue] {
        let p = scope == .output ? "audio.output" : "audio.input"
        var out: [String: JSONValue] = [
            "\(p).deviceId": str(s.deviceId),
            "\(p).deviceName": str(s.deviceName),
            "\(p).volume": int(s.volume),
            "\(p).muted": bool(s.muted),
        ]
        if let list { out["\(p).devices"] = devices(list) }
        return out
    }

    public static func device(_ info: SystemInfo) -> [String: JSONValue] {
        [
            "device.name": .string(info.name),
            "device.model": .string(info.model),
            "device.osVersion": .string(info.osVersion),
            "device.architecture": .string(info.architecture),
            "device.agentVersion": .string(info.agentVersion),
        ]
    }

    public static func connection(paused: Bool) -> [String: JSONValue] {
        ["connection.remoteAccessPaused": .bool(paused)]
    }

    public static func power(battery: BatteryStatus?, thermal: ThermalLevel, keepAwake: KeepAwakeDecision) -> [String: JSONValue] {
        let batteryValue: JSONValue = battery.map {
            .object([
                "percent": .number(Double($0.percent)),
                "charging": .bool($0.charging),
                "pluggedIn": .bool($0.pluggedIn),
                "minutesRemaining": int($0.minutesRemaining),
                "healthPercent": int($0.healthPercent),
                "cycleCount": int($0.cycleCount),
            ])
        } ?? .null
        let s = keepAwake.settings
        return [
            "power.battery": batteryValue,
            "power.thermalState": .string(thermal.rawValue),
            "power.keepAwake": .object([
                "enabled": .bool(s.enabled),
                "active": .bool(keepAwake.active),
                "until": s.until.map { .number(Double($0)) } ?? .null,
                "onlyWhileCharging": .bool(s.onlyWhileCharging),
                "minBatteryPercent": int(s.minBatteryPercent),
                "reason": str(keepAwake.reason?.rawValue),
            ]),
        ]
    }

    public static func monitor(_ m: MonitorSample?, live: Bool, at: Int64) -> [String: JSONValue] {
        guard let m else { return ["monitor.live": .bool(live)] }
        var out: [String: JSONValue] = [
            "monitor.live": .bool(live),
            "monitor.sampledAt": .number(Double(at)),
            "monitor.cpuPercent": int(m.cpuPercent),
            "monitor.memory": .object([
                "usedBytes": .number(Double(m.memoryUsedBytes)),
                "totalBytes": .number(Double(m.memoryTotalBytes)),
                "pressure": .string(m.memoryPressure),
            ]),
            "monitor.uptimeSeconds": .number(Double(m.uptimeSeconds)),
            "monitor.topApps": .array(m.topApps.prefix(5).map {
                .object([
                    "name": .string(String($0.name.unicodeScalars.prefix(120))),
                    "cpuPercent": .number(min(100, max(0, $0.cpuPercent))),
                    "memoryBytes": .number(Double($0.memoryBytes)),
                ])
            }),
        ]
        if let free = m.diskFreeBytes, let total = m.diskTotalBytes {
            out["monitor.disk"] = .object(["freeBytes": .number(Double(free)), "totalBytes": .number(Double(total))])
        }
        return out
    }

    public static func apps(_ running: [RunningApp]) -> [String: JSONValue] {
        ["apps.running": .array(running.map {
            .object(["bundleId": .string($0.bundleId), "name": .string($0.name), "active": .bool($0.active)])
        })]
    }

    public static func environment(accessibility: Bool, hasBuiltInDisplay: Bool) -> [String: JSONValue] {
        ["permissions.accessibility": .bool(accessibility), "display.hasBuiltIn": .bool(hasBuiltInDisplay)]
    }

    // MARK: - Browser and media

    private static func text(_ v: JSONValue?, max: Int) -> JSONValue {
        guard let s = v?.stringValue else { return .null }
        return .string(String(s.unicodeScalars.prefix(max)))
    }

    private static func seconds(_ v: JSONValue?) -> JSONValue {
        guard case .number(let n)? = v, n.isFinite, n >= 0, n <= 864_000 else { return .null }
        return .number((n * 10).rounded() / 10)
    }

    /// Rebuilds the extension's now-playing report from known fields only, with the same limits
    /// as the device-state schema. Page text is untrusted: nothing else passes through.
    public static func mediaSession(_ b: BrowserStatus) -> JSONValue {
        if !b.chromeRunning { return ["status": "chrome_not_running"] }
        if !b.extensionConnected { return ["status": "no_extension"] }
        guard let s = b.session, let status = s["status"]?.stringValue,
              ["no_player", "signed_out", "incompatible", "ready"].contains(status) else { return ["status": "no_player"] }
        var out: [String: JSONValue] = ["status": .string(status), "message": text(s["message"], max: 300)]
        out["provider"] = s["provider"] == "youtube_music" ? "youtube_music" : .null
        if let tab = s["tabId"]?.safeIntegerValue, tab >= 0 { out["tabId"] = .number(Double(tab)) }
        guard status == "ready" else { return .object(out) }
        out["title"] = text(s["title"], max: 300)
        out["artist"] = text(s["artist"], max: 300)
        out["album"] = text(s["album"], max: 300)
        if let art = s["artworkUrl"]?.stringValue, art.hasPrefix("https://"), art.unicodeScalars.count <= 1024 {
            out["artworkUrl"] = .string(art)
        } else {
            out["artworkUrl"] = .null
        }
        out["playing"] = .bool(s["playing"]?.boolValue ?? false)
        out["positionSeconds"] = seconds(s["positionSeconds"])
        out["durationSeconds"] = seconds(s["durationSeconds"])
        if let at = s["positionAt"]?.safeIntegerValue, at >= 0 { out["positionAt"] = .number(Double(at)) } else { out["positionAt"] = .null }
        if let v = s["volume"]?.safeIntegerValue, (0 ... 100).contains(v) { out["volume"] = .number(Double(v)) } else { out["volume"] = .null }
        out["shuffle"] = s["shuffle"]?.boolValue.map { .bool($0) } ?? .null
        if let r = s["repeat"]?.stringValue, ["off", "all", "one"].contains(r) { out["repeat"] = .string(r) } else { out["repeat"] = .null }
        var supports: [String: JSONValue] = [:]
        for key in ["seek", "volume", "shuffle", "repeat", "queue", "search"] {
            supports[key] = .bool(s["supports"]?[key]?.boolValue ?? false)
        }
        out["supports"] = .object(supports)
        return .object(out)
    }

    public static func browser(_ b: BrowserStatus) -> [String: JSONValue] {
        [
            "browser.chromeRunning": .bool(b.chromeRunning),
            "browser.extensionConnected": .bool(b.extensionConnected),
            "browser.extensionVersion": b.extensionConnected ? text(b.extensionVersion.map { .string($0) }, max: 32) : .null,
            "media.session": mediaSession(b),
        ]
    }

    private static func capability(supported: Bool, enabled: Bool, reason: String? = nil) -> JSONValue {
        var o: [String: JSONValue] = ["supported": .bool(supported), "enabled": .bool(enabled)]
        if let reason { o["reason"] = .string(reason) }
        return .object(o)
    }

    private static let on = capability(supported: true, enabled: true)

    private static func browserCapability(_ b: BrowserStatus) -> JSONValue {
        if !b.chromeRunning { return capability(supported: b.chromeInstalled, enabled: false, reason: "BROWSER_REQUIRED") }
        if !b.extensionConnected { return capability(supported: true, enabled: false, reason: "EXTENSION_REQUIRED") }
        return on
    }

    /// Capability map. A capability is only `enabled` if this Mac can actually perform it now.
    public static func capabilities(_ c: CapabilityInputs) -> [String: JSONValue] {
        func gate(_ value: JSONValue) -> JSONValue {
            guard c.paused, case .object(let o) = value, o["enabled"] == .bool(true) else { return value }
            return capability(supported: true, enabled: false, reason: "DISABLED_BY_USER")
        }
        func audio(_ s: AudioEndpointStatus, settable: Bool) -> JSONValue {
            if !s.hasDevice { return capability(supported: true, enabled: false, reason: "NO_DEVICE") }
            if !settable { return capability(supported: false, enabled: false, reason: "UNSUPPORTED_HARDWARE") }
            return on
        }
        let needsAX = c.accessibility ? on : capability(supported: true, enabled: false, reason: "PERMISSION_REQUIRED")
        let brightness = c.hasBuiltInDisplay ? needsAX : capability(supported: false, enabled: false, reason: "UNSUPPORTED_HARDWARE")
        let map: [String: JSONValue] = [
            "audio.output.volume": audio(c.output, settable: c.output.volumeSettable),
            "audio.output.mute": audio(c.output, settable: c.output.muteSettable),
            "audio.output.select": on,
            "audio.input.volume": audio(c.input, settable: c.input.volumeSettable),
            "audio.input.mute": audio(c.input, settable: c.input.muteSettable),
            "audio.input.select": on,
            "system.info": on,
            "system.sleep": on,
            "system.lock": needsAX,
            "system.keepAwake": on,
            "display.sleep": on,
            "display.wake": on,
            "display.brightness": brightness,
            "display.appearance": c.appearance == .ready ? on
                : c.appearance == .permissionRequired ? capability(supported: true, enabled: false, reason: "PERMISSION_REQUIRED")
                : capability(supported: false, enabled: false, reason: "UNSUPPORTED_OS"),
            "apps.list": on,
            "apps.launch": on,
            "apps.quit": on,
            "apps.forceQuit": on,
            "monitor.live": on,
            "media.control": browserCapability(c.browser),
            "media.search": browserCapability(c.browser),
            "media.queue": browserCapability(c.browser),
            "browser.tabs": browserCapability(c.browser),
            "media.open": c.browser.chromeInstalled ? on : capability(supported: false, enabled: false, reason: "BROWSER_REQUIRED"),
            "automation.scenes": on,
            "system.openURL": on,
            "clipboard.write": c.clipboard.phonesCanSend ? on : capability(supported: true, enabled: false, reason: "OFF_IN_MAC_SETTINGS"),
            "clipboard.read": c.clipboard.phonesCanRead ? on : capability(supported: true, enabled: false, reason: "OFF_IN_MAC_SETTINGS"),
            "clipboard.history": c.clipboard.historyOn ? on : capability(supported: true, enabled: false, reason: "OFF_IN_MAC_SETTINGS"),
        ]
        var out = map.mapValues(gate)
        out["state.sync"] = on
        return out
    }
}
