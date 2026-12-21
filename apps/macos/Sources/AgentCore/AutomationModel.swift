import CryptoKit
import Foundation
import ProtocolKit

// Scenes and schedules stored on this Mac. They arrive only inside signed commands from a paired
// phone and are validated here against the same command catalog as manual commands; a step is a
// typed command (or a short wait), never a script.

public struct SceneStep: Codable, Equatable, Sendable {
    public var type: String
    public var payload: [String: JSONValue]
    public var continueOnError: Bool?

    public init(type: String, payload: [String: JSONValue] = [:], continueOnError: Bool? = nil) {
        self.type = type
        self.payload = payload
        self.continueOnError = continueOnError
    }
}

public struct AutomationScene: Codable, Equatable, Sendable {
    public var id: String
    public var name: String
    public var icon: String
    public var steps: [SceneStep]
    public var updatedAt: Int64?

    public init(id: String, name: String, icon: String, steps: [SceneStep], updatedAt: Int64? = nil) {
        self.id = id
        self.name = name
        self.icon = icon
        self.steps = steps
        self.updatedAt = updatedAt
    }
}

public struct ScheduleTrigger: Codable, Equatable, Sendable {
    public enum Kind: String, Codable, Sendable { case time, battery, charging, appLaunched, appQuit, wake }
    public var kind: Kind
    public var at: String?
    public var days: [Int]?
    public var date: String?
    public var timeZone: String?
    public var batteryBelow: Int?
    public var charging: Bool?
    public var bundleId: String?

    public init(kind: Kind, at: String? = nil, days: [Int]? = nil, date: String? = nil, timeZone: String? = nil,
                batteryBelow: Int? = nil, charging: Bool? = nil, bundleId: String? = nil) {
        self.kind = kind
        self.at = at
        self.days = days
        self.date = date
        self.timeZone = timeZone
        self.batteryBelow = batteryBelow
        self.charging = charging
        self.bundleId = bundleId
    }
}

public struct ScheduleConditions: Codable, Equatable, Sendable {
    public var onlyWhileCharging: Bool?
    public var minBattery: Int?
    public var betweenStart: String?
    public var betweenEnd: String?
    public var appRunning: String?
    public var mediaPlaying: Bool?

    public init(onlyWhileCharging: Bool? = nil, minBattery: Int? = nil, betweenStart: String? = nil,
                betweenEnd: String? = nil, appRunning: String? = nil, mediaPlaying: Bool? = nil) {
        self.onlyWhileCharging = onlyWhileCharging
        self.minBattery = minBattery
        self.betweenStart = betweenStart
        self.betweenEnd = betweenEnd
        self.appRunning = appRunning
        self.mediaPlaying = mediaPlaying
    }
}

public struct Schedule: Codable, Equatable, Sendable {
    public enum Missed: String, Codable, Sendable { case skip, runOnWake }
    public var id: String
    public var name: String?
    public var sceneId: String
    public var enabled: Bool
    public var trigger: ScheduleTrigger
    public var conditions: ScheduleConditions?
    public var missed: Missed
    public var cooldownMinutes: Int
    public var updatedAt: Int64?

    public init(id: String, name: String? = nil, sceneId: String, enabled: Bool = true, trigger: ScheduleTrigger,
                conditions: ScheduleConditions? = nil, missed: Missed = .skip, cooldownMinutes: Int = 1, updatedAt: Int64? = nil) {
        self.id = id
        self.name = name
        self.sceneId = sceneId
        self.enabled = enabled
        self.trigger = trigger
        self.conditions = conditions
        self.missed = missed
        self.cooldownMinutes = cooldownMinutes
        self.updatedAt = updatedAt
    }
}

public enum RunStatus: String, Codable, Sendable { case running, succeeded, partial, failed, cancelled, skipped }
public enum RunSource: String, Codable, Sendable { case phone, schedule }

public struct StepRecord: Codable, Equatable, Sendable {
    public var type: String
    public var status: String
    public var code: String?
    public var message: String?
}

