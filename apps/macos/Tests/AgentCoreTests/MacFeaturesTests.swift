import AgentCore
import AudioKit
import Foundation
import ProtocolKit
import SecurityKit
import SystemKit
import XCTest

/// Audit batch 3: remembered volume, Dark / Light mode, battery health, busiest apps.
final class MacFeaturesTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let now: Int64 = 1_796_317_200_000
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    private func makeRouter(audio: FakeAudio, system: FakeSystem) throws -> (CommandRouter, TestPhone) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let now = self.now
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: DeviceStateStore(deviceId: deviceId, sessionEpoch: "e"),
                                   audio: audio, system: system.services, info: info, clock: { now })
        return (router, phone)
    }

    private func run(_ r: CommandRouter, _ p: TestPhone, _ type: String, _ payload: JSONValue = [:]) async throws -> RouterOutput {
        await r.handle(try p.command(type, payload, deviceId: deviceId, now: now))
    }

    func testRestoreBeforeSaveIsRefusedWithAClearMessage() async throws {
        let (router, phone) = try makeRouter(audio: FakeAudio(), system: FakeSystem())
        _ = await router.start()
        let out = try await run(router, phone, "audio.output.restoreVolume")
        XCTAssertEqual(out.results[0].status, .rejected)
        XCTAssertEqual(out.results[0].error?.code, "NOTHING_SAVED")
    }

    func testSaveThenRestorePutsVolumeAndMuteBack() async throws {
        let audio = FakeAudio()
        let system = FakeSystem()
        let (router, phone) = try makeRouter(audio: audio, system: system)
        _ = await router.start()
        audio.status.volume = 35
        audio.status.muted = true
        let saved = try await run(router, phone, "audio.output.saveVolume")
        XCTAssertEqual(saved.results[0].status, .succeeded)
        XCTAssertEqual(saved.results[0].result?["volume"], 35)
        XCTAssertEqual(saved.results[0].result?["muted"], true)
        XCTAssertEqual(system.savedVolume.load(), SavedVolume(volume: 35, muted: true))

        audio.status.volume = 90
        audio.status.muted = false
        let restored = try await run(router, phone, "audio.output.restoreVolume")
        XCTAssertEqual(restored.results[0].status, .succeeded)
        XCTAssertEqual(audio.status.volume, 35)
        XCTAssertEqual(audio.status.muted, true)
        XCTAssertEqual(restored.results[0].result?["volume"], 35)
        XCTAssertFalse(restored.state.isEmpty)
    }

    func testSaveAndRestoreAreSceneSteps() {
        let scene = AutomationScene(id: "s", name: "Game", icon: "bolt", steps: [
            SceneStep(type: "audio.output.saveVolume", payload: [:]),
            SceneStep(type: "system.setAppearance", payload: ["mode": "dark"]),
            SceneStep(type: "audio.output.restoreVolume", payload: [:]),
        ])
        XCTAssertEqual(AutomationRules.problems(scene), [])
        let bad = AutomationScene(id: "s", name: "Game", icon: "bolt", steps: [
            SceneStep(type: "system.setAppearance", payload: ["mode": "sepia"]),
        ])
        XCTAssertEqual(AutomationRules.problems(bad), ["Step 1: settings are not valid."])
    }

    func testAppearanceSwitchesAndIsPublished() async throws {
        let system = FakeSystem()
        let (router, phone) = try makeRouter(audio: FakeAudio(), system: system)
        let snap = await router.start()
        XCTAssertEqual(snap.json["state"]?["display"]?["appearance"], "light")
        XCTAssertEqual(snap.json["state"]?["capabilities"]?["display.appearance"]?["enabled"], true)
        let out = try await run(router, phone, "system.setAppearance", ["mode": "dark"])
        XCTAssertEqual(out.results[0].status, .succeeded)
        XCTAssertEqual(out.results[0].result?["mode"], "dark")
        XCTAssertEqual(system.appearance.sets, [.dark])
        guard case .patch(_, _, _, _, let changes)? = out.state.first else { return XCTFail("expected a patch") }
        XCTAssertEqual(changes["display.appearance"], "dark")
    }

    func testAppearanceRefusedByMacOSAsksForAutomationPermission() async throws {
        let system = FakeSystem()
        system.appearance.denied = true
        let (router, phone) = try makeRouter(audio: FakeAudio(), system: system)
        _ = await router.start()
        let out = try await run(router, phone, "system.setAppearance", ["mode": "dark"])
        XCTAssertEqual(out.results[0].status, .permissionDenied)
        XCTAssertEqual(out.results[0].error?.code, "PERMISSION_REQUIRED")
        XCTAssertTrue(out.results[0].error?.message.contains("Automation") ?? false)
        XCTAssertEqual(MacAppearanceSystem.error(forAppleScriptError: -1743), .automationDenied)
        XCTAssertEqual(MacAppearanceSystem.error(forAppleScriptError: -600), .failed("macOS could not change the appearance."))
    }

    func testAppearanceCapabilityReasons() {
        let audio = AudioEndpointStatus(deviceId: "a", deviceName: "A", volume: 1, muted: false, volumeSettable: true, muteSettable: true)
        func cap(_ a: AppearanceAvailability) -> JSONValue? {
            StateMapping.capabilities(CapabilityInputs(output: audio, input: audio, accessibility: true,
                                                       hasBuiltInDisplay: true, paused: false, appearance: a))["display.appearance"]
        }
        XCTAssertEqual(cap(.ready)?["enabled"], true)
        XCTAssertEqual(cap(.permissionRequired)?["reason"], "PERMISSION_REQUIRED")
        XCTAssertEqual(cap(.unavailable)?["supported"], false)
    }

    func testBatteryHealthParsing() {
        // Apple silicon: MaxCapacity is a percentage, AppleRawMaxCapacity is mAh.
        let m1 = BatteryHealth.parse(["MaxCapacity": 100, "AppleRawMaxCapacity": 4_382, "DesignCapacity": 4_790, "CycleCount": 212])
        XCTAssertEqual(m1.healthPercent, 91)
        XCTAssertEqual(m1.cycleCount, 212)
        // Intel: MaxCapacity in mAh.
        XCTAssertEqual(BatteryHealth.parse(["MaxCapacity": 5_000, "DesignCapacity": 6_000]).healthPercent, 83)
        XCTAssertNil(BatteryHealth.parse(["MaxCapacity": 100, "DesignCapacity": 4_790]).healthPercent)
        XCTAssertNil(BatteryHealth.parse(["AppleRawMaxCapacity": 4_000]).healthPercent)
        XCTAssertNil(BatteryHealth.parse([:]).cycleCount)
    }

    func testBatteryHealthIsPublished() {
        let state = StateMapping.power(battery: BatteryStatus(percent: 50, charging: false, pluggedIn: false, minutesRemaining: nil,
                                                              healthPercent: 91, cycleCount: 212),
                                       thermal: .nominal, keepAwake: KeepAwakePolicy.evaluate(.off, battery: nil, now: 0))
        XCTAssertEqual(state["power.battery"]?["healthPercent"], 91)
        XCTAssertEqual(state["power.battery"]?["cycleCount"], 212)
    }

    func testTopAppsFoldHelpersIntoTheirApp() {
        XCTAssertEqual(TopAppsMath.displayName(path: "/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)"), "Google Chrome")
        XCTAssertEqual(TopAppsMath.displayName(path: "/usr/libexec/trustd"), "trustd")
        let s: UInt64 = 1_000_000_000
        let procs = [
            ProcessUsage(pid: 1, path: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", cpuTimeNs: 10 * s, footprintBytes: 300),
            ProcessUsage(pid: 2, path: "/Applications/Google Chrome.app/Contents/Frameworks/X.framework/Helpers/Helper.app/Contents/MacOS/Helper", cpuTimeNs: 20 * s, footprintBytes: 700),
            ProcessUsage(pid: 3, path: "/Applications/Notes.app/Contents/MacOS/Notes", cpuTimeNs: 5 * s, footprintBytes: 5_000),
            ProcessUsage(pid: 4, path: "/usr/libexec/new", cpuTimeNs: 99 * s, footprintBytes: 1),
        ]
        // 8 cores over 1 s = 8 s of capacity. Chrome used 1 s + 1 s = 25%; Notes 0.4 s = 5%.
        let previous: [Int32: UInt64] = [1: 9 * s, 2: 19 * s, 3: 5 * s - 400_000_000]
        let top = TopAppsMath.rank(procs, previous: previous, elapsedNs: s, cores: 8)
        XCTAssertEqual(top.map(\.name), ["Google Chrome", "Notes", "new"])
        XCTAssertEqual(top[0].cpuPercent, 25)
        XCTAssertEqual(top[0].memoryBytes, 1_000)
        XCTAssertEqual(top[1].cpuPercent, 5)
        XCTAssertEqual(top[2].cpuPercent, 0)  // first time seen: no CPU figure yet
        let many = (0..<9).map { ProcessUsage(pid: Int32($0), path: "/bin/p\($0)", cpuTimeNs: 0, footprintBytes: UInt64($0)) }
        XCTAssertEqual(TopAppsMath.rank(many, previous: [:], elapsedNs: 0, cores: 8).count, 5)
    }

    func testTopAppsArePublishedWithinTheSchemaLimits() {
        var sample = MonitorSample(cpuPercent: 10, memoryUsedBytes: 1, memoryTotalBytes: 2, memoryPressure: "normal",
                                   diskFreeBytes: nil, diskTotalBytes: nil, uptimeSeconds: 1)
        sample.topApps = [TopApp(name: String(repeating: "a", count: 200), cpuPercent: 140, memoryBytes: 5)]
        let out = StateMapping.monitor(sample, live: true, at: 1)
        let first = out["monitor.topApps"]?.arrayValue?.first
        XCTAssertEqual(first?["name"]?.stringValue?.count, 120)
        XCTAssertEqual(first?["cpuPercent"], 100)
        XCTAssertEqual(first?["memoryBytes"], 5)
    }
}
