import Foundation

// Protocols for everything the agent does to the Mac besides audio. Real implementations live
// next to this file; AgentCore tests use fakes. Nothing here takes a path, script or command
// line from a remote payload: apps are addressed by bundle id, and the two fixed power
// operations run fixed system binaries with fixed arguments.

public struct BatteryStatus: Equatable, Sendable {
    public var percent: Int
    public var charging: Bool
    public var pluggedIn: Bool
    public var minutesRemaining: Int?
    /// Full-charge capacity as a percentage of the design capacity (nil when the battery doesn't say).
    public var healthPercent: Int?
    public var cycleCount: Int?

    public init(percent: Int, charging: Bool, pluggedIn: Bool, minutesRemaining: Int?,
                healthPercent: Int? = nil, cycleCount: Int? = nil) {
        self.percent = percent
        self.charging = charging
        self.pluggedIn = pluggedIn
        self.minutesRemaining = minutesRemaining
        self.healthPercent = healthPercent
        self.cycleCount = cycleCount
    }
}

/// Battery wear from the AppleSmartBattery registry entry (public IOKit registry reads).
public enum BatteryHealth {
    /// AppleRawMaxCapacity (mAh, Apple silicon) or MaxCapacity when it is in mAh (Intel), over DesignCapacity.
    public static func parse(_ props: [String: Any]) -> (healthPercent: Int?, cycleCount: Int?) {
        let cycles = (props["CycleCount"] as? Int).flatMap { $0 >= 0 && $0 < 100_000 ? $0 : nil }
        guard let design = props["DesignCapacity"] as? Int, design > 0 else { return (nil, cycles) }
        var full = props["AppleRawMaxCapacity"] as? Int ?? props["NominalChargeCapacity"] as? Int
        // On Intel Macs MaxCapacity is mAh; on Apple silicon it is a percentage (≤ 100), which we skip.
        if full == nil, let max = props["MaxCapacity"] as? Int, max > 100 { full = max }
        guard let full, full > 0 else { return (nil, cycles) }
        let percent = Int((Double(full) / Double(design) * 100).rounded())
        return (Swift.min(150, Swift.max(0, percent)), cycles)
    }
}

public enum ThermalLevel: String, Sendable {
    case nominal, fair, serious, critical
}

public enum SystemControlError: Error, Equatable {
    /// Synthesized key events need the Accessibility permission.
    case accessibilityRequired
    case unsupported
    case appNotFound
    case appNotRunning
    case protectedApp
    /// macOS didn't let MacPilot control System Events (Privacy & Security › Automation).
    case automationDenied
    /// audio.output.restoreVolume before anything was remembered.
    case nothingSaved
    case failed(String)
}

public protocol PowerSystem: AnyObject, Sendable {
    /// nil on Macs without a battery.
    func battery() -> BatteryStatus?
    func thermalState() -> ThermalLevel
    /// Holds or releases the "prevent idle system sleep" assertion. Returns whether it is held.
    @discardableResult func setPreventIdleSleep(_ on: Bool) -> Bool
    func sleepNow() throws
    func displaySleepNow() throws
    /// Turns the screens on, as touching the keyboard would (they show the lock screen if locked).
    func displayWakeNow() throws
    /// Calls `onChange` when power source or thermal state changes.
    func startObserving(_ onChange: @escaping @Sendable () -> Void)
}

public protocol KeyEventSystem: AnyObject, Sendable {
    /// Whether this app is trusted for Accessibility (needed to post key events).
    func accessibilityTrusted() -> Bool
    /// Whether a built-in display is online (the brightness keys only drive built-in panels).
    func hasBuiltInDisplay() -> Bool
    func lockScreen() throws
    func stepBrightness(up: Bool) throws
}

public struct MonitorSample: Equatable, Sendable {
    public var cpuPercent: Int?
    public var memoryUsedBytes: UInt64
    public var memoryTotalBytes: UInt64
    public var memoryPressure: String
    public var diskFreeBytes: UInt64?
    public var diskTotalBytes: UInt64?
    public var uptimeSeconds: Int
    /// The busiest apps (at most 5); empty when not sampled.
    public var topApps: [TopApp]

    public init(cpuPercent: Int?, memoryUsedBytes: UInt64, memoryTotalBytes: UInt64, memoryPressure: String,
                diskFreeBytes: UInt64?, diskTotalBytes: UInt64?, uptimeSeconds: Int, topApps: [TopApp] = []) {
        self.topApps = topApps
        self.cpuPercent = cpuPercent
        self.memoryUsedBytes = memoryUsedBytes
        self.memoryTotalBytes = memoryTotalBytes
        self.memoryPressure = memoryPressure
        self.diskFreeBytes = diskFreeBytes
        self.diskTotalBytes = diskTotalBytes
        self.uptimeSeconds = uptimeSeconds
    }
}

public protocol MonitorSystem: AnyObject, Sendable {
    /// CPU is measured since the previous call, so the first call may return nil CPU.
    func sample() -> MonitorSample
}

public struct RunningApp: Equatable, Sendable {
    public var bundleId: String
    public var name: String
    public var active: Bool

    public init(bundleId: String, name: String, active: Bool) {
        self.bundleId = bundleId
        self.name = name
        self.active = active
    }
}

public struct InstalledApp: Equatable, Sendable {
    public var bundleId: String
    public var name: String

    public init(bundleId: String, name: String) {
        self.bundleId = bundleId
        self.name = name
    }
}

public protocol AppsSystem: AnyObject, Sendable {
    /// Regular (Dock) apps only.
    func running() -> [RunningApp]
    func installed() -> [InstalledApp]
    /// PNG data, at most `maxBytes`.
    func iconPNG(bundleId: String, maxBytes: Int) -> Data?
    func launch(bundleId: String) async throws
    func activate(bundleId: String) throws
    /// Returns whether the request was delivered (the app may still refuse, e.g. unsaved work).
    func quit(bundleId: String) throws -> Bool
    func forceQuit(bundleId: String) throws -> Bool
    func startObserving(_ onChange: @escaping @Sendable () -> Void)
}

/// Bundle ids the agent never quits or force quits remotely.
public enum ProtectedApps {
    public static let bundleIds: Set<String> = [
        "dev.macpilot.agent", "com.apple.finder", "com.apple.loginwindow", "com.apple.dock",
        "com.apple.systemuiserver", "com.apple.WindowServer",
    ]
}

// MARK: - Clipboard and links (Phase 5)

public enum ClipboardContent: Equatable, Sendable {
    case empty
    /// Marked private by the app that copied it (password managers): never sent.
    case privateItem
    case text(String)
}

public protocol ClipboardSystem: AnyObject, Sendable {
    func readText() -> ClipboardContent
    func writeText(_ text: String) throws
}

public protocol URLOpener: AnyObject, Sendable {
    /// Opens an http(s) URL in the default browser.
    func open(_ url: URL) throws
}

/// Used where no clipboard is wired (tests that do not need it).
public final class NoClipboard: ClipboardSystem, @unchecked Sendable {
    public init() {}
    public func readText() -> ClipboardContent { .empty }
    public func writeText(_ text: String) throws { throw SystemControlError.unsupported }
}

public final class NoURLOpener: URLOpener, @unchecked Sendable {
    public init() {}
    public func open(_ url: URL) throws { throw SystemControlError.unsupported }
}
