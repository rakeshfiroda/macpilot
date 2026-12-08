import BrowserKit
import Foundation
import ProtocolKit
import XCTest

final class LocalFramingTests: XCTestCase {
    func testRoundTripAcrossChunks() throws {
        let a: JSONValue = ["v": 1, "kind": "hello", "extensionVersion": "0.3.0", "adapters": ["youtube_music"]]
        let b: JSONValue = ["v": 1, "kind": "response", "id": "r1", "ok": true]
        let bytes = LocalFraming.encode(a) + LocalFraming.encode(b)
        var decoder = LocalFraming.Decoder()
        var out: [JSONValue] = []
        // Feed one byte at a time: frames may arrive split anywhere.
        for byte in bytes { out += try decoder.push(Data([byte])) }
        XCTAssertEqual(out, [a, b])
    }

    func testLengthIsLittleEndian() {
        let frame = LocalFraming.encode(["a": 1])
        XCTAssertEqual(Array(frame.prefix(4)), [7, 0, 0, 0])
    }

    func testRejectsOversizedAndInvalidFrames() {
        var big = LocalFraming.Decoder(limit: 10)
        var header = UInt32(11).littleEndian
        XCTAssertThrowsError(try big.push(Data(bytes: &header, count: 4)))

        var bad = LocalFraming.Decoder()
        var len = UInt32(3).littleEndian
        XCTAssertThrowsError(try bad.push(Data(bytes: &len, count: 4) + Data("abc".utf8)))
        var arr = LocalFraming.Decoder()
        var len2 = UInt32(2).littleEndian
        XCTAssertThrowsError(try arr.push(Data(bytes: &len2, count: 4) + Data("[]".utf8)), "top level must be an object")
    }
}

final class LocalRulesTests: XCTestCase {
    func testExtensionMessages() {
        XCTAssertTrue(LocalRules.allowedFromExtension(["v": 1, "kind": "hello", "extensionVersion": "1.0", "adapters": []]))
        XCTAssertTrue(LocalRules.allowedFromExtension(["v": 1, "kind": "state", "session": ["status": "no_player"]]))
        XCTAssertTrue(LocalRules.allowedFromExtension(["v": 1, "kind": "response", "id": "abc_1", "ok": false,
                                                       "error": ["code": "NO_PLAYER", "message": "x"]]))
        XCTAssertFalse(LocalRules.allowedFromExtension(["v": 1, "kind": "request", "id": "a", "op": "media.play", "params": [:]]),
                       "the extension cannot send commands to the agent")
        XCTAssertFalse(LocalRules.allowedFromExtension(["v": 2, "kind": "hello", "extensionVersion": "1", "adapters": []]))
        XCTAssertFalse(LocalRules.allowedFromExtension(["v": 1, "kind": "response", "id": "has space", "ok": true]))
        XCTAssertFalse(LocalRules.allowedFromExtension(["v": 1, "kind": "exec", "cmd": "ls"]))
    }

    func testAgentMessagesAreLimitedToMediaAndBrowser() {
        XCTAssertTrue(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "media.search", "params": ["query": "x"]]))
        XCTAssertTrue(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "browser.closeTabs", "params": ["tabIds": [1]]]))
        XCTAssertFalse(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "system.sleep", "params": [:]]))
        XCTAssertFalse(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "apps.quit", "params": [:]]))
        XCTAssertFalse(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "media.play"]))
        XCTAssertFalse(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "media.sleepTimer", "params": ["action": "cancel"]]),
                       "the sleep timer runs on the Mac, not in the extension")
        XCTAssertTrue(LocalRules.allowedFromAgent(["v": 1, "kind": "request", "id": "a1", "op": "media.queueAdd", "params": ["trackId": "x", "position": "next"]]))
        XCTAssertEqual(LocalRules.operations.count, 20)
    }

    func testExtensionOrigin() {
        XCTAssertEqual(LocalRules.extensionOrigin, "chrome-extension://cadeejlfleghgclangpapabenpcbhkhb/")
    }

    func testNativeHostManifest() {
        let m = ChromeIntegration.manifest(hostPath: "/Applications/MacPilot.app/Contents/MacOS/MacPilotHost")
        XCTAssertEqual(m["name"], "dev.macpilot.browser")
        XCTAssertEqual(m["type"], "stdio")
        XCTAssertEqual(m["allowed_origins"], [.string(LocalRules.extensionOrigin)])
        XCTAssertFalse(m.jsonString.contains("\\/"), "Chrome reads the path literally")
    }
}
