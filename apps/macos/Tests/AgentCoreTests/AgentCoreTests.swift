import AgentCore
import AudioKit
import CryptoKit
import Foundation
import ProtocolKit
import SecurityKit
import XCTest

final class FakeAudio: AudioSystem, @unchecked Sendable {
    var status = AudioOutputStatus(deviceName: "MacBook Air Speakers", volume: 30, muted: false, volumeSettable: true, muteSettable: true)
    var setVolumeCalls: [Int] = []

    func outputStatus() -> AudioOutputStatus { status }
    func setVolume(_ percent: Int) throws {
        guard status.volumeSettable else { throw AudioError.volumeNotSettable }
        setVolumeCalls.append(percent)
        status.volume = percent
    }
    func setMuted(_ muted: Bool) throws {
        guard status.muteSettable else { throw AudioError.muteNotSettable }
        status.muted = muted
    }
    func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
    func stopObserving() {}
}

/// Builds signed commands the way the phone does.
struct TestPhone {
    let signer = SoftwareP256Signer()
    let controllerId = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9"
    let keyId = "9e8d7c6b-5a49-4382-a716-05f4e3d2c1b0"

    func command(_ type: String, _ payload: JSONValue = [:], deviceId: String, now: Int64, id: String = UUID().uuidString.lowercased()) throws -> JSONValue {
        let nonce = Base64URL.encode(Data((0..<16).map { _ in UInt8.random(in: 0...255) }))
        let env: JSONValue = [
            "protocolVersion": 1, "commandId": .string(id), "deviceId": .string(deviceId),
            "controllerId": .string(controllerId), "type": .string(type),
            "issuedAt": .number(Double(now - 500)), "expiresAt": .number(Double(now + 9_500)),
            "nonce": .string(nonce), "keyId": .string(keyId), "payload": payload,
        ]
        let text = env.jsonString
        return SignedCommand(envelope: text, signature: Base64URL.encode(try signer.sign(Data(text.utf8)))).json
    }

    var trusted: TrustedController {
        TrustedController(controllerId: controllerId, keyId: keyId, publicKey: signer.publicKeyBase64URL,
                          name: "iPhone", fingerprint: keyFingerprint(publicKeyX963: signer.publicKeyX963), pairedAt: Date())
    }
}

