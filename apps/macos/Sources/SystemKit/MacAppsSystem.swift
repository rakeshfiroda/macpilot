import AppKit
import Foundation

/// Running and installed apps through NSWorkspace. Apps are addressed only by bundle id; the
/// agent resolves the app itself and never opens a path supplied by the phone.
public final class MacAppsSystem: AppsSystem, @unchecked Sendable {
    private let lock = NSLock()
    private var onChange: (@Sendable () -> Void)?
    private var observers: [NSObjectProtocol] = []
    private var installedCache: (at: Date, apps: [InstalledApp])?

    public init() {}

    deinit {
        let center = NSWorkspace.shared.notificationCenter
        observers.forEach { center.removeObserver($0) }
    }

    public func running() -> [RunningApp] {
        NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular }
            .compactMap { app in
                guard let id = app.bundleIdentifier else { return nil }
                return RunningApp(bundleId: String(id.prefix(255)),
                                  name: String((app.localizedName ?? id).prefix(128)),
                                  active: app.isActive)
            }
            .prefix(200)
            .map { $0 }
    }

    public func installed() -> [InstalledApp] {
        lock.lock()
        if let cache = installedCache, Date().timeIntervalSince(cache.at) < 300 {
            lock.unlock()
            return cache.apps
        }
        lock.unlock()

        let fm = FileManager.default
        let roots = [
            URL(fileURLWithPath: "/Applications"),
            URL(fileURLWithPath: "/Applications/Utilities"),
            URL(fileURLWithPath: "/System/Applications"),
            URL(fileURLWithPath: "/System/Applications/Utilities"),
            fm.homeDirectoryForCurrentUser.appendingPathComponent("Applications"),
        ]
        var seen = Set<String>()
        var apps: [InstalledApp] = []
        for root in roots {
            guard let items = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil,
                                                         options: [.skipsHiddenFiles]) else { continue }
            for url in items where url.pathExtension == "app" {
                guard let bundle = Bundle(url: url), let id = bundle.bundleIdentifier,
                      id.range(of: "^[A-Za-z0-9.-]+$", options: .regularExpression) != nil,
                      !seen.contains(id) else { continue }
                seen.insert(id)
                let name = (bundle.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
                    ?? (bundle.object(forInfoDictionaryKey: "CFBundleName") as? String)
                    ?? url.deletingPathExtension().lastPathComponent
                apps.append(InstalledApp(bundleId: String(id.prefix(255)), name: String(name.prefix(128))))
            }
        }
        apps.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        let result = Array(apps.prefix(500))
        lock.lock()
        installedCache = (Date(), result)
        lock.unlock()
        return result
    }

    public func iconPNG(bundleId: String, maxBytes: Int) -> Data? {
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) else { return nil }
        let icon = NSWorkspace.shared.icon(forFile: url.path)
        for side in [64, 48, 32] {
            if let png = Self.png(icon, side: side), png.count <= maxBytes { return png }
        }
        return nil
    }

    private static func png(_ image: NSImage, side: Int) -> Data? {
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
                                         bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                         colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        rep.size = NSSize(width: side, height: side)
        NSGraphicsContext.saveGraphicsState()
        defer { NSGraphicsContext.restoreGraphicsState() }
        guard let context = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        NSGraphicsContext.current = context
        context.imageInterpolation = .high
        image.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
        context.flushGraphics()
        return rep.representation(using: .png, properties: [:])
    }

    private func runningApp(_ bundleId: String) -> NSRunningApplication? {
        NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first
    }

    public func launch(bundleId: String) async throws {
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) else {
            throw SystemControlError.appNotFound
        }
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = true
        do {
            _ = try await NSWorkspace.shared.openApplication(at: url, configuration: configuration)
        } catch {
            throw SystemControlError.failed("macOS could not open the app.")
        }
    }

    public func activate(bundleId: String) throws {
        guard let app = runningApp(bundleId) else { throw SystemControlError.appNotRunning }
        app.activate()
    }

    public func quit(bundleId: String) throws -> Bool {
        guard !ProtectedApps.bundleIds.contains(bundleId) else { throw SystemControlError.protectedApp }
        guard let app = runningApp(bundleId) else { throw SystemControlError.appNotRunning }
        return app.terminate()
    }

    public func forceQuit(bundleId: String) throws -> Bool {
        guard !ProtectedApps.bundleIds.contains(bundleId) else { throw SystemControlError.protectedApp }
        guard let app = runningApp(bundleId) else { throw SystemControlError.appNotRunning }
        return app.forceTerminate()
    }

    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {
        lock.lock()
        self.onChange = onChange
        let already = !observers.isEmpty
        lock.unlock()
        guard !already else { return }
        let center = NSWorkspace.shared.notificationCenter
        let names: [Notification.Name] = [
            NSWorkspace.didLaunchApplicationNotification,
            NSWorkspace.didTerminateApplicationNotification,
            NSWorkspace.didActivateApplicationNotification,
        ]
        let tokens = names.map { name in
            center.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
                guard let self else { return }
                self.lock.lock()
                let callback = self.onChange
                self.lock.unlock()
                callback?()
            }
        }
        lock.lock()
        observers = tokens
        lock.unlock()
    }
}
