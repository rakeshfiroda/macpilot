import CryptoKit
import Foundation
import ProtocolKit
import XCTest

final class SealedReplyTests: XCTestCase {
    func testOpensTheTypeScriptFixture() throws {
        let f = try fixture("sealed-reply")
        let d = try XCTUnwrap(Base64URL.decode(try XCTUnwrap(f["phonePrivateKey"]?.stringValue)))
        let key = try P256.KeyAgreement.PrivateKey(rawRepresentation: d)
        XCTAssertEqual(Base64URL.encode(key.publicKey.x963Representation), f["phonePublicKey"]?.stringValue)
        let text = try SealedReply.open(try XCTUnwrap(f["box"]?.stringValue), from: try XCTUnwrap(f["macPublicKey"]?.stringValue),
                                        with: key, context: try XCTUnwrap(f["context"]?.stringValue))
        XCTAssertEqual(text, f["text"]?.stringValue)
    }

    func testSealIsBoundToTheRecipientAndContext() throws {
        let phone = P256.KeyAgreement.PrivateKey()
        let pub = Base64URL.encode(phone.publicKey.x963Representation)
        XCTAssertEqual(pub.count, 87)
        let sealed = try SealedReply.seal("secret ✓", to: pub, context: "cmd-1")
        XCTAssertEqual(try SealedReply.open(sealed.box, from: sealed.publicKey, with: phone, context: "cmd-1"), "secret ✓")
        XCTAssertThrowsError(try SealedReply.open(sealed.box, from: sealed.publicKey, with: phone, context: "cmd-2"))
        XCTAssertThrowsError(try SealedReply.open(sealed.box, from: sealed.publicKey, with: P256.KeyAgreement.PrivateKey(), context: "cmd-1"))
        XCTAssertThrowsError(try SealedReply.seal("x", to: "not-a-key", context: "c"))
    }
}
