import AgentCore
import CryptoKit
import Foundation
import ProtocolKit
import SecurityKit
import SystemKit
import XCTest

final class ManualClock: @unchecked Sendable { var now: Int64 = 1_796_317_200_000 }

final class StepLog: @unchecked Sendable {
    var types: [String] = []
    var failing: Set<String> = []
    var deferredRan = 0
}

private func utc(_ y: Int, _ mo: Int, _ d: Int, _ h: Int, _ mi: Int, tz: String = "UTC") -> Date {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: tz)!
    return cal.date(from: DateComponents(year: y, month: mo, day: d, hour: h, minute: mi))!
}

private func ms(_ date: Date) -> Int64 { Int64(date.timeIntervalSince1970 * 1000) }

let sceneA = "11111111-2222-4333-8444-555555555555"
let scheduleA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"

func scene(_ steps: [SceneStep], id: String = sceneA, name: String = "Focus") -> AutomationScene {
    AutomationScene(id: id, name: name, icon: "moon", steps: steps)
}

final class ScheduleMathTests: XCTestCase {
    func testWeekdaysSkipTheWeekend() {
        let t = ScheduleTrigger(kind: .time, at: "07:30", days: [1, 2, 3, 4, 5], timeZone: "Europe/Berlin")
        // Friday 2026-12-04 08:00 Berlin -> Monday 2026-12-07 07:30 Berlin.
        let next = ScheduleMath.nextFire(t, after: utc(2026, 12, 4, 8, 0, tz: "Europe/Berlin"))
        XCTAssertEqual(next, utc(2026, 12, 7, 7, 30, tz: "Europe/Berlin"))
    }

    func testSpringForwardMovesToTheNextValidTime() throws {
        // 02:30 does not exist in New York on 2026-03-08.
        let t = ScheduleTrigger(kind: .time, at: "02:30", timeZone: "America/New_York")
        let next = try XCTUnwrap(ScheduleMath.nextFire(t, after: utc(2026, 3, 8, 0, 0, tz: "America/New_York")))
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "America/New_York")!
        XCTAssertEqual(cal.component(.day, from: next), 8)
        XCTAssertEqual(cal.component(.hour, from: next), 3)
    }

    func testFallBackFiresOnceAtTheFirstOccurrence() throws {
        // 01:30 happens twice in New York on 2026-11-01; the first is 05:30 UTC.
        let t = ScheduleTrigger(kind: .time, at: "01:30", timeZone: "America/New_York")
        let first = try XCTUnwrap(ScheduleMath.nextFire(t, after: utc(2026, 11, 1, 4, 0)))
        XCTAssertEqual(first, utc(2026, 11, 1, 5, 30))
        let second = try XCTUnwrap(ScheduleMath.nextFire(t, after: first))
        XCTAssertEqual(second, utc(2026, 11, 2, 6, 30)) // next day, standard time
    }

    func testOneOffDate() {
        let t = ScheduleTrigger(kind: .time, at: "09:00", date: "2026-12-24", timeZone: "UTC")
        XCTAssertEqual(ScheduleMath.nextFire(t, after: utc(2026, 12, 1, 0, 0)), utc(2026, 12, 24, 9, 0))
        XCTAssertNil(ScheduleMath.nextFire(t, after: utc(2026, 12, 25, 0, 0)))
    }

    func testWindowCanCrossMidnight() {
        let utcZone = TimeZone(identifier: "UTC")!
        XCTAssertTrue(ScheduleMath.inWindow(start: "22:00", end: "06:00", now: utc(2026, 1, 1, 23, 0), timeZone: utcZone))
        XCTAssertTrue(ScheduleMath.inWindow(start: "22:00", end: "06:00", now: utc(2026, 1, 1, 5, 59), timeZone: utcZone))
        XCTAssertFalse(ScheduleMath.inWindow(start: "22:00", end: "06:00", now: utc(2026, 1, 1, 12, 0), timeZone: utcZone))
        XCTAssertTrue(ScheduleMath.inWindow(start: "09:00", end: "17:00", now: utc(2026, 1, 1, 9, 0), timeZone: utcZone))
    }
}

