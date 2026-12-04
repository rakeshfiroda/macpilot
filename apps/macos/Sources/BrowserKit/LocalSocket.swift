import Darwin
import Foundation
import ProtocolKit
import Security

/// Unix domain socket between the native messaging host and the agent. The socket lives in a
/// folder only this user can open (0700), the agent checks that the peer runs as the same user
/// and is the MacPilotHost executable shipped next to it, and the host checks the agent's user.
public enum LocalSocket {
    public static var directory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("MacPilot", isDirectory: true)
    }

    public static var path: String { directory.appendingPathComponent("browser.sock").path }

    static func address(_ path: String) -> sockaddr_un? {
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else { return nil }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            raw.copyBytes(from: bytes)
            raw[bytes.count] = 0
        }
        return addr
    }

    /// Creates the listening socket (agent side). Replaces a stale socket file.
    public static func listen() throws -> Int32 {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        _ = chmod(directory.path, 0o700)
        unlink(path)
        guard var addr = address(path) else { throw POSIXError(.ENAMETOOLONG) }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { throw POSIXError(.init(rawValue: errno) ?? .EIO) }
        let ok = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard ok == 0, chmod(path, 0o600) == 0, Darwin.listen(fd, 4) == 0 else {
            let e = errno
            close(fd)
            throw POSIXError(.init(rawValue: e) ?? .EIO)
        }
        return fd
    }

    /// Connects to the agent (host side). Returns nil if the agent is not running.
    public static func connect() -> Int32? {
        guard var addr = address(path) else { return nil }
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        let ok = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard ok == 0, peerIsSameUser(fd) else {
            close(fd)
            return nil
        }
        return fd
    }

    public static func peerIsSameUser(_ fd: Int32) -> Bool {
        var uid: uid_t = 0
        var gid: gid_t = 0
        return getpeereid(fd, &uid, &gid) == 0 && uid == getuid()
    }

    /// Agent side: the peer must run as this user and be a validly signed copy of
    /// `expectedExecutable` (the MacPilotHost binary inside this app bundle).
    public static func peerIsTrustedHost(_ fd: Int32, expectedExecutable: URL) -> Bool {
        guard peerIsSameUser(fd) else { return false }
        var token = audit_token_t()
        var length = socklen_t(MemoryLayout<audit_token_t>.size)
        // SOL_LOCAL = 0, LOCAL_PEERTOKEN = 6 (sys/un.h)
        guard getsockopt(fd, 0, 6, &token, &length) == 0 else { return false }
        let tokenData = Data(bytes: &token, count: Int(length))
        var code: SecCode?
        let attributes = [kSecGuestAttributeAudit: tokenData] as CFDictionary
        guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess, let code else { return false }
        var staticCode: SecStaticCode?
        guard SecCodeCopyStaticCode(code, [], &staticCode) == errSecSuccess, let staticCode else { return false }
        var url: CFURL?
        guard SecCodeCopyPath(staticCode, [], &url) == errSecSuccess, let url = url as URL? else { return false }
        guard url.resolvingSymlinksInPath().standardizedFileURL.path
                == expectedExecutable.resolvingSymlinksInPath().standardizedFileURL.path else { return false }
        return SecCodeCheckValidity(code, [], nil) == errSecSuccess
    }

    /// Writes all of `data`. Returns false if the peer went away.
    @discardableResult
    public static func writeAll(_ fd: Int32, _ data: Data) -> Bool {
        data.withUnsafeBytes { raw in
            var offset = 0
            while offset < raw.count {
                let n = Darwin.write(fd, raw.baseAddress! + offset, raw.count - offset)
                if n < 0 && errno == EINTR { continue }
                if n <= 0 { return false }
                offset += n
            }
            return true
        }
    }
}
