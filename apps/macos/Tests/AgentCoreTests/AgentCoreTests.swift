import AgentCore
import AudioKit
import BrowserKit
import CryptoKit
import Foundation
import ProtocolKit
import SecurityKit
import SystemKit
import XCTest

final class FakeAudio: AudioSystem, @unchecked Sendable {
    var status = AudioOutputStatus(deviceId: "spk", deviceName: "MacBook Air Speakers", volume: 30, muted: false, volumeSettable: true, muteSettable: true)
    var input = AudioEndpointStatus(deviceId: "mic", deviceName: "MacBook Air Microphone", volume: 50, muted: nil, volumeSettable: true, muteSettable: false)
    var outputs = [AudioDevice(id: "spk", name: "MacBook Air Speakers"), AudioDevice(id: "hdmi", name: "Studio Display")]
    var inputs = [AudioDevice(id: "mic", name: "MacBook Air Microphone")]
    var setVolumeCalls: [Int] = []

    func status(_ scope: AudioScope) -> AudioEndpointStatus { scope == .output ? status : input }
    func devices(_ scope: AudioScope) -> [AudioDevice] { scope == .output ? outputs : inputs }
    func setVolume(_ percent: Int, scope: AudioScope) throws {
        if scope == .input {
            guard input.volumeSettable else { throw AudioError.volumeNotSettable }
            input.volume = percent
            return
        }
        guard status.volumeSettable else { throw AudioError.volumeNotSettable }
        setVolumeCalls.append(percent)
        status.volume = percent
    }
    func setMuted(_ muted: Bool, scope: AudioScope) throws {
        if scope == .input {
            guard input.muteSettable else { throw AudioError.muteNotSettable }
            input.muted = muted
            return
        }
        guard status.muteSettable else { throw AudioError.muteNotSettable }
        status.muted = muted
    }
    func setDefaultDevice(_ uid: String, scope: AudioScope) throws {
        let list = scope == .output ? outputs : inputs
        guard let d = list.first(where: { $0.id == uid }) else { throw AudioError.unknownDevice }
        if scope == .output { status.deviceId = d.id; status.deviceName = d.name } else { input.deviceId = d.id; input.deviceName = d.name }
    }
    func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
    func stopObserving() {}
}

final class FakePower: PowerSystem, @unchecked Sendable {
    var batteryStatus: BatteryStatus? = BatteryStatus(percent: 80, charging: false, pluggedIn: false, minutesRemaining: 300)
    var held = false
    var sleepCalls = 0
    var displaySleepCalls = 0
    var displayWakeCalls = 0
    func battery() -> BatteryStatus? { batteryStatus }
    func thermalState() -> ThermalLevel { .nominal }
    @discardableResult func setPreventIdleSleep(_ on: Bool) -> Bool { held = on; return held }
    func sleepNow() throws { sleepCalls += 1 }
    func displaySleepNow() throws { displaySleepCalls += 1 }
    func displayWakeNow() throws { displayWakeCalls += 1 }
    func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
}

final class FakeKeys: KeyEventSystem, @unchecked Sendable {
    var trusted = false
    var builtIn = true
    var locks = 0
    var steps: [Bool] = []
    func accessibilityTrusted() -> Bool { trusted }
    func hasBuiltInDisplay() -> Bool { builtIn }
    func lockScreen() throws {
        guard trusted else { throw SystemControlError.accessibilityRequired }
        locks += 1
    }
    func stepBrightness(up: Bool) throws {
        guard trusted else { throw SystemControlError.accessibilityRequired }
        steps.append(up)
    }
}

final class FakeMonitor: MonitorSystem, @unchecked Sendable {
    var samples = 0
    func sample() -> MonitorSample {
        samples += 1
        return MonitorSample(cpuPercent: 12, memoryUsedBytes: 4, memoryTotalBytes: 8, memoryPressure: "normal",
                             diskFreeBytes: 100, diskTotalBytes: 200, uptimeSeconds: 60)
    }
}

