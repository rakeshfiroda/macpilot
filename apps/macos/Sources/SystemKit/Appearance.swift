import AppKit
import Foundation

public enum Appearance: String, Sendable {
    case dark, light
}

public enum AppearanceAvailability: Equatable, Sendable {
    case ready
    /// macOS refused MacPilot's request to control System Events (Privacy & Security › Automation).
    case permissionRequired
    case unavailable
}

/// Dark / Light mode. The real implementation asks System Events through Apple Events with one of
/// two fixed scripts; nothing from a payload ever becomes script text.
public protocol AppearanceSystem: AnyObject, Sendable {
    func current() -> Appearance?
    func availability() -> AppearanceAvailability
    func set(_ mode: Appearance) throws
    func startObserving(_ onChange: @escaping @Sendable () -> Void)
}

public final class NoAppearance: AppearanceSystem, @unchecked Sendable {
    public init() {}
    public func current() -> Appearance? { nil }
    public func availability() -> AppearanceAvailability { .unavailable }
    public func set(_ mode: Appearance) throws { throw SystemControlError.unsupported }
    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {}
}

public final class MacAppearanceSystem: AppearanceSystem, @unchecked Sendable {
    /// errAEEventNotPermitted: the person said no (or hasn't been asked yet in a way that stuck).
    static let notPermitted = -1743
    private let lock = NSLock()
    private var denied = false
    private var observer: NSObjectProtocol?

    public init() {}

    deinit {
        if let observer { DistributedNotificationCenter.default().removeObserver(observer) }
    }

    /// Fixed scripts, chosen by an enum: the only two Apple Events MacPilot ever sends.
    static func script(for mode: Appearance) -> String {
        "tell application \"System Events\" to tell appearance preferences to set dark mode to \(mode == .dark ? "true" : "false")"
    }

    /// Maps an AppleScript error number to what the phone is told.
    public static func error(forAppleScriptError number: Int?) -> SystemControlError {
        number == notPermitted ? .automationDenied : .failed("macOS could not change the appearance.")
    }

    public func current() -> Appearance? {
        CFPreferencesAppSynchronize(kCFPreferencesAnyApplication)
        let style = CFPreferencesCopyAppValue("AppleInterfaceStyle" as CFString, kCFPreferencesAnyApplication) as? String
        return style?.caseInsensitiveCompare("Dark") == .orderedSame ? .dark : .light
    }

    public func availability() -> AppearanceAvailability {
        lock.lock()
        defer { lock.unlock() }
        return denied ? .permissionRequired : .ready
    }

    public func set(_ mode: Appearance) throws {
        let source = Self.script(for: mode)
        // NSAppleScript is not thread-safe; run it on the main thread. The router awaits off-main,
        // so the main thread is free. The first run shows macOS's "allow control" prompt.
        let errorNumber: Int? = DispatchQueue.main.sync {
            var info: NSDictionary?
            guard let script = NSAppleScript(source: source) else { return 0 }
            script.executeAndReturnError(&info)
            guard let info else { return nil }
            return (info[NSAppleScript.errorNumber] as? Int) ?? 0
        }
        lock.lock()
        denied = errorNumber == Self.notPermitted
        lock.unlock()
        if errorNumber != nil { throw Self.error(forAppleScriptError: errorNumber) }
    }

    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {
        guard observer == nil else { return }
        observer = DistributedNotificationCenter.default().addObserver(
            forName: Notification.Name("AppleInterfaceThemeChangedNotification"), object: nil, queue: .main) { _ in
            onChange()
        }
    }
}

/// The output volume and mute state remembered by `audio.output.saveVolume` (one slot).
public struct SavedVolume: Codable, Equatable, Sendable {
    public var volume: Int
    public var muted: Bool

    public init(volume: Int, muted: Bool) {
        self.volume = volume
        self.muted = muted
    }
}

public protocol SavedVolumeStore: AnyObject, Sendable {
    func load() -> SavedVolume?
    func save(_ value: SavedVolume)
}

public final class MemorySavedVolumeStore: SavedVolumeStore, @unchecked Sendable {
    private let lock = NSLock()
    private var value: SavedVolume?
    public init(_ value: SavedVolume? = nil) { self.value = value }
    public func load() -> SavedVolume? { lock.lock(); defer { lock.unlock() }; return value }
    public func save(_ value: SavedVolume) { lock.lock(); self.value = value; lock.unlock() }
}

/// Kept in the app's preferences so a scene's "restore" still works after MacPilot restarts.
public final class DefaultsSavedVolumeStore: SavedVolumeStore, @unchecked Sendable {
    private let key = "audio.savedVolume.v1"
    public init() {}
    public func load() -> SavedVolume? {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(SavedVolume.self, from: $0) }
    }
    public func save(_ value: SavedVolume) {
        if let data = try? JSONEncoder().encode(value) { UserDefaults.standard.set(data, forKey: key) }
    }
}
