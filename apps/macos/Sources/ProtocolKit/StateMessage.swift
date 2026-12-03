import Foundation

/// contracts/schemas/state-message.schema.json, emitter side.
public enum StateMessage: Sendable, Equatable {
    case snapshot(deviceId: String, sessionEpoch: String, revision: Int, timestamp: Int64, state: JSONValue)
    case patch(deviceId: String, sessionEpoch: String, revision: Int, timestamp: Int64, changes: [String: JSONValue])

    public var revision: Int {
        switch self {
        case .snapshot(_, _, let r, _, _), .patch(_, _, let r, _, _): return r
        }
    }

    public var json: JSONValue {
        switch self {
        case let .snapshot(deviceId, epoch, revision, timestamp, state):
            return ["type": "device.state.snapshot", "deviceId": .string(deviceId), "sessionEpoch": .string(epoch),
                    "revision": .number(Double(revision)), "timestamp": .number(Double(timestamp)), "state": state]
        case let .patch(deviceId, epoch, revision, timestamp, changes):
            return ["type": "device.state.patch", "deviceId": .string(deviceId), "sessionEpoch": .string(epoch),
                    "revision": .number(Double(revision)), "timestamp": .number(Double(timestamp)),
                    "changes": .object(changes)]
        }
    }
}

/// Realtime channel names, mirroring packages/protocol/src/channels.ts.
public enum Channels {
    public static func commands(_ deviceId: String) -> String { "device:\(deviceId):commands" }
    public static func results(_ deviceId: String) -> String { "device:\(deviceId):results" }
    public static func state(_ deviceId: String) -> String { "device:\(deviceId):state" }
    public static func presence(_ deviceId: String) -> String { "device:\(deviceId):presence" }
}

public func currentTimeMillis() -> Int64 {
    Int64((Date().timeIntervalSince1970 * 1000).rounded(.down))
}