final class FakeApps: AppsSystem, @unchecked Sendable {
    var runningApps = [RunningApp(bundleId: "com.apple.Safari", name: "Safari", active: true)]
    var quits: [String] = []
    var forceQuits: [String] = []
    func running() -> [RunningApp] { runningApps }
    func installed() -> [InstalledApp] { [InstalledApp(bundleId: "com.apple.Safari", name: "Safari"), InstalledApp(bundleId: "com.apple.Notes", name: "Notes")] }
    func iconPNG(bundleId: String, maxBytes: Int) -> Data? { bundleId == "com.apple.Safari" ? Data([0x89, 0x50]) : nil }
    func launch(bundleId: String) async throws {
        guard installed().contains(where: { $0.bundleId == bundleId }) else { throw SystemControlError.appNotFound }
        runningApps.append(RunningApp(bundleId: bundleId, name: bundleId, active: true))
    }
    func activate(bundleId: String) throws {
        guard runningApps.contains(where: { $0.bundleId == bundleId }) else { throw SystemControlError.appNotRunning }
    }
    func quit(bundleId: String) throws -> Bool {
        guard !ProtectedApps.bundleIds.contains(bundleId) else { throw SystemControlError.protectedApp }
        guard runningApps.contains(where: { $0.bundleId == bundleId }) else { throw SystemControlError.appNotRunning }
        quits.append(bundleId)
        return true
    }
    func forceQuit(bundleId: String) throws -> Bool {
        guard !ProtectedApps.bundleIds.contains(bundleId) else { throw SystemControlError.protectedApp }
        forceQuits.append(bundleId)
        return true
    }
    func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
}

final class FakeBrowser: BrowserSystem, @unchecked Sendable {
    var current = BrowserStatus(chromeInstalled: true, chromeRunning: true, extensionConnected: true, extensionVersion: "0.3.0")
    var requests: [(String, [String: JSONValue])] = []
    var reply: Result<[String: JSONValue], BrowserError> = .success(["accepted": true])
    var launched: [URL] = []

    func status() -> BrowserStatus { current }
    func request(op: String, params: [String: JSONValue], timeoutMs: Int) async throws -> [String: JSONValue] {
        requests.append((op, params))
        return try reply.get()
    }
    func launchChrome(url: URL) throws { launched.append(url) }
}

final class FakeAppearance: AppearanceSystem, @unchecked Sendable {
    var mode: Appearance = .light
    var denied = false
    var sets: [Appearance] = []
    func current() -> Appearance? { mode }
    func availability() -> AppearanceAvailability { denied ? .permissionRequired : .ready }
    func set(_ mode: Appearance) throws {
        sets.append(mode)
        if denied { throw SystemControlError.automationDenied }
        self.mode = mode
    }
    func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
}

struct FakeSystem {
    let power = FakePower()
    let keys = FakeKeys()
    let monitor = FakeMonitor()
    let apps = FakeApps()
    let browser = FakeBrowser()
    let appearance = FakeAppearance()
    let savedVolume = MemorySavedVolumeStore()
    var services: SystemServices {
        SystemServices(power: power, keys: keys, monitor: monitor, apps: apps, browser: browser,
                       appearance: appearance, savedVolume: savedVolume)
    }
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