public struct RunRecord: Codable, Equatable, Sendable {
    public var runId: String
    public var sceneId: String
    public var sceneName: String
    public var source: RunSource
    public var scheduleId: String?
    public var startedAt: Int64
    public var finishedAt: Int64?
    public var status: RunStatus
    public var message: String?
    public var steps: [StepRecord]
}

public enum AutomationError: Error, Equatable, Sendable {
    case conflict
    case invalid(String)
    case notFound
    case inUse(String)
    case limit
    case alreadyRunning
    case busy
    case confirmationRequired
    case paused
}

enum JSONBridge {
    static func decode<T: Decodable>(_ type: T.Type, from value: JSONValue) -> T? {
        guard let data = value.jsonString.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    static func encode<T: Encodable>(_ value: T) -> JSONValue {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let data = try? encoder.encode(value), let json = JSONValue.parse(data) else { return .null }
        return json
    }
}

public enum AutomationRules {
    public static let maxScenes = 30
    public static let maxSchedules = 30
    public static let maxSteps = 12
    public static let maxTotalWaitSeconds = 60
    public static let waitStep = "automation.wait"
    /// Commands a scene may contain. Excluded on purpose: force quit, lists, monitoring, clipboard,
    /// tab closing, the automation commands themselves (no nested scenes).
    public static let stepTypes: Set<String> = [
        "audio.output.setVolume", "audio.output.mute", "audio.output.unmute", "audio.output.selectDevice",
        "audio.output.saveVolume", "audio.output.restoreVolume", "system.setAppearance",
        "audio.input.setVolume", "audio.input.mute", "audio.input.unmute", "audio.input.selectDevice",
        "media.play", "media.pause", "media.toggle", "media.next", "media.previous", "media.openPlayer",
        "display.adjustBrightness", "display.sleep", "display.wake", "system.lock", "system.keepAwake", "system.sleep", "system.openURL",
        "apps.launch", "apps.activate", "apps.quit", waitStep,
    ]
    /// The Mac stops being reachable after these, so they may only end a scene.
    public static let terminalSteps: Set<String> = ["system.sleep", "display.sleep"]

    public static func waitSeconds(_ step: SceneStep) -> Int? {
        guard step.type == waitStep, step.payload.count == 1, let s = step.payload["seconds"]?.safeIntegerValue,
              s >= 1, s <= 30 else { return nil }
        return Int(s)
    }

    /// Same rules and messages as packages/protocol src/scenes.ts.
    public static func problems(_ scene: AutomationScene) -> [String] {
        var out: [String] = []
        if scene.steps.isEmpty || scene.steps.count > maxSteps { out.append("A scene has 1 to \(maxSteps) steps.") }
        var waited = 0
        for (i, step) in scene.steps.enumerated() {
            let n = i + 1
            guard stepTypes.contains(step.type) else { out.append("Step \(n): not allowed in a scene."); continue }
            if step.type == waitStep {
                if let s = waitSeconds(step) { waited += s } else { out.append("Step \(n): wait 1 to 30 seconds.") }
                continue
            }
            guard let type = CommandType(rawValue: step.type), let schema = CommandCatalog.payloadSchemas[type],
                  schema.validate(.object(step.payload)) else { out.append("Step \(n): settings are not valid."); continue }
            if terminalSteps.contains(step.type) && i != scene.steps.count - 1 { out.append("Step \(n): sleep must be the last step.") }
        }
        if waited > maxTotalWaitSeconds { out.append("Waits add up to more than 60 seconds.") }
        return out
    }

    /// Whether any step is high risk (sleep): such scenes need a confirmation on the phone, and
    /// schedules running them need approval on this Mac.
    public static func isHighRisk(_ scene: AutomationScene) -> Bool {
        scene.steps.contains { step in
            guard let type = CommandType(rawValue: step.type) else { return false }
            let risk = CommandCatalog.policies[type]?.risk
            return risk == .high || risk == .sensitive
        }
    }

