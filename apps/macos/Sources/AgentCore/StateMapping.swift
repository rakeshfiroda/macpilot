import AudioKit
import Foundation
import ProtocolKit

/// Maps local observations onto the published DeviceState paths and capability map.
public enum StateMapping {
    public static func audio(_ s: AudioOutputStatus) -> [String: JSONValue] {
        [
            "audio.output.deviceName": s.deviceName.map { .string($0) } ?? .null,
            "audio.output.volume": s.volume.map { .number(Double($0)) } ?? .null,
            "audio.output.muted": s.muted.map { .bool($0) } ?? .null,
        ]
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

    private static func capability(supported: Bool, enabled: Bool, reason: String? = nil) -> JSONValue {
        var o: [String: JSONValue] = ["supported": .bool(supported), "enabled": .bool(enabled)]
        if let reason { o["reason"] = .string(reason) }
        return .object(o)
    }

    /// Capability map. A capability is only `enabled` if this Mac can actually perform it now.
    public static func capabilities(audio s: AudioOutputStatus, paused: Bool) -> [String: JSONValue] {
        let noDevice = s.deviceName == nil && s.volume == nil && s.muted == nil
        func audioCap(_ settable: Bool) -> JSONValue {
            if noDevice { return capability(supported: true, enabled: false, reason: "NO_DEVICE") }
            if !settable { return capability(supported: false, enabled: false, reason: "UNSUPPORTED_HARDWARE") }
            if paused { return capability(supported: true, enabled: false, reason: "DISABLED_BY_USER") }
            return capability(supported: true, enabled: true)
        }
        return [
            "audio.output.volume": audioCap(s.volumeSettable),
            "audio.output.mute": audioCap(s.muteSettable),
            "system.info": paused ? capability(supported: true, enabled: false, reason: "DISABLED_BY_USER") : capability(supported: true, enabled: true),
            "state.sync": capability(supported: true, enabled: true),
        ]
    }
}