final class AutomationRulesTests: XCTestCase {
    func testSameRulesAsThePhone() {
        let bad = scene([
            SceneStep(type: "system.sleep"),
            SceneStep(type: "audio.output.setVolume", payload: ["volume": 200]),
            SceneStep(type: "automation.wait", payload: ["seconds": 31]),
            SceneStep(type: "apps.forceQuit", payload: ["bundleId": "com.apple.Safari"]),
        ])
        XCTAssertEqual(AutomationRules.problems(bad), [
            "Step 1: sleep must be the last step.",
            "Step 2: settings are not valid.",
            "Step 3: wait 1 to 30 seconds.",
            "Step 4: not allowed in a scene.",
        ])
        let waits = scene([30, 30, 1].map { SceneStep(type: "automation.wait", payload: ["seconds": .number(Double($0))]) })
        XCTAssertEqual(AutomationRules.problems(waits), ["Waits add up to more than 60 seconds."])
        let good = scene([SceneStep(type: "media.pause"), SceneStep(type: "system.sleep")])
        XCTAssertEqual(AutomationRules.problems(good), [])
        XCTAssertTrue(AutomationRules.isHighRisk(good))
        XCTAssertFalse(AutomationRules.isHighRisk(scene([SceneStep(type: "system.lock")])))
    }
}

final class AutomationEngineTests: XCTestCase {
    private func engine(_ clock: ManualClock, _ log: StepLog) async -> AutomationEngine {
        let e = AutomationEngine(file: nil, clock: { clock.now })
        await e.configure(executor: { type, _ in
            log.types.append(type.rawValue)
            if log.failing.contains(type.rawValue) { return StepOutcome(ok: false, code: "FAILED", message: "No.") }
            if type == .systemSleep { return StepOutcome(ok: true, deferred: { log.deferredRan += 1 }) }
            return StepOutcome(ok: true)
        }, onChange: {})
        return e
    }

    func testSaveChecksRevisionAndRules() async throws {
        let e = await engine(ManualClock(), StepLog())
        let r1 = try await e.saveScene(scene([SceneStep(type: "media.pause")]), baseRevision: 0)
        XCTAssertEqual(r1, 1)
        do { try await e.saveScene(scene([SceneStep(type: "media.pause")]), baseRevision: 0); XCTFail() } catch {
            XCTAssertEqual(error as? AutomationError, .conflict)
        }
        do { try await e.saveScene(scene([SceneStep(type: "automation.wait", payload: ["seconds": 99])]), baseRevision: 1); XCTFail() } catch {
            XCTAssertEqual(error as? AutomationError, .invalid("Step 1: wait 1 to 30 seconds."))
        }
        let s = Schedule(id: scheduleA, name: "Morning", sceneId: sceneA, trigger: ScheduleTrigger(kind: .wake))
        _ = try await e.saveSchedule(s, baseRevision: 1)
        do { try await e.deleteScene(id: sceneA, baseRevision: 2); XCTFail() } catch {
            XCTAssertEqual(error as? AutomationError, .inUse("Morning"))
        }
        let list = await e.listJSON()
        XCTAssertEqual(list["revision"], 2)
        XCTAssertEqual(list["scenes"]?.arrayValue?.count, 1)
        XCTAssertEqual(list["schedules"]?.arrayValue?.first?["needsApproval"], false)
    }

    func testRunStopsAtAFailureUnlessTheStepContinues() async throws {
        let log = StepLog()
        log.failing = ["system.lock"]
        let e = await engine(ManualClock(), log)
        try await e.saveScene(scene([
            SceneStep(type: "media.pause"), SceneStep(type: "system.lock"), SceneStep(type: "audio.output.mute"),
        ]), baseRevision: 0)
        _ = try await e.run(sceneId: sceneA, source: .phone)
        await e.waitForRuns()
        var run = await e.runs[0]
        XCTAssertEqual(run.status, .partial)
        XCTAssertEqual(run.steps.map(\.status), ["succeeded", "failed", "skipped"])
        XCTAssertEqual(log.types, ["media.pause", "system.lock"])

        try await e.saveScene(scene([
            SceneStep(type: "system.lock", continueOnError: true), SceneStep(type: "audio.output.mute"),
        ]), baseRevision: 1)
        _ = try await e.run(sceneId: sceneA, source: .phone)
        await e.waitForRuns()
        run = await e.runs[0]
        XCTAssertEqual(run.status, .partial)
        XCTAssertEqual(run.steps.map(\.status), ["failed", "succeeded"])
        XCTAssertEqual(run.message, "No.")
    }

