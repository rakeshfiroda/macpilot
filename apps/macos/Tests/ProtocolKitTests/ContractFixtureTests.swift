import CryptoKit
import Foundation
import ProtocolKit
import XCTest

private struct FixtureKeys: TrustedKeyProvider {
    let keys: [String: P256.Signing.PublicKey]

    func trustedKey(controllerId: String, keyId: String) -> P256.Signing.PublicKey? {
        keys["\(controllerId)/\(keyId)"]
    }
}

final class ContractFixtureTests: XCTestCase {
    /// Same cases, same order, same expected outcomes as packages/protocol/test/fixtures.test.ts.
    func testSignedCommandFixtures() throws {
        let fx = try fixture("signed-commands")
        let now = try XCTUnwrap(fx["now"]?.safeIntegerValue)
        let deviceId = try XCTUnwrap(fx["deviceId"]?.stringValue)
        guard case .array(let trusted)? = fx["trustedKeys"], case .array(let cases)? = fx["cases"] else {
            return XCTFail("fixture shape")
        }
        var keys: [String: P256.Signing.PublicKey] = [:]
        for k in trusted {
            let id = "\(k["controllerId"]!.stringValue!)/\(k["keyId"]!.stringValue!)"
            keys[id] = try XCTUnwrap(ES256.publicKey(base64URL: k["publicKey"]!.stringValue!))
        }
        let verifier = CommandVerifier(deviceId: deviceId)
        let replay = MemoryReplayGuard()
        XCTAssertGreaterThanOrEqual(cases.count, 20)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let expected = c["expected"]?.stringValue
            let outcome = verifier.verify(c["message"]!, now: now, keys: FixtureKeys(keys: keys), replay: replay)
            switch outcome {
            case .accepted(let cmd):
                XCTAssertEqual(expected, "ok", name)
                XCTAssertEqual(cmd.type.rawValue, cmd.envelope.type, name)
            case .rejected(let code, _):
                XCTAssertEqual(expected, code.rawValue, name)
            }
        }
    }

    func testFingerprintFixtures() throws {
        guard case .array(let cases)? = try fixture("fingerprints")["cases"] else { return XCTFail("fixture shape") }
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            XCTAssertEqual(keyFingerprint(publicKeyBase64URL: c["publicKey"]!.stringValue!), c["fingerprint"]!.stringValue!)
        }
    }

    func testSignedRequestMessageFixtures() throws {
        guard case .array(let cases)? = try fixture("signed-requests")["cases"] else { return XCTFail("fixture shape") }
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let msg = SignedRequest.message(method: c["method"]!.stringValue!, path: c["path"]!.stringValue!,
                                            timestamp: c["timestamp"]!.safeIntegerValue!,
                                            body: Data(c["body"]!.stringValue!.utf8))
            XCTAssertEqual(msg, c["message"]!.stringValue!)
        }
    }

    func testRejectionCodesMatchTypeScript() throws {
        let src = try String(contentsOf: repoFile("packages/protocol/src/verify.ts"), encoding: .utf8)
        for code in RejectionCode.allCases {
            XCTAssertTrue(src.contains("'\(code.rawValue)'"), code.rawValue)
        }
    }

    private func repoFile(_ path: String, file: String = #filePath) -> URL {
        var url = URL(fileURLWithPath: file)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        return url.appendingPathComponent(path)
    }
}
