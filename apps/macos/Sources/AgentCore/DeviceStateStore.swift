import Foundation
import ProtocolKit

/// Authoritative device state as published to the phone.
///
/// Every agent run gets a fresh `sessionEpoch`; within an epoch the revision increases by
/// exactly one per published change. Patches carry dotted paths (`audio.output.volume`);
/// the capability map is replaced wholesale by publishing a new snapshot, because
/// capability names themselves contain dots.
public actor DeviceStateStore {
    public nonisolated let deviceId: String
    public nonisolated let sessionEpoch: String
    public private(set) var revision = 0
    private var values: [String: JSONValue] = [:]
    private var capabilities: [String: JSONValue] = [:]

    public init(deviceId: String, sessionEpoch: String = UUID().uuidString.lowercased()) {
        self.deviceId = deviceId
        self.sessionEpoch = sessionEpoch
    }

    public func value(at path: String) -> JSONValue? { values[path] }

    /// Applies changes; returns a patch with only the values that actually changed, or nil.
    public func update(_ changes: [String: JSONValue], now: Int64) -> StateMessage? {
        var diff: [String: JSONValue] = [:]
        for (path, value) in changes {
            precondition(Patterns.isStatePath(path), "invalid state path \(path)")
            if values[path] != value { diff[path] = value }
        }
        guard !diff.isEmpty else { return nil }
        values.merge(diff) { _, new in new }
        revision += 1
        return .patch(deviceId: deviceId, sessionEpoch: sessionEpoch, revision: revision, timestamp: now, changes: diff)
    }

    /// Replaces the capability map; returns a new snapshot if it changed.
    public func setCapabilities(_ map: [String: JSONValue], now: Int64) -> StateMessage? {
        guard map != capabilities else { return nil }
        capabilities = map
        revision += 1
        return snapshot(now: now)
    }

    public func snapshot(now: Int64) -> StateMessage {
        .snapshot(deviceId: deviceId, sessionEpoch: sessionEpoch, revision: revision, timestamp: now, state: stateJSON())
    }

    func stateJSON() -> JSONValue {
        var root: [String: JSONValue] = [:]
        for (path, value) in values {
            Self.insert(value, at: path.split(separator: ".").map(String.init), into: &root)
        }
        if !capabilities.isEmpty { root["capabilities"] = .object(capabilities) }
        return .object(root)
    }

    private static func insert(_ value: JSONValue, at path: [String], into object: inout [String: JSONValue]) {
        guard let head = path.first else { return }
        if path.count == 1 {
            object[head] = value
            return
        }
        var child = object[head]?.objectValue ?? [:]
        insert(value, at: Array(path.dropFirst()), into: &child)
        object[head] = .object(child)
    }
}