    func testSleepScenesNeedConfirmationAndSleepComesAfterTheRecord() async throws {
        let log = StepLog()
        let e = await engine(ManualClock(), log)
        try await e.saveScene(scene([SceneStep(type: "media.pause"), SceneStep(type: "system.sleep")]), baseRevision: 0)
        do { _ = try await e.run(sceneId: sceneA, source: .phone); XCTFail() } catch {
            XCTAssertEqual(error as? AutomationError, .confirmationRequired)
        }
        _ = try await e.run(sceneId: sceneA, source: .phone, confirmed: true)
        await e.waitForRuns()
        let status = await e.runs[0].status
        XCTAssertEqual(status, .succeeded)
        XCTAssertEqual(log.deferredRan, 1)
    }

    func testOneRunPerSceneAndCancel() async throws {
        let e = await engine(ManualClock(), StepLog())
        try await e.saveScene(scene([SceneStep(type: "automation.wait", payload: ["seconds": 30]), SceneStep(type: "media.pause")]), baseRevision: 0)
        let runId = try await e.run(sceneId: sceneA, source: .phone)
        do { _ = try await e.run(sceneId: sceneA, source: .phone); XCTFail() } catch {
            XCTAssertEqual(error as? AutomationError, .alreadyRunning)
        }
        let state = await e.stateChanges()
        XCTAssertEqual(state["automation.running"]?["sceneName"], "Focus")
        let cancelled = await e.cancel(runId: runId)
        XCTAssertTrue(cancelled)
        await e.waitForRuns()
        let run = await e.runs[0]
        XCTAssertEqual(run.status, .cancelled)
        XCTAssertEqual(run.steps.map(\.status), ["cancelled", "cancelled"])
        let after = await e.stateChanges()
        XCTAssertEqual(after["automation.running"], .null)
        XCTAssertEqual(after["automation.lastRun"]?["status"], "cancelled")
    }

    func testTimeScheduleFiresOnceAndMissedTimesAreRecorded() async throws {
        let clock = ManualClock()
        clock.now = ms(utc(2026, 12, 5, 6, 0))
        let log = StepLog()
        let e = await engine(clock, log)
        try await e.saveScene(scene([SceneStep(type: "media.pause")]), baseRevision: 0)
        var s = Schedule(id: scheduleA, sceneId: sceneA, trigger: ScheduleTrigger(kind: .time, at: "07:00", timeZone: "UTC"))
        _ = try await e.saveSchedule(s, baseRevision: 1)
        await e.tick()
        XCTAssertEqual(log.types, [])
        let next = await e.nextRun(s)
        XCTAssertEqual(next, ms(utc(2026, 12, 5, 7, 0)))

        clock.now = ms(utc(2026, 12, 5, 7, 0)) + 20_000
        await e.tick()
        await e.waitForRuns()
        await e.tick()
        XCTAssertEqual(log.types, ["media.pause"])
        var runs = await e.runs
        XCTAssertEqual(runs[0].source, .schedule)
        XCTAssertEqual(runs[0].scheduleId, scheduleA)

        // Asleep through the next 07:00: recorded as missed, not run.
        clock.now = ms(utc(2026, 12, 6, 9, 0))
        await e.tick()
        runs = await e.runs
        XCTAssertEqual(runs[0].status, .skipped)
        XCTAssertEqual(log.types.count, 1)

        // With "run on wake", a time missed by under 6 hours runs once.
        s.missed = .runOnWake
        _ = try await e.saveSchedule(s, baseRevision: 2)
        clock.now = ms(utc(2026, 12, 7, 8, 0))
        await e.didWake()
        await e.waitForRuns()
        runs = await e.runs
        XCTAssertEqual(runs[0].status, .succeeded)
        XCTAssertEqual(runs[0].message, "Ran late: the Mac was asleep or off at the scheduled time.")
        XCTAssertEqual(log.types.count, 2)
    }

