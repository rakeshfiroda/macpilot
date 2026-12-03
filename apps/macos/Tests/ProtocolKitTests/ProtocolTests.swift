import CryptoKit
import Foundation
import ProtocolKit
import XCTest

final class ProtocolTests: XCTestCase {
    func testBase64URLRoundTripAndStrictness() {
        let data = Data((0..<255).map { UInt8($0) })
        XCTAssertEqual(Base64URL.decode(Base64URL.encode(data)), data)
        XCTAssertNil(Base64URL.decode("ab+c"))
        XCTAssertNil(Base64URL.decode("abc="))
        XCTAssertNil(Base64URL.decode("a"))
    }

    func testJSONValueKeepsBooleansDistinctFromNumbers() throws {
        let v = try XCTUnwrap(JSONValue.parse(#"{"a":true,"b":1,"c":1.5,"d":null,"e":"x"}"#))
        XCTAssertEqual(v["a"], .bool(true))
        XCTAssertEqual(v["b"]?.safeIntegerValue, 1)
        XCTAssertNil(v["c"]?.safeIntegerValue)
        XCTAssertEqual(v["d"], .null)
        XCTAssertEqual(v.jsonString, #"{"a":true,"b":1,"c":1.5,"d":null,"e":"x"}"#)
        XCTAssertEqual(JSONValue.string("q\"\\\n\u{01}é").jsonString, #""q\"\\\n\u0001é""#)
    }

    func testPayloadSchemas() {
        let schema = CommandCatalog.payloadSchemas[.audioOutputSetVolume]!
        XCTAssertTrue(schema.validate(["volume": 0]))
        XCTAssertTrue(schema.validate(["volume": 100]))
        XCTAssertTrue(schema.validate(["volume": .number(45.0)]))
        XCTAssertFalse(schema.validate(["volume": 101]))
        XCTAssertFalse(schema.validate(["volume": .number(4.5)]))
        XCTAssertFalse(schema.validate(["volume": true]))
        XCTAssertFalse(schema.validate(["volume": "50"]))
        XCTAssertFalse(schema.validate([:]))
        XCTAssertFalse(schema.validate(["volume": 5, "x": 1]))
        XCTAssertTrue(CommandCatalog.payloadSchemas[.audioOutputMute]!.validate([:]))
        XCTAssertFalse(CommandCatalog.payloadSchemas[.audioOutputMute]!.validate(["x": 1]))
        XCTAssertEqual(Set(CommandCatalog.payloadSchemas.keys), Set(CommandType.allCases))
        XCTAssertEqual(Set(CommandCatalog.policies.keys), Set(CommandType.allCases))
    }

    func testStatePathPattern() {
        XCTAssertTrue(Patterns.isStatePath("audio.output.volume"))
        XCTAssertTrue(Patterns.isStatePath("device"))
        XCTAssertFalse(Patterns.isStatePath("audio..volume"))
        XCTAssertFalse(Patterns.isStatePath("a.b.c.d.e.f"))
        XCTAssertFalse(Patterns.isStatePath("audio.output.volume\n"))
        XCTAssertFalse(Patterns.isStatePath("__proto__"))
    }

    func testSwiftSignedCommandVerifies() throws {
        let signer = SoftwareP256Signer()
        let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
        let now: Int64 = 1_796_317_200_000
        let env: JSONValue = [
            "protocolVersion": 1, "commandId": "00000000-0000-4000-8000-0000000000aa", "deviceId": .string(deviceId),
            "controllerId": "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9", "type": "audio.output.setVolume",
            "issuedAt": .number(Double(now)), "expiresAt": .number(Double(now + 10_000)),
            "nonce": "AAAAAAAAAAAAAAAAAAAAAA", "keyId": "9e8d7c6b-5a49-4382-a716-05f4e3d2c1b0", "payload": ["volume": 30],
        ]
        let text = env.jsonString
        let sig = Base64URL.encode(try signer.sign(Data(text.utf8)))
        let msg = SignedCommand(envelope: text, signature: sig).json
        struct Keys: TrustedKeyProvider {
            let key: P256.Signing.PublicKey
            func trustedKey(controllerId: String, keyId: String) -> P256.Signing.PublicKey? { key }
        }
        let verifier = CommandVerifier(deviceId: deviceId)
        let replay = MemoryReplayGuard()
        guard case .accepted = verifier.verify(msg, now: now, keys: Keys(key: signer.privateKey.publicKey), replay: replay) else {
            return XCTFail("expected accept")
        }
        guard case .rejected(.replayedCommand, _) = verifier.verify(msg, now: now, keys: Keys(key: signer.privateKey.publicKey), replay: replay) else {
            return XCTFail("expected replay rejection")
        }
        let other = SoftwareP256Signer()
        guard case .rejected(.invalidSignature, _) = verifier.verify(msg, now: now, keys: Keys(key: other.privateKey.publicKey), replay: MemoryReplayGuard()) else {
            return XCTFail("expected signature rejection")
        }
    }

    func testSignedRequestHeadersVerify() throws {
        let signer = SoftwareP256Signer()
        let body = Data(#"{"approve":true}"#.utf8)
        let headers = try SignedRequest.headers(method: "post", path: "/api/v1/pairing/x/resolve", timestamp: 42, body: body, signer: signer)
        XCTAssertEqual(headers["x-macpilot-timestamp"], "42")
        let msg = SignedRequest.message(method: "POST", path: "/api/v1/pairing/x/resolve", timestamp: 42, body: body)
        XCTAssertTrue(ES256.verify(message: Data(msg.utf8), signatureBase64URL: headers["x-macpilot-signature"]!,
                                   key: signer.privateKey.publicKey))
        XCTAssertEqual(signer.publicKeyBase64URL.count, 87)
    }
}