final class CommandRouterTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let now: Int64 = 1_796_317_200_000
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    private func makeRouter(audio: FakeAudio = FakeAudio(), phone: TestPhone = TestPhone(), trustPhone: Bool = true,
                            paused: Bool = false) throws -> (CommandRouter, DeviceStateStore) {
        let trust = try TrustStore(store: InMemorySecretStore())
        if trustPhone { try trust.trust(phone.trusted) }
        let state = DeviceStateStore(deviceId: deviceId, sessionEpoch: "epoch-test")
        let now = self.now
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil), state: state,
                                   audio: audio, info: info, paused: paused, clock: { now })
        return (router, state)
    }

    func testSetVolumeChangesAudioAndPublishesAuthoritativePatch() async throws {
        let audio = FakeAudio()
        let phone = TestPhone()
        let (router, _) = try makeRouter(audio: audio, phone: phone)
        let snapshot = await router.start()
        XCTAssertEqual(snapshot.json["state"]?["audio"]?["output"]?["volume"], 30)
        XCTAssertEqual(snapshot.json["state"]?["device"]?["name"], "Test Mac")
        XCTAssertEqual(snapshot.json["state"]?["capabilities"]?["audio.output.volume"]?["enabled"], true)

        let out = await router.handle(try phone.command("audio.output.setVolume", ["volume": 65], deviceId: deviceId, now: now))
        XCTAssertEqual(audio.setVolumeCalls, [65])
        XCTAssertEqual(out.results.count, 1)
        XCTAssertEqual(out.results[0].status, .succeeded)
        XCTAssertEqual(out.results[0].result?["volume"], 65)
        XCTAssertEqual(out.state.count, 1)
        guard case .patch(_, "epoch-test", let revision, _, let changes) = out.state[0] else { return XCTFail("expected patch") }
        XCTAssertEqual(revision, snapshot.revision + 1)
        XCTAssertEqual(changes, ["audio.output.volume": 65])
        XCTAssertEqual(out.results[0].stateRevision, revision)
        XCTAssertEqual(out.results[0].json["type"], "command.result")
    }

    func testReplayIsRejectedAndNotExecutedTwice() async throws {
        let audio = FakeAudio()
        let phone = TestPhone()
        let (router, _) = try makeRouter(audio: audio, phone: phone)
        _ = await router.start()
        let cmd = try phone.command("audio.output.setVolume", ["volume": 10], deviceId: deviceId, now: now)
        _ = await router.handle(cmd)
        let second = await router.handle(cmd)
        XCTAssertEqual(audio.setVolumeCalls, [10])
        XCTAssertEqual(second.results.first?.status, .rejected)
        XCTAssertEqual(second.results.first?.error?.code, "REPLAYED_COMMAND")
    }

    func testUnpairedPhoneIsRejected() async throws {
        let audio = FakeAudio()
        let (router, _) = try makeRouter(audio: audio, trustPhone: false)
        let out = await router.handle(try TestPhone().command("audio.output.mute", deviceId: deviceId, now: now))
        XCTAssertEqual(out.results.first?.error?.code, "UNTRUSTED_CONTROLLER")
        XCTAssertEqual(audio.status.muted, false)
    }

    func testGarbageGetsNoReply() async throws {
        let (router, _) = try makeRouter()
        let out = await router.handle(["hello": "world"])
        XCTAssertTrue(out.results.isEmpty)
        XCTAssertTrue(out.state.isEmpty)
    }

    func testMuteAndUnmute() async throws {
        let audio = FakeAudio()
        let phone = TestPhone()
        let (router, _) = try makeRouter(audio: audio, phone: phone)
        _ = await router.start()
        var out = await router.handle(try phone.command("audio.output.mute", deviceId: deviceId, now: now))
        XCTAssertEqual(audio.status.muted, true)
        XCTAssertEqual(out.results.first?.result?["muted"], true)
        out = await router.handle(try phone.command("audio.output.unmute", deviceId: deviceId, now: now))
        XCTAssertEqual(audio.status.muted, false)
        XCTAssertEqual(out.results.first?.status, .succeeded)
    }

    func testPausedRejectsCommandsButAllowsSnapshot() async throws {
        let audio = FakeAudio()
        let phone = TestPhone()
        let (router, _) = try makeRouter(audio: audio, phone: phone, paused: true)
        let snapshot = await router.start()
        XCTAssertEqual(snapshot.json["state"]?["connection"]?["remoteAccessPaused"], true)
        XCTAssertEqual(snapshot.json["state"]?["capabilities"]?["audio.output.volume"]?["enabled"], false)
        let out = await router.handle(try phone.command("audio.output.setVolume", ["volume": 90], deviceId: deviceId, now: now))
        XCTAssertEqual(out.results.first?.error?.code, "REMOTE_ACCESS_PAUSED")
        XCTAssertTrue(audio.setVolumeCalls.isEmpty)
        let snap = await router.handle(try phone.command("state.requestSnapshot", deviceId: deviceId, now: now))
        XCTAssertEqual(snap.results.first?.status, .succeeded)
        XCTAssertEqual(snap.state.count, 1)

        let unpause = await router.setPaused(false)
        XCTAssertFalse(unpause.isEmpty)
        let ok = await router.handle(try phone.command("audio.output.setVolume", ["volume": 90], deviceId: deviceId, now: now))
        XCTAssertEqual(ok.results.first?.status, .succeeded)
    }

    func testUnsettableVolumeReportsUnsupported() async throws {
        let audio = FakeAudio()
        audio.status.volumeSettable = false
        let phone = TestPhone()
        let (router, _) = try makeRouter(audio: audio, phone: phone)
        let snapshot = await router.start()
        XCTAssertEqual(snapshot.json["state"]?["capabilities"]?["audio.output.volume"]?["reason"], "UNSUPPORTED_HARDWARE")
        let out = await router.handle(try phone.command("audio.output.setVolume", ["volume": 20], deviceId: deviceId, now: now))
        XCTAssertEqual(out.results.first?.status, .unsupported)
        XCTAssertEqual(out.results.first?.error?.code, "VOLUME_NOT_SETTABLE")
    }

    func testLocalVolumeChangeProducesPatchOnlyWhenChanged() async throws {
        let audio = FakeAudio()
        let (router, _) = try makeRouter(audio: audio)
        let snapshot = await router.start()
        let unchanged = await router.refreshAudio()
        XCTAssertTrue(unchanged.isEmpty)
        audio.status.volume = 55
        let messages = await router.refreshAudio()
        XCTAssertEqual(messages.count, 1)
        XCTAssertEqual(messages.first?.revision, snapshot.revision + 1)
    }

    func testGetInfo() async throws {
        let phone = TestPhone()
        let (router, _) = try makeRouter(phone: phone)
        let out = await router.handle(try phone.command("system.getInfo", deviceId: deviceId, now: now))
        XCTAssertEqual(out.results.first?.result?["model"], "Mac15,12")
        XCTAssertEqual(out.results.first?.result?["architecture"], "arm64")
    }
}

