import Foundation
import ProtocolKit

public struct BrowserStatus: Equatable, Sendable {
    public var chromeInstalled: Bool
    public var chromeRunning: Bool
    public var extensionConnected: Bool
    public var extensionVersion: String?
    /// The last `session` object the extension reported (validated again before publishing).
    public var session: [String: JSONValue]?

    public init(chromeInstalled: Bool, chromeRunning: Bool, extensionConnected: Bool,
                extensionVersion: String? = nil, session: [String: JSONValue]? = nil) {
        self.chromeInstalled = chromeInstalled
        self.chromeRunning = chromeRunning
        self.extensionConnected = extensionConnected
        self.extensionVersion = extensionVersion
        self.session = session
    }
}

public enum BrowserError: Error, Equatable {
    case notConnected
    case chromeNotInstalled
    case timeout
    case invalidResponse
    case remote(code: String, message: String)
}

/// Chrome as seen from the agent: whether it runs, whether the MacPilot extension is
/// connected through the native messaging host, and requests to that extension.
public protocol BrowserSystem: Sendable {
    func status() -> BrowserStatus
    func request(op: String, params: [String: JSONValue], timeoutMs: Int) async throws -> [String: JSONValue]
    func launchChrome(url: URL) throws
}
