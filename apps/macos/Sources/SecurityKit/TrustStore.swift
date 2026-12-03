@preconcurrency import CryptoKit
import Foundation
import ProtocolKit

/// A phone the user approved on this Mac.
public struct TrustedController: Codable, Sendable, Equatable, Identifiable {
    public let controllerId: String
    public let keyId: String
    public let publicKey: String
    public var name: String
    public let fingerprint: String
    public let pairedAt: Date

    public var id: String { controllerId }

    public init(controllerId: String, keyId: String, publicKey: String, name: String, fingerprint: String, pairedAt: Date) {
        self.controllerId = controllerId
        self.keyId = keyId
        self.publicKey = publicKey
        self.name = name
        self.fingerprint = fingerprint
        self.pairedAt = pairedAt
    }
}

/// The Mac's own list of trusted controller keys. Commands are only accepted from keys in
/// this list, regardless of what the cloud says (the server can add rows; it cannot add
/// trust here without the user clicking Approve on the Mac).
public final class TrustStore: TrustedKeyProvider, @unchecked Sendable {
    private let store: SecretStore
    private let lock = NSLock()
    private var controllers: [TrustedController]
    static let account = "trust-store.v1"

    public init(store: SecretStore) throws {
        self.store = store
        if let data = try store.read(Self.account) {
            controllers = try JSONDecoder().decode([TrustedController].self, from: data)
        } else {
            controllers = []
        }
    }

    public var all: [TrustedController] { lock.withLock { controllers } }

    public func trustedKey(controllerId: String, keyId: String) -> P256.Signing.PublicKey? {
        let match = lock.withLock { controllers.first { $0.controllerId == controllerId && $0.keyId == keyId } }
        return match.flatMap { ES256.publicKey(base64URL: $0.publicKey) }
    }

    /// Adds or replaces the trusted key for a controller. Rejects keys that do not parse.
    public func trust(_ controller: TrustedController) throws {
        guard ES256.publicKey(base64URL: controller.publicKey) != nil else { throw TrustStoreError.invalidKey }
        try lock.withLock {
            var next = controllers.filter { $0.controllerId != controller.controllerId }
            next.append(controller)
            try persist(next)
            controllers = next
        }
    }

    public func revoke(controllerId: String) throws {
        try lock.withLock {
            let next = controllers.filter { $0.controllerId != controllerId }
            try persist(next)
            controllers = next
        }
    }

    public func revokeAll() throws {
        try lock.withLock {
            try persist([])
            controllers = []
        }
    }

    private func persist(_ list: [TrustedController]) throws {
        try store.write(Self.account, try JSONEncoder().encode(list))
    }
}

public enum TrustStoreError: Error { case invalidKey }
