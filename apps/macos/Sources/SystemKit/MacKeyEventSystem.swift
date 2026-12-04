import AppKit
import ApplicationServices
import CoreGraphics

/// Lock screen and brightness steps by posting the same key events the keyboard sends.
/// macOS has no public API for either on Apple Silicon, and private APIs are not allowed here,
/// so this needs the Accessibility permission, which the user grants in System Settings.
public final class MacKeyEventSystem: KeyEventSystem, @unchecked Sendable {
    public init() {}

    public func accessibilityTrusted() -> Bool { AXIsProcessTrusted() }

    private let lock = NSLock()
    private var cachedBuiltIn: Bool?

    /// Cached result of the last main-thread check (see `refreshDisplays`). Display queries are
    /// made on the main thread, where AppKit and CoreGraphics have a WindowServer connection.
    public func hasBuiltInDisplay() -> Bool {
        lock.lock()
        let cached = cachedBuiltIn
        lock.unlock()
        return cached ?? Self.detectBuiltIn()
    }

    /// Re-checks the displays. Call on the main thread at launch and when screens change.
    @discardableResult
    public func refreshDisplays() -> Bool {
        let found = Self.detectBuiltIn()
        lock.lock()
        cachedBuiltIn = found
        lock.unlock()
        return found
    }

    static func detectBuiltIn() -> Bool {
        let key = NSDeviceDescriptionKey("NSScreenNumber")
        for screen in NSScreen.screens {
            if let number = screen.deviceDescription[key] as? NSNumber,
               CGDisplayIsBuiltin(CGDirectDisplayID(number.uint32Value)) != 0 { return true }
        }
        var ids = [CGDirectDisplayID](repeating: 0, count: 16)
        var count: UInt32 = 0
        guard CGGetOnlineDisplayList(UInt32(ids.count), &ids, &count) == .success else { return false }
        return ids.prefix(Int(count)).contains { CGDisplayIsBuiltin($0) != 0 }
    }

    /// Shows the system prompt that sends the user to Privacy & Security > Accessibility.
    /// Only ever called from a local click on the Mac, never from a remote command.
    @discardableResult
    public static func requestAccessibility() -> Bool {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        return AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    }

    public func lockScreen() throws {
        guard accessibilityTrusted() else { throw SystemControlError.accessibilityRequired }
        // Control-Command-Q is the system "Lock Screen" shortcut.
        let qKey: CGKeyCode = 12
        let source = CGEventSource(stateID: .hidSystemState)
        guard let down = CGEvent(keyboardEventSource: source, virtualKey: qKey, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: qKey, keyDown: false) else {
            throw SystemControlError.failed("Could not create key events.")
        }
        down.flags = [.maskCommand, .maskControl]
        up.flags = [.maskCommand, .maskControl]
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }

    public func stepBrightness(up: Bool) throws {
        guard accessibilityTrusted() else { throw SystemControlError.accessibilityRequired }
        // NX_KEYTYPE_BRIGHTNESS_UP = 2, NX_KEYTYPE_BRIGHTNESS_DOWN = 3 (IOKit/hidsystem/ev_keymap.h),
        // sent as an NX_SYSDEFINED "aux control button" event, like the keyboard's brightness keys.
        let key = up ? 2 : 3
        for (state, flags) in [(0xA, 0xA00), (0xB, 0xB00)] {
            guard let event = NSEvent.otherEvent(
                with: .systemDefined, location: .zero,
                modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(flags)),
                timestamp: 0, windowNumber: 0, context: nil,
                subtype: 8, data1: (key << 16) | (state << 8), data2: -1)?.cgEvent else {
                throw SystemControlError.failed("Could not create the brightness key event.")
            }
            event.post(tap: .cghidEventTap)
        }
    }
}