    func testRunsAndMissingApprovalsAreReportedForNotifications() async throws {
        final class Sink: @unchecked Sendable { var events: [PushEvent] = [] }
        let sink = Sink()
        let clock = ManualClock()
        clock.now = ms(utc(2026, 12, 5, 22, 0))
        let log = StepLog()
        log.failing = ["media.pause"]
        let e = await engine(clock, log)
        await e.setEventSink { sink.events.append($0) }
        try await e.saveScene(scene([SceneStep(type: "media.pause")]), baseRevision: 0)
        _ = try await e.run(sceneId: sceneA, source: .phone)
        await e.waitForRuns()
        XCTAssertEqual(sink.events, [.automationRun(scene: "Focus", trigger: .phone, outcome: .failed)])

        // A schedule that came due without approval: one reminder, not one per check.
        let sleepScene = "99999999-2222-4333-8444-555555555555"
        try await e.saveScene(scene([SceneStep(type: "system.sleep")], id: sleepScene, name: "Bedtime"), baseRevision: 1)
        let s = Schedule(id: scheduleA, sceneId: sleepScene, trigger: ScheduleTrigger(kind: .time, at: "23:00", timeZone: "UTC"))
        _ = try await e.saveSchedule(s, baseRevision: 2)
        await e.tick()
        clock.now = ms(utc(2026, 12, 5, 23, 0)) + 1000
        await e.tick()
        await e.tick()
        XCTAssertEqual(sink.events.last, .approvalNeeded(schedule: "Bedtime"))
        XCTAssertEqual(sink.events.count, 2)
        XCTAssertEqual(log.types, ["media.pause"])
    }

    func testHighRiskSchedulesWaitForApprovalOnTheMac() async throws {
        let clock = ManualClock()
        clock.now = ms(utc(2026, 12, 5, 22, 0))
        let log = StepLog()
        let e = await engine(clock, log)
        try await e.saveScene(scene([SceneStep(type: "system.sleep")]), baseRevision: 0)
        let s = Schedule(id: scheduleA, sceneId: sceneA, trigger: ScheduleTrigger(kind: .time, at: "23:00", timeZone: "UTC"))
        let saved = try await e.saveSchedule(s, baseRevision: 1)
        XCTAssertTrue(saved.needsApproval)
        var state = await e.stateChanges()
        XCTAssertEqual(state["automation.awaitingApproval"], 1)
        clock.now = ms(utc(2026, 12, 5, 23, 0)) + 1000
        await e.tick()
        XCTAssertEqual(log.types, [])

        await e.approve(scheduleId: scheduleA)
        state = await e.stateChanges()
        XCTAssertEqual(state["automation.awaitingApproval"], 0)
        clock.now = ms(utc(2026, 12, 6, 23, 0)) + 1000
        await e.tick()
        await e.waitForRuns()
        XCTAssertEqual(log.types, ["system.sleep"])

        // Editing the scene from a phone needs a new approval.
        try await e.saveScene(scene([SceneStep(type: "media.pause"), SceneStep(type: "system.sleep")]), baseRevision: 3)
        let again = await e.needsApproval(s)
        XCTAssertTrue(again)
    }

    func testEventsFireOnEdgesWithCooldownAndLoopGuard() async throws {
        let clock = ManualClock()
        let log = StepLog()
        let e = await engine(clock, log)
        try await e.saveScene(scene([SceneStep(type: "media.pause")]), baseRevision: 0)
        _ = try await e.saveSchedule(Schedule(id: scheduleA, sceneId: sceneA, trigger: ScheduleTrigger(kind: .battery, batteryBelow: 20),
                                              cooldownMinutes: 10), baseRevision: 1)
        func ctx(_ percent: Int, plugged: Bool = false, apps: Set<String> = []) -> AutomationContext {
            AutomationContext(battery: BatteryStatus(percent: percent, charging: plugged, pluggedIn: plugged, minutesRemaining: nil),
                              runningApps: apps, mediaPlaying: false)
        }
        await e.observe(ctx(25)) // baseline
        await e.observe(ctx(21))
        XCTAssertEqual(log.types, [])
        await e.observe(ctx(19))
        await e.waitForRuns()
        XCTAssertEqual(log.types, ["media.pause"])

        // Crossing again inside the cooldown (and right after a run) does nothing.
        clock.now += 60_000
        await e.observe(ctx(22, plugged: true))
        await e.observe(ctx(18))
        XCTAssertEqual(log.types.count, 1)
        clock.now += 11 * 60_000
        await e.observe(ctx(22))
        await e.observe(ctx(18))
        await e.waitForRuns()
        XCTAssertEqual(log.types.count, 2)
    }

