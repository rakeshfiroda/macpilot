import Foundation

/// Another MacPilot running from a different place (for example an old build that still starts
/// at login). It can't take commands if it is old, but it confuses which menu is which.
public struct OtherCopy: Equatable, Sendable, Identifiable {
    public var pid: Int32
    public var path: String
    public var id: Int32 { pid }

    public init(pid: Int32, path: String) {
        self.pid = pid
        self.path = path
    }

    /// The path with the home folder shortened to ~.
    public func displayPath(home: String = NSHomeDirectory()) -> String {
        path.hasPrefix(home + "/") ? "~" + path.dropFirst(home.count) : path
    }

    public static let bundleId = "dev.macpilot.agent"

    /// Running apps with MacPilot's bundle id, other than this process.
    public static func find(running: [(bundleId: String?, pid: Int32, path: String?)], ownPid: Int32) -> [OtherCopy] {
        running.compactMap { app in
            guard app.bundleId == bundleId, app.pid != ownPid else { return nil }
            return OtherCopy(pid: app.pid, path: app.path ?? "unknown location")
        }.sorted { $0.pid < $1.pid }
    }
}