    private func makeRouter(audio: FakeAudio = FakeAudio(), system: FakeSystem = FakeSystem(), phone: TestPhone = TestPhone(),
                            trustPhone: Bool = true, paused: Bool = false) throws -> (CommandRouter, DeviceStateStore) {
        let trust = try TrustStore(store: InMemorySecretStore())
        if trustPhone { try trust.trust(phone.trusted) }
        let state = DeviceStateStore(deviceId: deviceId, sessionEpoch: "epoch-test")
        let now = self.now
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil), state: state,
                                   audio: audio, system: system.services, info: info, paused: paused, clock: { now })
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

    func testSecurityRefusalsAreReportedForNotifications() async throws {
        final class Sink: @unchecked Sendable { var reasons: [PushEvent.RefusedReason] = [] }
        let sink = Sink()
        let phone = TestPhone()
        let (router, _) = try makeRouter(phone: phone)
        await router.setRefusalObserver { sink.reasons.append($0) }
        let cmd = try phone.command("audio.output.mute", deviceId: deviceId, now: now)
        _ = await router.handle(cmd)
        _ = await router.handle(cmd)
        let (stranger, _) = try makeRouter(trustPhone: false)
        await stranger.setRefusalObserver { sink.reasons.append($0) }
        _ = await stranger.handle(try TestPhone().command("audio.output.mute", deviceId: deviceId, now: now))
        XCTAssertEqual(sink.reasons, [.replayed, .untrustedController])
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

final class Phase2RouterTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    final class Clock: @unchecked Sendable { var now: Int64 = 1_796_317_200_000 }

    private func makeRouter(audio: FakeAudio = FakeAudio(), system: FakeSystem = FakeSystem(), clock: Clock = Clock(),
                            keepAwake: KeepAwakeSettings = .off) throws -> (CommandRouter, TestPhone) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: DeviceStateStore(deviceId: deviceId, sessionEpoch: "e"),
                                   audio: audio, system: system.services, info: info, keepAwake: keepAwake,
                                   clock: { clock.now })
        return (router, phone)
    }

    private func run(_ router: CommandRouter, _ phone: TestPhone, _ type: String, _ payload: JSONValue = [:], at now: Int64 = 1_796_317_200_000) async throws -> RouterOutput {
        await router.handle(try phone.command(type, payload, deviceId: deviceId, now: now))
    }

    func testSnapshotCarriesPhase2State() async throws {
        let (router, _) = try makeRouter()
        let snap = await router.start()
        let state = snap.json["state"]
        XCTAssertEqual(state?["audio"]?["input"]?["deviceName"], "MacBook Air Microphone")
        XCTAssertEqual(state?["audio"]?["output"]?["devices"]?.arrayValue?.count, 2)
        XCTAssertEqual(state?["power"]?["battery"]?["percent"], 80)
        XCTAssertEqual(state?["power"]?["keepAwake"]?["active"], false)
        XCTAssertEqual(state?["apps"]?["running"]?.arrayValue?.count, 1)
        XCTAssertEqual(state?["permissions"]?["accessibility"], false)
        XCTAssertEqual(state?["monitor"]?["live"], false)
        XCTAssertEqual(state?["capabilities"]?["system.lock"]?["reason"], "PERMISSION_REQUIRED")
        XCTAssertEqual(state?["capabilities"]?["audio.input.mute"]?["reason"], "UNSUPPORTED_HARDWARE")
    }

    func testInputVolumeAndDeviceSelection() async throws {
        let audio = FakeAudio()
        let (router, phone) = try makeRouter(audio: audio)
        _ = await router.start()
        var out = try await run(router, phone, "audio.input.setVolume", ["volume": 70])
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertEqual(audio.input.volume, 70)
        out = try await run(router, phone, "audio.output.selectDevice", ["deviceId": "hdmi"])
        XCTAssertEqual(out.results.first?.result?["deviceId"], "hdmi")
        XCTAssertEqual(audio.status.deviceName, "Studio Display")
        out = try await run(router, phone, "audio.output.selectDevice", ["deviceId": "gone"])
        XCTAssertEqual(out.results.first?.error?.code, "UNKNOWN_DEVICE")
        out = try await run(router, phone, "audio.input.mute")
        XCTAssertEqual(out.results.first?.status, .unsupported)
    }

    func testLockAndBrightnessNeedAccessibility() async throws {
        let system = FakeSystem()
        let (router, phone) = try makeRouter(system: system)
        _ = await router.start()
        var out = try await run(router, phone, "system.lock")
        XCTAssertEqual(out.results.first?.status, .permissionDenied)
        XCTAssertEqual(out.results.first?.error?.code, "PERMISSION_REQUIRED")
        XCTAssertEqual(system.keys.locks, 0)

        system.keys.trusted = true
        let messages = await router.refreshEnvironment()
        XCTAssertFalse(messages.isEmpty)
        out = try await run(router, phone, "system.lock")
        XCTAssertEqual(out.results.first?.status, .succeeded)
        out = try await run(router, phone, "display.adjustBrightness", ["direction": "down"])
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertEqual(system.keys.steps, [false])
        let last = await router.lastAction
        XCTAssertEqual(last?.type, "display.adjustBrightness")
    }

    func testSleepAcknowledgesBeforeActing() async throws {
        let system = FakeSystem()
        let (router, phone) = try makeRouter(system: system)
        _ = await router.start()
        let out = try await run(router, phone, "system.sleep")
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertEqual(out.results.first?.result?["accepted"], true)
        XCTAssertEqual(system.power.sleepCalls, 0, "must not sleep before the acknowledgement is published")
        await out.deferred?()
        XCTAssertEqual(system.power.sleepCalls, 1)
    }

    func testRemoteAccessModeHoldsAssertionAndExpires() async throws {
        let system = FakeSystem()
        let clock = Clock()
        let (router, phone) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        let out = try await run(router, phone, "system.keepAwake", ["enabled": true, "durationMinutes": 30], at: clock.now)
        XCTAssertEqual(out.results.first?.result?["enabled"], true)
        XCTAssertEqual(out.results.first?.result?["until"], .number(Double(clock.now + 30 * 60_000)))
        XCTAssertTrue(system.power.held)

        system.power.batteryStatus = BatteryStatus(percent: 10, charging: false, pluggedIn: false, minutesRemaining: 20)
        _ = await router.refreshPower()
        XCTAssertFalse(system.power.held, "pauses below the battery threshold")

        system.power.batteryStatus = BatteryStatus(percent: 10, charging: true, pluggedIn: true, minutesRemaining: nil)
        _ = await router.refreshPower()
        XCTAssertTrue(system.power.held, "resumes on power")

        clock.now += 31 * 60_000
        _ = await router.refreshPower()
        XCTAssertFalse(system.power.held)
        let settings = await router.keepAwake
        XCTAssertFalse(settings.enabled)
    }

    func testPauseReleasesRemoteAccessAssertion() async throws {
        let system = FakeSystem()
        let (router, _) = try makeRouter(system: system, keepAwake: KeepAwakeSettings(enabled: true, minBatteryPercent: nil))
        _ = await router.start()
        XCTAssertTrue(system.power.held)
        _ = await router.setPaused(true)
        XCTAssertFalse(system.power.held)
    }

    func testAppsCommands() async throws {
        let system = FakeSystem()
        let (router, phone) = try makeRouter(system: system)
        _ = await router.start()
        var out = try await run(router, phone, "apps.list")
        XCTAssertEqual(out.results.first?.result?["apps"]?.arrayValue?.count, 2)
        out = try await run(router, phone, "apps.launch", ["bundleId": "com.apple.Notes"])
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertFalse(out.state.isEmpty, "running list is republished")
        out = try await run(router, phone, "apps.launch", ["bundleId": "com.example.Missing"])
        XCTAssertEqual(out.results.first?.error?.code, "APP_NOT_FOUND")
        out = try await run(router, phone, "apps.forceQuit", ["bundleId": "com.apple.finder"])
        XCTAssertEqual(out.results.first?.error?.code, "PROTECTED_APP")
        out = try await run(router, phone, "apps.forceQuit", ["bundleId": "com.apple.Safari"])
        XCTAssertEqual(system.apps.forceQuits, ["com.apple.Safari"])
        out = try await run(router, phone, "apps.icon", ["bundleId": "com.apple.Safari"])
        XCTAssertEqual(out.results.first?.result?["png"], "iVA=")
    }

    func testAppsRejectPathsAsBundleIds() async throws {
        let (router, phone) = try makeRouter()
        _ = await router.start()
        let out = try await run(router, phone, "apps.launch", ["bundleId": "/Applications/Calculator.app"])
        XCTAssertEqual(out.results.first?.status, .rejected)
        XCTAssertEqual(out.results.first?.error?.code, "INVALID_PAYLOAD")
    }

    func testMonitorLeaseLifecycle() async throws {
        let system = FakeSystem()
        let clock = Clock()
        let (router, phone) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        let idle = await router.monitorTick()
        XCTAssertTrue(idle.isEmpty, "no sampling without a lease")
        XCTAssertEqual(system.monitor.samples, 0)

        let out = try await run(router, phone, "monitor.subscribe", at: clock.now)
        XCTAssertEqual(out.results.first?.result?["leaseSeconds"], 30)
        XCTAssertFalse(out.state.isEmpty)
        XCTAssertEqual(system.monitor.samples, 1)

        clock.now += 31_000
        let ended = await router.monitorTick()
        XCTAssertEqual(ended.count, 1, "publishes live = false once")
        let after = await router.monitorTick()
        XCTAssertTrue(after.isEmpty)
        XCTAssertEqual(system.monitor.samples, 1)
    }
}

