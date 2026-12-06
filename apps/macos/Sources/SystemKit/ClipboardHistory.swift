import AppKit
import Foundation

/// One recent clipboard text. Kept in the Mac app's memory only: never written to disk or logged.
public struct ClipboardHistoryItem: Equatable, Sendable {
    public let text: String
    /// Milliseconds since 1970, when it was copied.
    public let at: Int64

    public init(text: String, at: Int64) {
        self.text = text
        self.at = at
    }
}

/// Recent clipboard texts, newest first, at most `maxItems`. Copying the same text again moves it
/// to the top. Pure, so it can be tested without a pasteboard.
public struct ClipboardHistoryBuffer: Equatable, Sendable {
    public static let maxItems = 20
    public static let maxCharacters = 30_000
    public private(set) var items: [ClipboardHistoryItem] = []

    public init() {}

    public mutating func record(_ text: String, at: Int64) {
        let t = String(text.prefix(Self.maxCharacters))
        guard !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        items.removeAll { $0.text == t }
        items.insert(ClipboardHistoryItem(text: t, at: at), at: 0)
        if items.count > Self.maxItems { items.removeLast(items.count - Self.maxItems) }
    }

    public mutating func clear() { items = [] }

    /// What fits in one reply: newest first, each item cut to `perItem` characters, stopping before
    /// `byteBudget` UTF-8 bytes of text. `truncated` says whether anything was cut or left out.
    public static func fit(_ items: [ClipboardHistoryItem], byteBudget: Int = 36_000,
                           perItem: Int = 4_000) -> (items: [(text: String, at: Int64, cut: Bool)], truncated: Bool) {
        var out: [(text: String, at: Int64, cut: Bool)] = []
        var used = 0
        var truncated = false
        for item in items {
            let text = String(item.text.prefix(perItem))
            let bytes = text.utf8.count
            if used + bytes > byteBudget {
                truncated = true
                break
            }
            used += bytes
            let cut = text.count < item.text.count
            truncated = truncated || cut
            out.append((text, item.at, cut))
        }
        return (out, truncated)
    }
}

public protocol ClipboardHistorySource: AnyObject, Sendable {
    /// Newest first.
    func recent() -> [ClipboardHistoryItem]
}

public final class NoClipboardHistory: ClipboardHistorySource, @unchecked Sendable {
    public init() {}
    public func recent() -> [ClipboardHistoryItem] { [] }
}

/// Records clipboard text while switched on, by checking the pasteboard's change count once a
/// second (macOS has no clipboard-changed event). Skips items password managers mark as private.
/// Memory only. Cleared when switched off, when the Mac locks or sleeps, and when MacPilot quits.
public final class MacClipboardHistory: ClipboardHistorySource, @unchecked Sendable {
    private let lock = NSLock()
    private var buffer = ClipboardHistoryBuffer()
    private var timer: Timer?
    private var lastChange = -1
    private var sleepObserver: NSObjectProtocol?
    private var lockObserver: NSObjectProtocol?

    public init() {}

    /// Call on the main thread.
    public func setEnabled(_ on: Bool) {
        if on {
            guard timer == nil else { return }
            lastChange = -1
            check()
            let t = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.check() }
            t.tolerance = 0.5
            RunLoop.main.add(t, forMode: .common)
            timer = t
            sleepObserver = NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { [weak self] _ in self?.clear() }
            lockObserver = DistributedNotificationCenter.default().addObserver(
                forName: Notification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { [weak self] _ in self?.clear() }
        } else {
            timer?.invalidate()
            timer = nil
            if let o = sleepObserver { NSWorkspace.shared.notificationCenter.removeObserver(o) }
            if let o = lockObserver { DistributedNotificationCenter.default().removeObserver(o) }
            sleepObserver = nil
            lockObserver = nil
            clear()
        }
    }

    public func clear() {
        lock.lock()
        buffer.clear()
        lock.unlock()
    }

    public var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return buffer.items.count
    }

    public func recent() -> [ClipboardHistoryItem] {
        lock.lock()
        defer { lock.unlock() }
        return buffer.items
    }

    private func check() {
        let pb = NSPasteboard.general
        guard pb.changeCount != lastChange else { return }
        lastChange = pb.changeCount
        let types = Set((pb.types ?? []).map(\.rawValue))
        guard types.isDisjoint(with: MacClipboardSystem.privateTypes),
              let text = pb.string(forType: .string) else { return }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        lock.lock()
        buffer.record(text, at: now)
        lock.unlock()
    }
}
