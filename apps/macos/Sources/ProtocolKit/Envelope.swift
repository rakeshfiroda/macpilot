import Foundation

/// Transport wrapper (contracts/schemas/signed-command.schema.json). `envelope` holds the
/// exact signed JSON text; it is verified before it is parsed.
public struct SignedCommand: Sendable, Equatable {
    public let alg: String
    public let envelope: String
    public let signature: String

    public init(alg: String = "ES256", envelope: String, signature: String) {
        self.alg = alg
        self.envelope = envelope
        self.signature = signature
    }

    /// Schema validation equivalent to validateSignedCommand.
    public static func parse(_ value: JSONValue) -> SignedCommand? {
        guard let o = value.objectValue, o.count == 3,
              o["alg"]?.stringValue == "ES256",
              let envelope = o["envelope"]?.stringValue,
              let signature = o["signature"]?.stringValue else { return nil }
        let len = Patterns.jsLength(envelope)
        guard len >= 2, len <= 16_384, Patterns.isBase64URL(signature, min: 86, max: 86) else { return nil }
        return SignedCommand(envelope: envelope, signature: signature)
    }

    public var json: JSONValue {
        ["alg": .string(alg), "envelope": .string(envelope), "signature": .string(signature)]
    }
}

/// Logical command (contracts/schemas/command-envelope.schema.json).
public struct CommandEnvelope: Sendable, Equatable {
    public let protocolVersion: Int
    public let commandId: String
    public let deviceId: String
    public let controllerId: String
    public let type: String
    public let issuedAt: Int64
    public let expiresAt: Int64
    public let nonce: String
    public let keyId: String
    public let payload: [String: JSONValue]

    static let fields: Set<String> = [
        "protocolVersion", "commandId", "deviceId", "controllerId", "type",
        "issuedAt", "expiresAt", "nonce", "keyId", "payload",
    ]

    /// Schema validation equivalent to validateCommandEnvelope. Timestamps must also be
    /// safe integers (always true for values a JavaScript controller can produce).
    public static func parse(_ value: JSONValue) -> CommandEnvelope? {
        guard let o = value.objectValue, Set(o.keys) == fields,
              let pv = o["protocolVersion"]?.safeIntegerValue, pv >= 1, pv <= 1000,
              let commandId = o["commandId"]?.stringValue, Patterns.isUUID(commandId),
              let deviceId = o["deviceId"]?.stringValue, Patterns.isUUID(deviceId),
              let controllerId = o["controllerId"]?.stringValue, Patterns.isUUID(controllerId),
              let type = o["type"]?.stringValue, Patterns.jsLength(type) <= 64, Patterns.isCommandType(type),
              let issuedAt = o["issuedAt"]?.safeIntegerValue, issuedAt >= 0,
              let expiresAt = o["expiresAt"]?.safeIntegerValue, expiresAt >= 0,
              let nonce = o["nonce"]?.stringValue, Patterns.isBase64URL(nonce, min: 22, max: 64),
              let keyId = o["keyId"]?.stringValue, Patterns.isUUID(keyId),
              let payload = o["payload"]?.objectValue else { return nil }
        return CommandEnvelope(
            protocolVersion: Int(pv), commandId: commandId, deviceId: deviceId, controllerId: controllerId,
            type: type, issuedAt: issuedAt, expiresAt: expiresAt, nonce: nonce, keyId: keyId, payload: payload)
    }
}

/// contracts/schemas/command-result.schema.json
public enum CommandStatus: String, Sendable, Codable {
    case accepted, succeeded, failed, rejected, expired, unsupported
    case permissionDenied = "permission_denied"
    case cancelled
    case timedOut = "timed_out"
    case resultUnknown = "result_unknown"
}

public struct CommandError: Sendable, Equatable {
    public let code: String
    public let message: String
    public let retryable: Bool

    public init(code: String, message: String, retryable: Bool) {
        self.code = code
        self.message = message
        self.retryable = retryable
    }
}

public struct CommandResult: Sendable, Equatable {
    public let commandId: String
    public let deviceId: String
    public let status: CommandStatus
    public let timestamp: Int64
    public let result: [String: JSONValue]?
    public let error: CommandError?
    public let stateRevision: Int?

    public init(commandId: String, deviceId: String, status: CommandStatus, timestamp: Int64,
                result: [String: JSONValue]? = nil, error: CommandError? = nil, stateRevision: Int? = nil) {
        self.commandId = commandId
        self.deviceId = deviceId
        self.status = status
        self.timestamp = timestamp
        self.result = result
        self.error = error
        self.stateRevision = stateRevision
    }

    public var json: JSONValue {
        var o: [String: JSONValue] = [
            "type": "command.result",
            "commandId": .string(commandId),
            "deviceId": .string(deviceId),
            "status": .string(status.rawValue),
            "timestamp": .number(Double(timestamp)),
        ]
        if let result { o["result"] = .object(result) }
        if let error {
            o["error"] = ["code": .string(error.code), "message": .string(String(error.message.prefix(500))),
                          "retryable": .bool(error.retryable)]
        }
        if let stateRevision { o["stateRevision"] = .number(Double(stateRevision)) }
        return .object(o)
    }
}
