import CryptoKit
import Foundation

/// One-off encryption for sensitive results (clipboard.read), matching packages/protocol
/// src/sealedBox.ts: ECDH P-256 with the phone's one-off key from the signed command, then
/// HKDF-SHA256 (salt = command id, info below) and AES-256-GCM with the command id as additional
/// data. Box = base64url(nonce[12] || ciphertext || tag[16]). Keeps the text unreadable to the
/// relay; it is not a claim that MacPilot is end-to-end encrypted.
public enum SealedReply {
    static let info = Data("macpilot sealed reply v1".utf8)

    public enum Failure: Error { case badKey, badBox }

    private static func key(_ priv: P256.KeyAgreement.PrivateKey, peer: String, context: String) throws -> SymmetricKey {
        guard let raw = Base64URL.decode(peer), let pub = try? P256.KeyAgreement.PublicKey(x963Representation: raw)
        else { throw Failure.badKey }
        let shared = try priv.sharedSecretFromKeyAgreement(with: pub)
        return shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data(context.utf8), sharedInfo: info, outputByteCount: 32)
    }

    /// Seals `text` for the phone's one-off public key (base64url, uncompressed point).
    public static func seal(_ text: String, to recipient: String, context: String) throws -> (publicKey: String, box: String) {
        let eph = P256.KeyAgreement.PrivateKey()
        let k = try key(eph, peer: recipient, context: context)
        let sealed = try AES.GCM.seal(Data(text.utf8), using: k, nonce: AES.GCM.Nonce(), authenticating: Data(context.utf8))
        guard let combined = sealed.combined else { throw Failure.badBox }
        return (Base64URL.encode(eph.publicKey.x963Representation), Base64URL.encode(combined))
    }

    /// The phone's side (used by tests to check compatibility with the TS fixture).
    public static func open(_ box: String, from sender: String, with priv: P256.KeyAgreement.PrivateKey, context: String) throws -> String {
        guard let data = Base64URL.decode(box), data.count >= 28 else { throw Failure.badBox }
        let k = try key(priv, peer: sender, context: context)
        let plain = try AES.GCM.open(try AES.GCM.SealedBox(combined: data), using: k, authenticating: Data(context.utf8))
        guard let text = String(data: plain, encoding: .utf8) else { throw Failure.badBox }
        return text
    }
}