    func testAppLaunchedWithConditionAndPersistence() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("automations-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: file) }
        let clock = ManualClock()
        let log = StepLog()
        do {
            let e = AutomationEngine(file: file, clock: { clock.now })
            try await e.saveScene(scene([SceneStep(type: "audio.output.mute")]), baseRevision: 0)
            _ = try await e.saveSchedule(Schedule(id: scheduleA, sceneId: sceneA,
                                                  trigger: ScheduleTrigger(kind: .appLaunched, bundleId: "us.zoom.xos"),
                                                  conditions: ScheduleConditions(onlyWhileCharging: true)), baseRevision: 1)
        }
        let e = AutomationEngine(file: file, clock: { clock.now })
        await e.configure(executor: { type, _ in log.types.append(type.rawValue); return StepOutcome(ok: true) }, onChange: {})
        let revision = await e.revision
        XCTAssertEqual(revision, 2)
        let battery = BatteryStatus(percent: 50, charging: false, pluggedIn: false, minutesRemaining: nil)
        await e.observe(AutomationContext(battery: battery, runningApps: [], mediaPlaying: false))
        await e.observe(AutomationContext(battery: battery, runningApps: ["us.zoom.xos"], mediaPlaying: false))
        XCTAssertEqual(log.types, []) // not charging
        var plugged = battery
        plugged.pluggedIn = true
        await e.observe(AutomationContext(battery: plugged, runningApps: [], mediaPlaying: false))
        await e.observe(AutomationContext(battery: plugged, runningApps: ["us.zoom.xos"], mediaPlaying: false))
        await e.waitForRuns()
        XCTAssertEqual(log.types, ["audio.output.mute"])
    }
}

final class FakeClipboard: ClipboardSystem, @unchecked Sendable {
    var content: ClipboardContent = .text("copied on the Mac")
    var written: [String] = []
    func readText() -> ClipboardContent { content }
    func writeText(_ text: String) throws { written.append(text) }
}

final class FakeHistory: ClipboardHistorySource, @unchecked Sendable {
    var items: [ClipboardHistoryItem] = []
    func recent() -> [ClipboardHistoryItem] { items }
}

final class FakeOpener: URLOpener, @unchecked Sendable {
    var opened: [URL] = []
    func open(_ url: URL) throws { opened.append(url) }
}