final class StateStoreTests: XCTestCase {
    func testRevisionsAreContiguousAndPatchesMinimal() async {
        let store = DeviceStateStore(deviceId: "d", sessionEpoch: "e")
        let p1 = await store.update(["audio.output.volume": 10, "audio.output.muted": false], now: 1)
        XCTAssertEqual(p1?.revision, 1)
        let none = await store.update(["audio.output.volume": 10], now: 2)
        XCTAssertNil(none)
        guard case .patch(_, _, 2, _, let changes)? = await store.update(["audio.output.volume": 11, "audio.output.muted": false], now: 3) else {
            return XCTFail("expected revision 2 patch")
        }
        XCTAssertEqual(changes, ["audio.output.volume": 11])
        let snap = await store.snapshot(now: 4)
        XCTAssertEqual(snap.revision, 2)
        XCTAssertEqual(snap.json["state"], ["audio": ["output": ["volume": 11, "muted": false]]])
        XCTAssertEqual(snap.json["type"], "device.state.snapshot")
    }

    /// Snapshot/patch stream from the emitter, replayed through the same rules the phone uses
    /// (contracts/fixtures/state-sync.json): snapshot first, then patches at revision + 1.
    func testEmitterStreamIsAcceptedByClientRules() async {
        let store = DeviceStateStore(deviceId: "d", sessionEpoch: "e")
        var messages: [StateMessage] = [await store.snapshot(now: 0)]
        for v in [5, 6, 6, 7] {
            if let p = await store.update(["audio.output.volume": .number(Double(v))], now: 1) { messages.append(p) }
        }
        if let s = await store.setCapabilities(["state.sync": ["supported": true, "enabled": true]], now: 2) { messages.append(s) }
        if let p = await store.update(["audio.output.muted": true], now: 3) { messages.append(p) }
        var revision = -1
        for m in messages {
            switch m {
            case .snapshot(_, _, let r, _, _):
                XCTAssertGreaterThanOrEqual(r, revision)
                revision = r
            case .patch(_, _, let r, _, let changes):
                XCTAssertEqual(r, revision + 1)
                XCTAssertTrue(changes.keys.allSatisfy(Patterns.isStatePath))
                revision = r
            }
        }
        XCTAssertEqual(revision, 5)
    }
}

final class SecurityKitTests: XCTestCase {
    func testDeviceKeyPersists() throws {
        let store = InMemorySecretStore()
        let a = try DeviceKey.loadOrCreate(store: store, allowSecureEnclave: false)
        let b = try DeviceKey.loadOrCreate(store: store, allowSecureEnclave: false)
        XCTAssertEqual(a.publicKeyX963, b.publicKeyX963)
        XCTAssertEqual(a.kind, .software)
        let sig = try a.sign(Data("hi".utf8))
        XCTAssertTrue(ES256.verify(message: Data("hi".utf8), signatureBase64URL: Base64URL.encode(sig),
                                   key: try P256.Signing.PublicKey(x963Representation: b.publicKeyX963)))
        try DeviceKey.destroy(store: store)
        XCTAssertNotEqual(try DeviceKey.loadOrCreate(store: store, allowSecureEnclave: false).publicKeyX963, a.publicKeyX963)
    }

