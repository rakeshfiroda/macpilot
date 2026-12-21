import AgentCore
import AudioKit
import Foundation
import ProtocolKit
import SecurityKit
import SystemKit
import XCTest

/// Screen on from the phone, the screens' on/off state, and spotting another running MacPilot.
final class ScreenOnTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let now: Int64 = 1_796_317_200_000
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    private func makeRouter(system: FakeSystem) throws -> (CommandRouter, TestPhone, DeviceStateStore) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let store = DeviceStateStore(deviceId: deviceId, sessionEpoch: "e")
        let now = self.now
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: store, audio: FakeAudio(), system: system.services, info: info,
                                   clock: { now })
        return (router, phone, store)
    }

    func testScreenOnWakesTheDisplays() async throws {
        let system = FakeSystem()
        let (router, phone, _) = try makeRouter(system: system)
        _ = await router.start()
        let out = await router.handle(try phone.command("display.wake", [:], deviceId: deviceId, now: now))
        XCTAssertEqual(out.results[0].status, .succeeded)
        XCTAssertEqual(out.results[0].result, ["accepted": true])
        XCTAssertEqual(system.power.displayWakeCalls, 1)
        XCTAssertEqual(system.power.displaySleepCalls, 0)
    }

    func testScreensOffAndOnArePublished() async throws {
        let (router, _, store) = try makeRouter(system: FakeSystem())
        _ = await router.start()
        let initial = await store.value(at: "display.asleep")
        XCTAssertEqual(initial, false)
        let off = await router.setDisplayAsleep(true)
        XCTAssertFalse(off.isEmpty)
        let asleep = await store.value(at: "display.asleep")
        XCTAssertEqual(asleep, true)
        _ = await router.setDisplayAsleep(false)
        let awake = await store.value(at: "display.asleep")
        XCTAssertEqual(awake, false)
    }

    func testScreenOnIsAnOrdinarySceneStep() {
        XCTAssertTrue(AutomationRules.stepTypes.contains("display.wake"))
        XCTAssertFalse(AutomationRules.terminalSteps.contains("display.wake"))
    }

    func testFindsOtherMacPilotCopiesOnly() {
        let found = OtherCopy.find(running: [
            (bundleId: "dev.macpilot.agent", pid: 10, path: "/Applications/MacPilot.app"),
            (bundleId: "dev.macpilot.agent", pid: 42, path: "/Users/r/mac-pilot-github/apps/macos/build/MacPilot.app"),
            (bundleId: "com.google.Chrome", pid: 7, path: "/Applications/Google Chrome.app"),
            (bundleId: nil, pid: 8, path: nil),
        ], ownPid: 10)
        XCTAssertEqual(found, [OtherCopy(pid: 42, path: "/Users/r/mac-pilot-github/apps/macos/build/MacPilot.app")])
        XCTAssertEqual(found[0].displayPath(home: "/Users/r"), "~/mac-pilot-github/apps/macos/build/MacPilot.app")
        XCTAssertEqual(OtherCopy(pid: 1, path: "/Applications/MacPilot.app").displayPath(home: "/Users/r"), "/Applications/MacPilot.app")
        XCTAssertTrue(OtherCopy.find(running: [(bundleId: "dev.macpilot.agent", pid: 10, path: "/x")], ownPid: 10).isEmpty)
    }
}
