import Foundation
import SystemKit

/// Remote Access Mode settings (spec 9.2). Persisted locally by the app.
public struct KeepAwakeSettings: Equatable, Sendable, Codable {
    public var enabled: Bool
    /// Epoch ms when the mode turns itself off; nil = until turned off.
    public var until: Int64?
    public var onlyWhileCharging: Bool
    /// Pause the mode on battery power below this percentage; nil = no threshold.
    public var minBatteryPercent: Int?

    public init(enabled: Bool = false, until: Int64? = nil, onlyWhileCharging: Bool = false, minBatteryPercent: Int? = 20) {
        self.enabled = enabled
        self.until = until
        self.onlyWhileCharging = onlyWhileCharging
        self.minBatteryPercent = minBatteryPercent
    }

    public static let off = KeepAwakeSettings()
}

/// Whether the "prevent idle sleep" assertion should be held right now, and why not if not.
public struct KeepAwakeDecision: Equatable, Sendable {
    public enum Reason: String, Sendable { case user, batteryLow = "battery_low", unplugged, expired }

    public var settings: KeepAwakeSettings
    public var active: Bool
    public var reason: Reason?
}

public enum KeepAwakePolicy {
    public static func evaluate(_ settings: KeepAwakeSettings, battery: BatteryStatus?, now: Int64) -> KeepAwakeDecision {
        var s = settings
        guard s.enabled else { return KeepAwakeDecision(settings: s, active: false, reason: nil) }
        if let until = s.until, now >= until {
            s.enabled = false
            s.until = nil
            return KeepAwakeDecision(settings: s, active: false, reason: .expired)
        }
        if let battery, !battery.pluggedIn {
            if s.onlyWhileCharging { return KeepAwakeDecision(settings: s, active: false, reason: .unplugged) }
            if let min = s.minBatteryPercent, battery.percent < min {
                return KeepAwakeDecision(settings: s, active: false, reason: .batteryLow)
            }
        }
        return KeepAwakeDecision(settings: s, active: true, reason: .user)
    }
}
