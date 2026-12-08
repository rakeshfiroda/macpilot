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
            .batteryCharged(percent: 100),
            .highCPU(percent: 94, minutes: 5),
            .lowStorage(freeGB: 8),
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

    func testChargedFiresOncePerChargingSession() {
        var a = ChargedAlert(target: 90)
        XCTAssertNil(a.observe(battery(95, plugged: true)))  // started full: not armed
        XCTAssertNil(a.observe(battery(85, plugged: true)))
        XCTAssertEqual(a.observe(battery(90, plugged: true)), 90)
        XCTAssertNil(a.observe(battery(95, plugged: true)))
        XCTAssertNil(a.observe(battery(95)))
        XCTAssertNil(a.observe(battery(96, plugged: true)))  // re-plugged while still full
        XCTAssertNil(a.observe(battery(70)))
        XCTAssertEqual(a.observe(battery(91, plugged: true)), 91)
        var off = ChargedAlert(target: 0)
        XCTAssertNil(off.observe(battery(50, plugged: true)))
        XCTAssertNil(off.observe(battery(100, plugged: true)))
    }

    func testHighCPUNeedsFiveBusyMinutesAndCoolsDown() {
        var a = HighCPUAlert()
        let min: Int64 = 60_000
        for i in 0..<4 { XCTAssertNil(a.observe(minuteAverage: 95, now: Int64(i) * min)) }
        XCTAssertEqual(a.observe(minuteAverage: 90, now: 4 * min), .highCPU(percent: 94, minutes: 5))
        XCTAssertNil(a.observe(minuteAverage: 99, now: 5 * min))  // still busy: not again
        XCTAssertNil(a.observe(minuteAverage: 50, now: 6 * min))  // re-arms
        for i in 7..<12 { XCTAssertNil(a.observe(minuteAverage: 95, now: Int64(i) * min)) }  // within the hour
        XCTAssertNil(a.observe(minuteAverage: 50, now: 12 * min))
        for i in 70..<74 { XCTAssertNil(a.observe(minuteAverage: 95, now: Int64(i) * min)) }
        XCTAssertEqual(a.observe(minuteAverage: 95, now: 74 * min), .highCPU(percent: 95, minutes: 5))  // an hour later
        var b = HighCPUAlert()
        for i in 0..<4 { _ = b.observe(minuteAverage: 95, now: Int64(i) * min) }
        XCTAssertNil(b.observe(minuteAverage: 89, now: 4 * min))  // one quieter minute resets the streak
        var off = HighCPUAlert(enabled: false)
        for i in 0..<6 { XCTAssertNil(off.observe(minuteAverage: 100, now: Int64(i) * min)) }
    }

    func testLowStorageHysteresisAndDailyLimit() {
        var a = LowStorageAlert()
        let gb: Int64 = 1_000_000_000, h: Int64 = 3_600_000
        XCTAssertNil(a.observe(freeBytes: 20 * gb, now: 0))
        XCTAssertEqual(a.observe(freeBytes: 8 * gb + 500_000_000, now: h), .lowStorage(freeGB: 8))
        XCTAssertNil(a.observe(freeBytes: 7 * gb, now: 2 * h))
        XCTAssertNil(a.observe(freeBytes: 12 * gb, now: 3 * h))  // not above 15: still disarmed
        XCTAssertNil(a.observe(freeBytes: 16 * gb, now: 4 * h))
        XCTAssertNil(a.observe(freeBytes: 5 * gb, now: 5 * h))  // re-armed, but within a day
        XCTAssertEqual(a.observe(freeBytes: 5 * gb, now: 26 * h), .lowStorage(freeGB: 5))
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
