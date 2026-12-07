import AgentCore
import Foundation
import ProtocolKit
import SystemKit
import XCTest

final class PushEventTests: XCTestCase {
    private func battery(_ percent: Int, plugged: Bool = false) -> BatteryStatus {
        BatteryStatus(percent: percent, charging: plugged, pluggedIn: plugged, minutesRemaining: nil)
    }

    /// The same JSON the server's MacEvent schema is tested against (contracts/fixtures/push-events.json).
    func testEventsMatchTheSharedFixture() throws {
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        let fx = try XCTUnwrap(JSONValue.parse(try Data(contentsOf: url.appendingPathComponent("contracts/fixtures/push-events.json"))))
        guard case .array(let expected)? = fx["events"] else { return XCTFail("shape") }
        let made: [PushEvent] = [
            .automationRun(scene: "Evening", trigger: .schedule, outcome: .succeeded),
            .automationRun(scene: "Focus", trigger: .phone, outcome: .failed),
            .approvalNeeded(schedule: "Night shutdown"),
            .batteryLow(percent: 38),
            .commandRefused(reason: .replayed, count: 3),
        ]
        XCTAssertEqual(made.map(\.json), expected)
    }

    func testNamesAreCleanedForTheServer() {
        XCTAssertEqual(PushEvent.label("  <b>Night\nmode</b> "), "bNightmode/b")
        XCTAssertEqual(PushEvent.label(String(repeating: "x", count: 80)).count, 60)
        XCTAssertEqual(PushEvent.label("\n\t"), "Scene")
    }

    func testRunOutcomes() {
        XCTAssertEqual(PushEvent.run(scene: "A", source: .schedule, status: .partial),
                       .automationRun(scene: "A", trigger: .schedule, outcome: .failed))
        XCTAssertNil(PushEvent.run(scene: "A", source: .schedule, status: .skipped))
        XCTAssertEqual(PushEvent.refusedReason(.invalidSignature), .badSignature)
        XCTAssertNil(PushEvent.refusedReason(.commandExpired))
    }

    func testBatteryAlertFiresOnceUntilReArmed() {
        var a = BatteryAlert(threshold: 40)
        XCTAssertNil(a.observe(battery(55)))
        XCTAssertEqual(a.observe(battery(39)), 39)
        XCTAssertNil(a.observe(battery(38)))
        XCTAssertNil(a.observe(battery(41))) // within hysteresis: still quiet
        XCTAssertNil(a.observe(battery(39)))
        XCTAssertNil(a.observe(battery(30, plugged: true))) // plugged in: re-arms
        XCTAssertEqual(a.observe(battery(30)), 30)
        XCTAssertNil(a.observe(nil))
        var off = BatteryAlert(threshold: 0)
        XCTAssertNil(off.observe(battery(5)))
    }

    func testRefusalsAreCoalesced() {
        var c = RefusalCoalescer()
        let t0: Int64 = 1_000_000
        XCTAssertEqual(c.record(.badSignature, now: t0), .commandRefused(reason: .badSignature, count: 1))
        XCTAssertNil(c.record(.replayed, now: t0 + 1000))
        XCTAssertNil(c.record(.replayed, now: t0 + 2000))
        XCTAssertNil(c.flush(now: t0 + 60_000))
        XCTAssertEqual(c.flush(now: t0 + RefusalCoalescer.windowMs), .commandRefused(reason: .replayed, count: 2))
        XCTAssertNil(c.flush(now: t0 + 2 * RefusalCoalescer.windowMs))
    }

    func testApprovalReminderEveryTwelveHours() {
        var r = ApprovalReminder()
        XCTAssertTrue(r.shouldSend(scheduleId: "a", now: 0))
        XCTAssertFalse(r.shouldSend(scheduleId: "a", now: 3_600_000))
        XCTAssertTrue(r.shouldSend(scheduleId: "b", now: 3_600_000))
        XCTAssertTrue(r.shouldSend(scheduleId: "a", now: ApprovalReminder.intervalMs))
    }
}

final class TimeoutTests: XCTestCase {
    func testSlowWorkGivesTheFallbackInTime() async {
        let start = Date()
        let v = await withTimeout(ms: 100, fallback: "timed out") {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            return "done"
        }
        XCTAssertEqual(v, "timed out")
        XCTAssertLessThan(Date().timeIntervalSince(start), 1.5)
    }

    func testFastWorkReturnsItsValue() async {
        let v = await withTimeout(ms: 2_000, fallback: 0) { 42 }
        XCTAssertEqual(v, 42)
    }
}