final class Phase5RouterTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let now: Int64 = 1_796_317_200_000
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    private func make(audio: FakeAudio = FakeAudio(), clipboard: FakeClipboard = FakeClipboard(), opener: FakeOpener = FakeOpener(),
                      policy: ClipboardPolicy = ClipboardPolicy(), history: FakeHistory = FakeHistory()) throws -> (CommandRouter, TestPhone) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let sys = FakeSystem()
        let services = SystemServices(power: sys.power, keys: sys.keys, monitor: sys.monitor, apps: sys.apps, browser: sys.browser,
                                      clipboard: clipboard, urls: opener, clipboardHistory: history)
        let now = self.now
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: DeviceStateStore(deviceId: deviceId, sessionEpoch: "e"), audio: audio, system: services,
                                   info: info, clipboardPolicy: policy, clock: { now })
        return (router, phone)
    }

    private func run(_ r: CommandRouter, _ p: TestPhone, _ type: String, _ payload: JSONValue = [:], id: String = UUID().uuidString.lowercased()) async throws -> CommandResult {
        let out = await r.handle(try p.command(type, payload, deviceId: deviceId, now: now, id: id))
        return out.results[0]
    }

    func testSceneSavedAndRunThroughTheSameHandlers() async throws {
        let audio = FakeAudio()
        let (router, phone) = try make(audio: audio)
        let snap = await router.start()
        XCTAssertEqual(snap.json["state"]?["automation"]?["revision"], 0)
        XCTAssertEqual(snap.json["state"]?["capabilities"]?["automation.scenes"]?["enabled"], true)
        XCTAssertEqual(snap.json["state"]?["capabilities"]?["clipboard.read"]?["reason"], "OFF_IN_MAC_SETTINGS")

        let sceneJSON: JSONValue = ["id": .string(sceneA), "name": "Quiet", "icon": "moon",
                                    "steps": [["type": "audio.output.setVolume", "payload": ["volume": 15]]]]
        let saved = try await run(router, phone, "automation.saveScene", ["scene": sceneJSON, "baseRevision": 0])
        XCTAssertEqual(saved.status, .succeeded)
        XCTAssertEqual(saved.result?["revision"], 1)
        let stale = try await run(router, phone, "automation.saveScene", ["scene": sceneJSON, "baseRevision": 0])
        XCTAssertEqual(stale.error?.code, "CONFLICT")

        let started = try await run(router, phone, "automation.execute", ["sceneId": .string(sceneA)])
        XCTAssertEqual(started.status, .succeeded)
        XCTAssertNotNil(started.result?["runId"]?.stringValue)
        await router.automation.waitForRuns()
        XCTAssertEqual(audio.setVolumeCalls, [15])
        let list = try await run(router, phone, "automation.list")
        XCTAssertEqual(list.result?["runs"]?.arrayValue?.first?["status"], "succeeded")
    }

    func testQuittingAnAppThatIsAlreadyClosedCountsAsDoneInAScene() async throws {
        let audio = FakeAudio()
        let (router, phone) = try make(audio: audio)
        _ = await router.start()
        // A direct command still says the app isn't running.
        let direct = try await run(router, phone, "apps.quit", ["bundleId": "com.apple.Notes"])
        XCTAssertEqual(direct.error?.code, "APP_NOT_RUNNING")

        let sceneJSON: JSONValue = ["id": .string(sceneA), "name": "Game Mode", "icon": "gamepad",
                                    "steps": [["type": "apps.quit", "payload": ["bundleId": "com.apple.Notes"]],
                                              ["type": "audio.output.setVolume", "payload": ["volume": 90]]]]
        let saved = try await run(router, phone, "automation.saveScene", ["scene": sceneJSON, "baseRevision": 0])
        XCTAssertEqual(saved.status, .succeeded)
        _ = try await run(router, phone, "automation.execute", ["sceneId": .string(sceneA)])
        await router.automation.waitForRuns()
        XCTAssertEqual(audio.setVolumeCalls, [90])
        let list = try await run(router, phone, "automation.list")
        XCTAssertEqual(list.result?["runs"]?.arrayValue?.first?["status"], "succeeded")
    }

    func testClipboardReadIsOffByDefaultAndEncryptedWhenOn() async throws {
        let clipboard = FakeClipboard()
        let phoneKey = P256.KeyAgreement.PrivateKey()
        let pub = JSONValue.string(Base64URL.encode(phoneKey.publicKey.x963Representation))
        var (router, phone) = try make(clipboard: clipboard)
        _ = await router.start()
        let off = try await run(router, phone, "clipboard.read", ["publicKey": pub])
        XCTAssertEqual(off.status, .rejected)
        XCTAssertEqual(off.error?.code, "DISABLED_ON_MAC")

        (router, phone) = try make(clipboard: clipboard, policy: ClipboardPolicy(phonesCanSend: true, phonesCanRead: true))
        _ = await router.start()
        let id = UUID().uuidString.lowercased()
        let read = try await run(router, phone, "clipboard.read", ["publicKey": pub], id: id)
        XCTAssertEqual(read.status, .succeeded)
        XCTAssertNil(read.result?["text"])
        let text = try SealedReply.open(try XCTUnwrap(read.result?["box"]?.stringValue),
                                        from: try XCTUnwrap(read.result?["publicKey"]?.stringValue), with: phoneKey,
                                        context: try XCTUnwrap(pub.stringValue))
        XCTAssertEqual(text, "copied on the Mac")

        clipboard.content = .privateItem
        let priv = try await run(router, phone, "clipboard.read", ["publicKey": pub])
        XCTAssertEqual(priv.error?.code, "CLIPBOARD_PRIVATE")
    }

    func testClipboardHistoryNeedsBothSwitchesAndIsEncrypted() async throws {
        let history = FakeHistory()
        history.items = [ClipboardHistoryItem(text: "newest", at: 2), ClipboardHistoryItem(text: "older", at: 1)]
        let phoneKey = P256.KeyAgreement.PrivateKey()
        let pub = JSONValue.string(Base64URL.encode(phoneKey.publicKey.x963Representation))

        // Reading on but history off: refused, and the capability says why.
        var (router, phone) = try make(policy: ClipboardPolicy(phonesCanSend: true, phonesCanRead: true), history: history)
        let snap = await router.start()
        XCTAssertEqual(snap.json["state"]?["capabilities"]?["clipboard.history"]?["reason"], "OFF_IN_MAC_SETTINGS")
        let off = try await run(router, phone, "clipboard.history", ["publicKey": pub])
        XCTAssertEqual(off.error?.code, "DISABLED_ON_MAC")

        (router, phone) = try make(policy: ClipboardPolicy(phonesCanSend: true, phonesCanRead: true, keepsHistory: true), history: history)
        _ = await router.start()
        let got = try await run(router, phone, "clipboard.history", ["publicKey": pub])
        XCTAssertEqual(got.status, .succeeded)
        XCTAssertEqual(got.result?["count"], 2)
        let json = try SealedReply.open(try XCTUnwrap(got.result?["box"]?.stringValue),
                                        from: try XCTUnwrap(got.result?["publicKey"]?.stringValue), with: phoneKey,
                                        context: try XCTUnwrap(pub.stringValue))
        let list = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(json.utf8)) as? [[String: Any]])
        XCTAssertEqual(list.map { $0["text"] as? String }, ["newest", "older"])

        history.items = []
        let empty = try await run(router, phone, "clipboard.history", ["publicKey": pub])
        XCTAssertEqual(empty.result?["count"], 0)
        XCTAssertNil(empty.result?["box"])
    }

    func testClipboardHistoryBuffer() {
        var b = ClipboardHistoryBuffer()
        b.record("a", at: 1)
        b.record("  ", at: 2) // blank: ignored
        b.record("b", at: 3)
        b.record("a", at: 4) // copied again: moves to the top
        XCTAssertEqual(b.items.map(\.text), ["a", "b"])
        for i in 0 ..< 30 { b.record("item \(i)", at: Int64(10 + i)) }
        XCTAssertEqual(b.items.count, ClipboardHistoryBuffer.maxItems)
        XCTAssertEqual(b.items.first?.text, "item 29")
        b.clear()
        XCTAssertTrue(b.items.isEmpty)

        let long = ClipboardHistoryItem(text: String(repeating: "x", count: 5000), at: 1)
        let fitted = ClipboardHistoryBuffer.fit([long, long, long], byteBudget: 9000, perItem: 4000)
        XCTAssertEqual(fitted.items.count, 2)
        XCTAssertTrue(fitted.items[0].cut)
        XCTAssertTrue(fitted.truncated)
    }

    func testClipboardWriteAndOpenURL() async throws {
        let clipboard = FakeClipboard()
        let opener = FakeOpener()
        let (router, phone) = try make(clipboard: clipboard, opener: opener)
        _ = await router.start()
        let w = try await run(router, phone, "clipboard.write", ["text": "hello"])
        XCTAssertEqual(w.result?["characters"], 5)
        XCTAssertEqual(clipboard.written, ["hello"])
        let o = try await run(router, phone, "system.openURL", ["url": "https://example.com/x"])
        XCTAssertEqual(o.status, .succeeded)
        XCTAssertEqual(opener.opened.map(\.absoluteString), ["https://example.com/x"])
        let bad = try await run(router, phone, "system.openURL", ["url": "file:///etc/passwd"])
        XCTAssertEqual(bad.status, .rejected)
        XCTAssertTrue(opener.opened.count == 1)
    }
}
