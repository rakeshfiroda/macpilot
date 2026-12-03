@preconcurrency import CryptoKit
import Foundation

/// Rejection codes shared with packages/protocol/src/verify.ts.
public enum RejectionCode: String, Sendable, CaseIterable {
    case malformedMessage = "MALFORMED_MESSAGE"
    case invalidSignature = "INVALID_SIGNATURE"
    case untrustedController = "UNTRUSTED_CONTROLLER"
    case wrongDevice = "WRONG_DEVICE"
    case protocolVersionUnsupported = "PROTOCOL_VERSION_UNSUPPORTED"
    case unknownCommand = "UNKNOWN_COMMAND"
    case payloadTooLarge = "PAYLOAD_TOO_LARGE"
    case invalidPayload = "INVALID_PAYLOAD"
    case commandExpired = "COMMAND_EXPIRED"
    case commandNotYetValid = "COMMAND_NOT_YET_VALID"
    case ttlTooLong = "TTL_TOO_LONG"
    case replayedCommand = "REPLAYED_COMMAND"

    /// Result status reported back to the controller for this rejection.
    public var resultStatus: CommandStatus {
        switch self {
        case .commandExpired: return .expired
        case .unknownCommand, .protocolVersionUnsupported: return .unsupported
        default: return .rejected
        }
    }
}

/// Looks up a paired, unrevoked controller key in the Mac's local trust store.
public protocol TrustedKeyProvider {
    func trustedKey(controllerId: String, keyId: String) -> P256.Signing.PublicKey?
}

/// Replay protection. Returns true if commandId or nonce was seen before; records them otherwise.
public protocol ReplayGuard {
    func checkAndRecord(commandId: String, nonce: String, expiresAt: Int64, now: Int64) throws -> Bool
}

public struct VerifiedCommand: Sendable {
    public let envelope: CommandEnvelope
    public let type: CommandType
    public let policy: CommandPolicy
}

public enum VerificationOutcome: Sendable {
    case accepted(VerifiedCommand)
    case rejected(RejectionCode, commandId: String?)
}

/// Receiver pipeline. Same ordered checks as verifySignedCommand in TypeScript; both are
/// tested against contracts/fixtures/signed-commands.json.
///
/// The signature is verified before any envelope field is trusted, and the replay store
/// is written last so rejected messages cannot burn nonces.
public struct CommandVerifier: Sendable {
    public static let maxSignedCommandBytes = 16 * 1024
    public static let defaultMaxClockSkewMs: Int64 = 30_000
    public static let defaultMaxTtlMs: Int64 = 60_000

    public let deviceId: String
    public let maxClockSkewMs: Int64
    public let maxTtlMs: Int64

    public init(deviceId: String, maxClockSkewMs: Int64 = defaultMaxClockSkewMs, maxTtlMs: Int64 = defaultMaxTtlMs) {
        self.deviceId = deviceId
        self.maxClockSkewMs = maxClockSkewMs
        self.maxTtlMs = maxTtlMs
    }

    public func verify(_ raw: JSONValue, now: Int64, keys: TrustedKeyProvider, replay: ReplayGuard) -> VerificationOutcome {
        guard let signed = SignedCommand.parse(raw) else { return .rejected(.malformedMessage, commandId: nil) }
        let envelopeBytes = Data(signed.envelope.utf8)
        if envelopeBytes.count > Self.maxSignedCommandBytes { return .rejected(.payloadTooLarge, commandId: nil) }
        guard let parsed = JSONValue.parse(envelopeBytes), let env = CommandEnvelope.parse(parsed) else {
            return .rejected(.malformedMessage, commandId: nil)
        }
        let id = env.commandId

        guard let key = keys.trustedKey(controllerId: env.controllerId, keyId: env.keyId) else {
            return .rejected(.untrustedController, commandId: id)
        }
        guard ES256.verify(message: envelopeBytes, signatureBase64URL: signed.signature, key: key) else {
            return .rejected(.invalidSignature, commandId: id)
        }

        if env.deviceId != deviceId { return .rejected(.wrongDevice, commandId: id) }
        if env.protocolVersion < ProtocolInfo.minSupportedProtocolVersion || env.protocolVersion > ProtocolInfo.protocolVersion {
            return .rejected(.protocolVersionUnsupported, commandId: id)
        }
        guard let type = CommandType(rawValue: env.type), let policy = CommandCatalog.policies[type],
              let schema = CommandCatalog.payloadSchemas[type] else {
            return .rejected(.unknownCommand, commandId: id)
        }
        let payload = JSONValue.object(env.payload)
        if payload.jsonString.utf8.count > policy.maxPayloadBytes { return .rejected(.payloadTooLarge, commandId: id) }
        if !schema.validate(payload) { return .rejected(.invalidPayload, commandId: id) }

        if env.expiresAt <= env.issuedAt || env.expiresAt - env.issuedAt > maxTtlMs {
            return .rejected(.ttlTooLong, commandId: id)
        }
        if env.issuedAt > now + maxClockSkewMs { return .rejected(.commandNotYetValid, commandId: id) }
        if env.expiresAt <= now { return .rejected(.commandExpired, commandId: id) }

        do {
            if try replay.checkAndRecord(commandId: id, nonce: env.nonce, expiresAt: env.expiresAt, now: now) {
                return .rejected(.replayedCommand, commandId: id)
            }
        } catch {
            // Fail closed: if the replay store cannot be read or written, do not execute.
            return .rejected(.replayedCommand, commandId: id)
        }
        return .accepted(VerifiedCommand(envelope: env, type: type, policy: policy))
    }
}
