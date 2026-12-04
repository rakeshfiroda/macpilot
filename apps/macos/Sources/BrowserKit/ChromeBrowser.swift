import AppKit
import Foundation
import ProtocolKit

/// Google Chrome on this Mac plus the MacPilot extension link.
public final class ChromeBrowser: BrowserSystem, @unchecked Sendable {
    public static let bundleId = "com.google.Chrome"
    public let bridge: BrowserBridge

    public init(bridge: BrowserBridge) {
        self.bridge = bridge
    }

    public static var appURL: URL? { NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) }

    public func status() -> BrowserStatus {
        BrowserStatus(
            chromeInstalled: Self.appURL != nil,
            chromeRunning: !NSRunningApplication.runningApplications(withBundleIdentifier: Self.bundleId).isEmpty,
            extensionConnected: bridge.isConnected,
            extensionVersion: bridge.extensionVersion,
            session: bridge.session)
    }

    public func request(op: String, params: [String: JSONValue], timeoutMs: Int) async throws -> [String: JSONValue] {
        try await bridge.request(op: op, params: params, timeoutMs: timeoutMs)
    }

    /// Opens `url` in Chrome, launching it if needed. Only http(s) URLs.
    public func launchChrome(url: URL) throws {
        guard let app = Self.appURL else { throw BrowserError.chromeNotInstalled }
        guard url.scheme == "https" || url.scheme == "http" else { throw BrowserError.invalidResponse }
        NSWorkspace.shared.open([url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())
    }
}

/// Registers MacPilotHost with Chrome (a JSON file in the user's Chrome folder). Written only
/// when the user turns on Chrome integration on the Mac.
public enum ChromeIntegration {
    public static var manifestURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Google/Chrome/NativeMessagingHosts", isDirectory: true)
            .appendingPathComponent("\(LocalRules.hostName).json")
    }

    public enum State: Equatable { case notInstalled, installed, needsUpdate }

    public static func manifest(hostPath: String) -> JSONValue {
        [
            "name": .string(LocalRules.hostName),
            "description": "MacPilot browser integration",
            "path": .string(hostPath),
            "type": "stdio",
            "allowed_origins": [.string(LocalRules.extensionOrigin)],
        ]
    }

    public static func state(hostPath: String) -> State {
        guard let data = try? Data(contentsOf: manifestURL), let json = JSONValue.parse(data) else { return .notInstalled }
        return json == manifest(hostPath: hostPath) ? .installed : .needsUpdate
    }

    public static func install(hostPath: String) throws {
        try FileManager.default.createDirectory(at: manifestURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(manifest(hostPath: hostPath).jsonString.utf8).write(to: manifestURL, options: .atomic)
    }

    public static func uninstall() throws {
        if FileManager.default.fileExists(atPath: manifestURL.path) { try FileManager.default.removeItem(at: manifestURL) }
    }
}
