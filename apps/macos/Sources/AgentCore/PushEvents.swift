import Foundation
import ProtocolKit
import SystemKit

/// Phase 5 part 2: events this Mac reports to the server, which words the notification and sends
/// it to the owner's phones (`POST /api/v1/devices/<id>/notify`). Only typed fields and a scene or
/// schedule name ever leave the Mac; the shapes match `MacEvent` in apps/web/server/domain/notifications.ts.
public enum PushEvent: Equatable, Sendable {
    public enum Outcome: String, Sendable { case succeeded, failed, cancelled }
    public enum RefusedReason: String, Sendable {
        case badSignature = "BAD_SIGNATURE"
        case replayed = "REPLAYED"
        case untrustedController = "UNTRUSTED_CONTROLLER"
        case expired = "EXPIRED"
    }

    case automationRun(scene: String, trigger: RunSource, outcome: Outcome)
    case approvalNeeded(schedule: String)
    case batteryLow(percent: Int)
    case batteryCharged(percent: Int)
    case highCPU(percent: Int, minutes: Int)
    case lowStorage(freeGB: Int)
    case commandRefused(reason: RefusedReason, count: Int)

    public var json: JSONValue {
        switch self {
        case .automationRun(let scene, let trigger, let outcome):
            return ["type": "automation.run", "scene": .string(Self.label(scene)),
                    "trigger": .string(trigger.rawValue), "outcome": .string(outcome.rawValue)]
        case .approvalNeeded(let schedule):
            return ["type": "automation.approvalNeeded", "schedule": .string(Self.label(schedule))]
        case .batteryLow(let percent):
            return ["type": "battery.low", "percent": .number(Double(min(100, max(0, percent))))]
        case .batteryCharged(let percent):
            return ["type": "battery.charged", "percent": .number(Double(min(100, max(0, percent))))]
        case .highCPU(let percent, let minutes):
            return ["type": "system.highCPU", "percent": .number(Double(min(100, max(0, percent)))),
                    "minutes": .number(Double(min(120, max(1, minutes))))]
        case .lowStorage(let freeGB):
            return ["type": "system.lowStorage", "freeGB": .number(Double(min(100_000, max(0, freeGB))))]
        case .commandRefused(let reason, let count):
            return ["type": "security.commandRefused", "reason": .string(reason.rawValue),
                    "count": .number(Double(min(1000, max(1, count))))]
        }
    }

    /// A name the server accepts: 1–60 characters, no control characters or angle brackets.
    public static func label(_ s: String) -> String {
        let cleaned = String(String.UnicodeScalarView(s.unicodeScalars.filter {
            !CharacterSet.controlCharacters.contains($0) && $0 != "<" && $0 != ">"
        })).trimmingCharacters(in: .whitespaces)
        let short = String(cleaned.prefix(60)).trimmingCharacters(in: .whitespaces)
        return short.isEmpty ? "Scene" : short
    }

    /// A finished run as an event (nil for runs that never started, e.g. skipped).
    public static func run(scene: String, source: RunSource, status: RunStatus) -> PushEvent? {
        let outcome: Outcome
        switch status {
        case .succeeded: outcome = .succeeded
        case .failed, .partial: outcome = .failed
        case .cancelled: outcome = .cancelled
        case .running, .skipped: return nil
        }
        return .automationRun(scene: scene, trigger: source, outcome: outcome)
    }

    /// Refusals worth telling the owner about. Expired commands are left out: they happen on any
    /// slow network and say nothing about someone else trying to control the Mac.
    public static func refusedReason(_ code: RejectionCode) -> RefusedReason? {
        switch code {
        case .invalidSignature: return .badSignature
        case .replayedCommand: return .replayed
        case .untrustedController: return .untrustedController
        default: return nil
        }
    }
}

/// Fires once when the battery drops below the threshold while not plugged in; re-arms when the
/// Mac is plugged in or climbs back 5 points above the threshold (so 39↔40% doesn't repeat).
public struct BatteryAlert: Sendable {
    public static let defaultThreshold = 40
    public static let hysteresis = 5
    public var threshold: Int
    public private(set) var armed = true

    public init(threshold: Int = BatteryAlert.defaultThreshold) {
        self.threshold = threshold
    }

    /// Returns the percentage to report, or nil.
    public mutating func observe(_ battery: BatteryStatus?) -> Int? {
        guard let b = battery, threshold > 0 else { return nil }
        if b.pluggedIn || b.percent >= threshold + Self.hysteresis {
            armed = true
            return nil
        }
        guard armed, b.percent < threshold else { return nil }
        armed = false
        return b.percent
    }
}