    func testTrustStorePersistsAndRevokes() throws {
        let store = InMemorySecretStore()
        let phone = TestPhone()
        try TrustStore(store: store).trust(phone.trusted)
        let reloaded = try TrustStore(store: store)
        XCTAssertNotNil(reloaded.trustedKey(controllerId: phone.controllerId, keyId: phone.keyId))
        XCTAssertNil(reloaded.trustedKey(controllerId: phone.controllerId, keyId: "00000000-0000-4000-8000-000000000000"))
        try reloaded.revoke(controllerId: phone.controllerId)
        XCTAssertNil(try TrustStore(store: store).trustedKey(controllerId: phone.controllerId, keyId: phone.keyId))
    }

    func testTrustStoreRejectsInvalidKeys() throws {
        let trust = try TrustStore(store: InMemorySecretStore())
        let bad = TrustedController(controllerId: "c", keyId: "k", publicKey: "not-a-key", name: "x", fingerprint: "x", pairedAt: Date())
        XCTAssertThrowsError(try trust.trust(bad))
    }

    func testReplayStoreSurvivesRestart() throws {
        let path = FileManager.default.temporaryDirectory.appendingPathComponent("replay-\(UUID().uuidString).sqlite").path
        defer { try? FileManager.default.removeItem(atPath: path) }
        do {
            let store = try ReplayStore(path: path)
            XCTAssertFalse(try store.checkAndRecord(commandId: "a", nonce: "n1", expiresAt: 2_000, now: 1_000))
            XCTAssertTrue(try store.checkAndRecord(commandId: "a", nonce: "n2", expiresAt: 2_000, now: 1_000))
            XCTAssertTrue(try store.checkAndRecord(commandId: "b", nonce: "n1", expiresAt: 2_000, now: 1_000))
        }
        let reopened = try ReplayStore(path: path)
        XCTAssertTrue(try reopened.checkAndRecord(commandId: "a", nonce: "n3", expiresAt: 2_000, now: 1_500))
        // Long after expiry plus retention the rows are purged.
        let later = 2_000 + ReplayStore.retentionAfterExpiryMs + 120_000
        XCTAssertFalse(try reopened.checkAndRecord(commandId: "c", nonce: "n9", expiresAt: later + 10_000, now: later))
        XCTAssertEqual(try reopened.count(), 2)
    }

    /// The shared fixture again, this time through the production replay and trust stores.
    func testSignedCommandFixturesWithProductionStores() throws {
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        let fx = try XCTUnwrap(JSONValue.parse(try Data(contentsOf: url.appendingPathComponent("contracts/fixtures/signed-commands.json"))))
        let trust = try TrustStore(store: InMemorySecretStore())
        guard case .array(let keys)? = fx["trustedKeys"], case .array(let cases)? = fx["cases"] else { return XCTFail("shape") }
        for k in keys {
            try trust.trust(TrustedController(controllerId: k["controllerId"]!.stringValue!, keyId: k["keyId"]!.stringValue!,
                                              publicKey: k["publicKey"]!.stringValue!, name: "fixture", fingerprint: "", pairedAt: Date()))
        }
        let verifier = CommandVerifier(deviceId: fx["deviceId"]!.stringValue!)
        let replay = try ReplayStore(path: nil)
        let now = fx["now"]!.safeIntegerValue!
        for c in cases {
            let got: String
            switch verifier.verify(c["message"]!, now: now, keys: trust, replay: replay) {
            case .accepted: got = "ok"
            case .rejected(let code, _): got = code.rawValue
            }
            XCTAssertEqual(got, c["expected"]!.stringValue!, c["name"]!.stringValue!)
        }
    }
}
