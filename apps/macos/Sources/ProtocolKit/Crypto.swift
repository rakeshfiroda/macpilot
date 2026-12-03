@preconcurrency import CryptoKit
import Foundation

/// Anything that can produce ES256 signatures (raw r||s, 64 bytes). Implemented by the
/// Secure Enclave / software device key in SecurityKit.
public protocol P256Signer: Sendable {
    /// Uncompressed X9.63 public key (65 bytes, 0x04 || X || Y).
    var publicKeyX963: Data { get }
    func sign(_ message: Data) throws -> Data
}

public extension P256Signer {
    var publicKeyBase64URL: String { Base64URL.encode(publicKeyX963) }
}

public enum ES256 {
    /// Parses a base64url, 65-byte uncompressed P-256 public key.
    public static func publicKey(base64URL: String) -> P256.Signing.PublicKey? {
        guard let raw = Base64URL.decode(base64URL), raw.count == 65, raw.first == 0x04 else { return nil }
        return try? P256.Signing.PublicKey(x963Representation: raw)
    }

    public static func verify(message: Data, signatureBase64URL: String, key: P256.Signing.PublicKey) -> Bool {
        guard let sig = Base64URL.decode(signatureBase64URL), sig.count == 64,
              let signature = try? P256.Signing.ECDSASignature(rawRepresentation: sig) else { return false }
        return key.isValidSignature(signature, for: message)
    }
}

/// Software P-256 key, for tests and for Macs without a Secure Enclave.
public struct SoftwareP256Signer: P256Signer {
    public let privateKey: P256.Signing.PrivateKey

    public init(privateKey: P256.Signing.PrivateKey = P256.Signing.PrivateKey()) {
        self.privateKey = privateKey
    }

    public var publicKeyX963: Data { privateKey.publicKey.x963Representation }

    public func sign(_ message: Data) throws -> Data {
        try privateKey.signature(for: message).rawRepresentation
    }
}

/// Short fingerprint shown on the Mac and on the phone during pairing:
/// SHA-256 over the raw X9.63 key, first 60 bits, Crockford base32, XXXX-XXXX-XXXX.
/// Must match apps/web/server/domain/fingerprint.ts (contracts/fixtures/fingerprints.json).
public func keyFingerprint(publicKeyBase64URL: String) -> String? {
    guard let raw = Base64URL.decode(publicKeyBase64URL) else { return nil }
    return keyFingerprint(publicKeyX963: raw)
}

public func keyFingerprint(publicKeyX963 raw: Data) -> String {
    let alphabet = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
    let digest = Array(SHA256.hash(data: raw))
    var out = ""
    for i in 0..<12 {
        var v = 0
        for b in 0..<5 {
            let bit = i * 5 + b
            v = (v << 1) | Int((digest[bit >> 3] >> (7 - UInt8(bit & 7))) & 1)
        }
        out.append(alphabet[v])
    }
    let chars = Array(out)
    return "\(String(chars[0..<4]))-\(String(chars[4..<8]))-\(String(chars[8..<12]))"
}

/// Authenticated HTTP requests from the Mac agent (see apps/web/server/domain/signedRequest.ts):
///   MACPILOT-SIGNED-REQUEST-V1\n<METHOD>\n<PATH>\n<UNIX-MS>\n<base64url(SHA-256(body))>
public enum SignedRequest {
    public static func message(method: String, path: String, timestamp: Int64, body: Data) -> String {
        let bodyHash = Base64URL.encode(Data(SHA256.hash(data: body)))
        return "MACPILOT-SIGNED-REQUEST-V1\n\(method.uppercased())\n\(path)\n\(timestamp)\n\(bodyHash)"
    }

    /// Headers to attach: x-macpilot-timestamp and x-macpilot-signature.
    public static func headers(method: String, path: String, timestamp: Int64, body: Data,
                               signer: P256Signer) throws -> [String: String] {
        let msg = message(method: method, path: path, timestamp: timestamp, body: body)
        let sig = try signer.sign(Data(msg.utf8))
        return ["x-macpilot-timestamp": String(timestamp), "x-macpilot-signature": Base64URL.encode(sig)]
    }
}