    public static func problems(_ schedule: Schedule, scenes: [AutomationScene]) -> [String] {
        var out: [String] = []
        if !scenes.contains(where: { $0.id == schedule.sceneId }) { out.append("The scene no longer exists.") }
        let t = schedule.trigger
        switch t.kind {
        case .time:
            if t.at.flatMap(ScheduleMath.parseTime) == nil { out.append("Choose a time.") }
            if t.timeZone.flatMap(TimeZone.init(identifier:)) == nil { out.append("Unknown time zone.") }
            if let date = t.date, ScheduleMath.parseDate(date) == nil { out.append("Not a valid date.") }
        case .battery:
            if t.batteryBelow == nil { out.append("Choose a battery level.") }
        case .charging:
            if t.charging == nil { out.append("Choose when charging starts or stops.") }
        case .appLaunched, .appQuit:
            if t.bundleId == nil { out.append("Choose an app.") }
        case .wake:
            break
        }
        if let c = schedule.conditions, (c.betweenStart == nil) != (c.betweenEnd == nil) {
            out.append("A time window needs a start and an end.")
        }
        return out
    }

    /// What an approval on this Mac covers: the scene's steps plus the schedule's trigger and
    /// conditions. Any change to these needs a new approval.
    public static func approvalDigest(_ schedule: Schedule, scene: AutomationScene) -> String {
        struct Covered: Encodable { let steps: [SceneStep]; let trigger: ScheduleTrigger; let conditions: ScheduleConditions? }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let data = (try? encoder.encode(Covered(steps: scene.steps, trigger: schedule.trigger, conditions: schedule.conditions))) ?? Data()
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}

public enum ScheduleMath {
    public static func parseTime(_ s: String) -> (hour: Int, minute: Int)? {
        let parts = s.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        return (h, m)
    }

    public static func parseDate(_ s: String) -> (year: Int, month: Int, day: Int)? {
        let parts = s.split(separator: "-")
        guard parts.count == 3, let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]) else { return nil }
        return (y, m, d)
    }

    static func calendar(_ tz: TimeZone) -> Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = tz
        return cal
    }

    /// The next time a time trigger fires strictly after `after`, in the trigger's own time zone.
    /// Calendar matching handles daylight saving: a time that does not exist that day (spring
    /// forward) moves to the next valid time; a repeated time (fall back) fires once.
    public static func nextFire(_ t: ScheduleTrigger, after: Date) -> Date? {
        guard t.kind == .time, let time = t.at.flatMap(parseTime), let tz = t.timeZone.flatMap(TimeZone.init(identifier:)) else { return nil }
        let cal = calendar(tz)
        let match = DateComponents(hour: time.hour, minute: time.minute, second: 0)
        if let date = t.date {
            guard let ymd = parseDate(date),
                  let midnight = cal.date(from: DateComponents(year: ymd.year, month: ymd.month, day: ymd.day)),
                  let fire = cal.nextDate(after: midnight.addingTimeInterval(-1), matching: match,
                                          matchingPolicy: .nextTime, repeatedTimePolicy: .first, direction: .forward),
                  fire > after else { return nil }
            return fire
        }
        let days = Set(t.days ?? [])
        var cursor = after
        for _ in 0..<8 {
            guard let fire = cal.nextDate(after: cursor, matching: match, matchingPolicy: .nextTime,
                                          repeatedTimePolicy: .first, direction: .forward) else { return nil }
            let weekday = cal.component(.weekday, from: fire) - 1 // 0 = Sunday
            if days.isEmpty || days.contains(weekday) { return fire }
            cursor = fire
        }
        return nil
    }

    /// Whether `now` is inside a daily window [start, end); a window may cross midnight.
    public static func inWindow(start: String, end: String, now: Date, timeZone: TimeZone) -> Bool {
        guard let s = parseTime(start), let e = parseTime(end) else { return true }
        let comps = calendar(timeZone).dateComponents([.hour, .minute], from: now)
        let m = (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
        let a = s.hour * 60 + s.minute, b = e.hour * 60 + e.minute
        if a == b { return true }
        return a < b ? (m >= a && m < b) : (m >= a || m < b)
    }
}
