@preconcurrency import CryptoKit
import Foundation
import ProtocolKit

/// The Mac's identity key. Prefers a Secure Enclave key (the private key never leaves the
/// enclave; only an encrypted, device-bound blob is stored). Falls back to a software key
/// in the keychain when no Secure Enclave is available.
public struct DeviceKey: P256Signer {
    public enum Kind: String, Sendable { case secureEnclave, software }

    private enum Backing: @unchecked Sendable {
        case enclave(SecureEnclave.P256.Signing.PrivateKey)
        case software(P256.Signing.PrivateKey)
    }

    private let backing: Backing
    public let kind: Kind

    public var publicKeyX963: Data {
        switch backing {
        case .enclave(let k): return k.publicKey.x963Representation
        case .software(let k): return k.publicKey.x963Representation
        }
    }

    public func sign(_ message: Data) throws -> Data {
        switch backing {
        case .enclave(let k): return try k.signature(for: message).rawRepresentation
        case .software(let k): return try k.signature(for: message).rawRepresentation
        }
    }

    static let account = "device-key.v1"

    private struct Stored: Codable {
        let kind: String
        let data: Data
    }

    /// Loads the existing key or creates one. `allowSecureEnclave: false` is used by tests.
    public static func loadOrCreate(store: SecretStore, allowSecureEnclave: Bool = true) throws -> DeviceKey {
        if let data = try store.read(account) {
            let stored = try JSONDecoder().decode(Stored.self, from: data)
            switch stored.kind {
            case Kind.secureEnclave.rawValue:
                let key = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: stored.data)
                return DeviceKey(backing: .enclave(key), kind: .secureEnclave)
            default:
                let key = try P256.Signing.PrivateKey(rawRepresentation: stored.data)
                return DeviceKey(backing: .software(key), kind: .software)
            }
        }
        let created: DeviceKey
        let stored: Stored
        if allowSecureEnclave, SecureEnclave.isAvailable, let key = try? SecureEnclave.P256.Signing.PrivateKey() {
            created = DeviceKey(backing: .enclave(key), kind: .secureEnclave)
            stored = Stored(kind: Kind.secureEnclave.rawValue, data: key.dataRepresentation)
        } else {
            let key = P256.Signing.PrivateKey()
            created = DeviceKey(backing: .software(key), kind: .software)
            stored = Stored(kind: Kind.software.rawValue, data: key.rawRepresentation)
        }
        try store.write(account, try JSONEncoder().encode(stored))
        return created
    }

    /// Emergency reset: forget the key (the Mac must be linked again).
    public static func destroy(store: SecretStore) throws {
        try store.delete(account)
    }
}