/// Refused commands are reported at most once per window, with how many there were.
public struct RefusalCoalescer: Sendable {
    public static let windowMs: Int64 = 10 * 60_000
    private var pending: [PushEvent.RefusedReason: Int] = [:]
    private var lastSentAt: Int64?

    public init() {}

    public mutating func record(_ reason: PushEvent.RefusedReason, now: Int64) -> PushEvent? {
        pending[reason, default: 0] += 1
        return flush(now: now)
    }

    /// Sends what is pending once the window since the last report has passed (call periodically).
    public mutating func flush(now: Int64) -> PushEvent? {
        guard !pending.isEmpty else { return nil }
        if let last = lastSentAt, now - last < Self.windowMs { return nil }
        let total = pending.values.reduce(0, +)
        // Name the most frequent reason; ties broken by a fixed order so tests are stable.
        let order: [PushEvent.RefusedReason] = [.untrustedController, .badSignature, .replayed, .expired]
        let top = order.max { (pending[$0] ?? 0) < (pending[$1] ?? 0) } ?? .badSignature
        pending = [:]
        lastSentAt = now
        return .commandRefused(reason: top, count: total)
    }
}

/// A schedule that came due without approval is reported at most every 12 hours.
public struct ApprovalReminder: Sendable {
    public static let intervalMs: Int64 = 12 * 3_600_000
    private var lastSent: [String: Int64] = [:]

    public init() {}

    public mutating func shouldSend(scheduleId: String, now: Int64) -> Bool {
        if let last = lastSent[scheduleId], now - last < Self.intervalMs { return false }
        lastSent[scheduleId] = now
        return true
    }
}

/// Fires once per charge when the battery climbs to the target while plugged in. It arms only
/// after seeing the battery below the target, so starting MacPilot (or re-plugging) at full charge
/// doesn't notify. A target of 0 means off.
public struct ChargedAlert: Sendable {
    public static let defaultTarget = 100
    public static let targets = [0, 80, 90, 100]
    public var target: Int
    public private(set) var armed = false

    public init(target: Int = ChargedAlert.defaultTarget) { self.target = target }

    public mutating func observe(_ battery: BatteryStatus?) -> Int? {
        guard let b = battery, target > 0 else { return nil }
        if b.percent < target {
            armed = true
            return nil
        }
        guard b.pluggedIn, armed else { return nil }
        armed = false
        return b.percent
    }
}

/// High processor use: fires when every one-minute average over `minutes` was at or above
/// `threshold`. Re-arms once a minute averages below `rearmBelow`, and reports at most once per
/// `cooldownMs` even when re-armed.
public struct HighCPUAlert: Sendable {
    public static let threshold = 90
    public static let rearmBelow = 70
    public static let minutes = 5
    public static let cooldownMs: Int64 = 3_600_000
    public var enabled: Bool
    private var streak: [Int] = []
    public private(set) var armed = true
    private var lastSentAt: Int64?

    public init(enabled: Bool = true) { self.enabled = enabled }

    /// Feed one value per minute (the average CPU over that minute); nil when unknown.
    public mutating func observe(minuteAverage: Int?, now: Int64) -> PushEvent? {
        guard let cpu = minuteAverage else { streak = []; return nil }
        if cpu < Self.rearmBelow { armed = true }
        if cpu >= Self.threshold { streak.append(cpu) } else { streak = [] }
        if streak.count > Self.minutes { streak.removeFirst(streak.count - Self.minutes) }
        guard enabled, armed, streak.count == Self.minutes else { return nil }
        if let last = lastSentAt, now - last < Self.cooldownMs { return nil }
        armed = false
        lastSentAt = now
        let avg = Int((Double(streak.reduce(0, +)) / Double(streak.count)).rounded())
        return .highCPU(percent: avg, minutes: Self.minutes)
    }
}

/// Low storage: fires when free space drops under 10 GB, re-arms above 15 GB, at most once a day.
public struct LowStorageAlert: Sendable {
    public static let belowBytes: Int64 = 10_000_000_000
    public static let rearmAboveBytes: Int64 = 15_000_000_000
    public static let cooldownMs: Int64 = 24 * 3_600_000
    public var enabled: Bool
    public private(set) var armed = true
    private var lastSentAt: Int64?

    public init(enabled: Bool = true) { self.enabled = enabled }

    public mutating func observe(freeBytes: Int64?, now: Int64) -> PushEvent? {
        guard let free = freeBytes else { return nil }
        if free > Self.rearmAboveBytes { armed = true }
        guard enabled, armed, free < Self.belowBytes else { return nil }
        if let last = lastSentAt, now - last < Self.cooldownMs { return nil }
        armed = false
        lastSentAt = now
        return .lowStorage(freeGB: Int(free / 1_000_000_000))
    }
}