final class Phase3RouterTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"

    private func makeRouter(system: FakeSystem) throws -> (CommandRouter, TestPhone) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: DeviceStateStore(deviceId: deviceId, sessionEpoch: "e"),
                                   audio: FakeAudio(), system: system.services,
                                   info: SystemInfo(name: "Mac", model: "M", osVersion: "14.4", architecture: "arm64", agentVersion: "0.3.0"))
        return (router, phone)
    }

    private func send(_ router: CommandRouter, _ phone: TestPhone, _ type: String, _ payload: [String: JSONValue] = [:]) async throws -> RouterOutput {
        await router.handle(try phone.command(type, .object(payload), deviceId: deviceId, now: currentTimeMillis()))
    }

    func testMediaCommandsAreForwardedToTheExtension() async throws {
        let system = FakeSystem()
        system.browser.reply = .success(["results": []])
        let (router, phone) = try makeRouter(system: system)
        _ = await router.start()
        let out = try await send(router, phone, "media.search", ["query": "lofi"])
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertEqual(system.browser.requests.first?.0, "media.search")
        XCTAssertEqual(system.browser.requests.first?.1["query"], "lofi")
    }

    func testExtensionNotConnected() async throws {
        let system = FakeSystem()
        system.browser.reply = .failure(.notConnected)
        let (router, phone) = try makeRouter(system: system)
        let out = try await send(router, phone, "media.play")
        XCTAssertEqual(out.results.first?.status, .failed)
        XCTAssertEqual(out.results.first?.error?.code, "EXTENSION_NOT_CONNECTED")
    }

    func testExtensionErrorsPassThrough() async throws {
        let system = FakeSystem()
        system.browser.reply = .failure(.remote(code: "AUTOPLAY_BLOCKED", message: "Press play on the Mac."))
        let (router, phone) = try makeRouter(system: system)
        let out = try await send(router, phone, "media.playTrack", ["trackId": "dQw4w9WgXcQ"])
        XCTAssertEqual(out.results.first?.error?.code, "AUTOPLAY_BLOCKED")
    }

    func testOpenPlayerLaunchesChromeWithoutTheExtension() async throws {
        let system = FakeSystem()
        system.browser.current.extensionConnected = false
        let (router, phone) = try makeRouter(system: system)
        let out = try await send(router, phone, "media.openPlayer")
        XCTAssertEqual(out.results.first?.status, .succeeded)
        XCTAssertEqual(system.browser.launched, [URL(string: "https://music.youtube.com/")!])
        XCTAssertTrue(system.browser.requests.isEmpty)
    }

    func testInvalidPayloadNeverReachesTheExtension() async throws {
        let system = FakeSystem()
        let (router, phone) = try makeRouter(system: system)
        let out = try await send(router, phone, "browser.openTab", ["url": "file:///etc/passwd"])
        XCTAssertNotEqual(out.results.first?.status, .succeeded)
        XCTAssertTrue(system.browser.requests.isEmpty)
    }

    func testSessionIsRebuiltFromKnownFieldsOnly() {
        var b = BrowserStatus(chromeInstalled: true, chromeRunning: true, extensionConnected: true)
        b.session = ["status": "ready", "title": .string(String(repeating: "a", count: 400)), "artworkUrl": "http://x/a.jpg",
                     "positionSeconds": .number(12.345), "volume": 150, "evil": "<script>", "repeat": "sometimes", "playing": true]
        let s = StateMapping.mediaSession(b)
        XCTAssertEqual(s["title"]?.stringValue?.count, 300)
        XCTAssertEqual(s["artworkUrl"], .null)
        XCTAssertEqual(s["positionSeconds"], .number(12.3))
        XCTAssertEqual(s["volume"], .null)
        XCTAssertEqual(s["repeat"], .null)
        XCTAssertNil(s["evil"])
        XCTAssertEqual(StateMapping.mediaSession(BrowserStatus(chromeInstalled: true, chromeRunning: false, extensionConnected: false))["status"],
                       "chrome_not_running")
        XCTAssertEqual(StateMapping.mediaSession(BrowserStatus(chromeInstalled: true, chromeRunning: true, extensionConnected: false))["status"],
                       "no_extension")
    }

    func testCapabilitiesFollowTheExtension() {
        let audio = AudioEndpointStatus(deviceId: nil, deviceName: nil, volume: nil, muted: nil, volumeSettable: false, muteSettable: false)
        let off = StateMapping.capabilities(CapabilityInputs(output: audio, input: audio, accessibility: true, hasBuiltInDisplay: true, paused: false,
            browser: BrowserStatus(chromeInstalled: true, chromeRunning: true, extensionConnected: false)))
        XCTAssertEqual(off["media.control"]?["reason"], "EXTENSION_REQUIRED")
        XCTAssertEqual(off["media.open"]?["enabled"], true)
        let on = StateMapping.capabilities(CapabilityInputs(output: audio, input: audio, accessibility: true, hasBuiltInDisplay: true, paused: false,
            browser: BrowserStatus(chromeInstalled: true, chromeRunning: true, extensionConnected: true)))
        XCTAssertEqual(on["media.control"]?["enabled"], true)
    }
}

final class KeepAwakePolicyTests: XCTestCase {
    func testDecisions() {
        let battery = BatteryStatus(percent: 50, charging: false, pluggedIn: false, minutesRemaining: nil)
        XCTAssertFalse(KeepAwakePolicy.evaluate(.off, battery: battery, now: 0).active)
        let on = KeepAwakeSettings(enabled: true, until: nil, onlyWhileCharging: false, minBatteryPercent: 20)
        XCTAssertEqual(KeepAwakePolicy.evaluate(on, battery: battery, now: 0).reason, .user)
        XCTAssertEqual(KeepAwakePolicy.evaluate(on, battery: nil, now: 0).active, true, "desktop Macs have no battery")
        var charging = on
        charging.onlyWhileCharging = true
        XCTAssertEqual(KeepAwakePolicy.evaluate(charging, battery: battery, now: 0).reason, .unplugged)
        var timed = on
        timed.until = 100
        let expired = KeepAwakePolicy.evaluate(timed, battery: battery, now: 100)
        XCTAssertEqual(expired.reason, .expired)
        XCTAssertFalse(expired.settings.enabled)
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
