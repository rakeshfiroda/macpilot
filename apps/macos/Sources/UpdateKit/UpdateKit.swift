import CryptoKit
import Foundation

/// What CI publishes next to MacPilot.zip in the release "mac-latest" (MacPilot.json).
public struct UpdateManifest: Codable, Equatable, Sendable {
    public let commit: String
    public let build: Int
    public let sha256: String
    public let size: Int

    public init(commit: String, build: Int, sha256: String, size: Int) {
        self.commit = commit
        self.build = build
        self.sha256 = sha256
        self.size = size
    }

    public var shortCommit: String { String(commit.prefix(7)) }

    /// Parses and checks the manifest's shape. Anything unexpected is rejected rather than trusted.
    public static func parse(_ data: Data) throws -> UpdateManifest {
        guard data.count <= 4096, let m = try? JSONDecoder().decode(UpdateManifest.self, from: data) else {
            throw UpdateError.badManifest
        }
        let hex = CharacterSet(charactersIn: "0123456789abcdef")
        guard m.commit.count == 40, m.commit.unicodeScalars.allSatisfy(hex.contains),
              m.sha256.count == 64, m.sha256.unicodeScalars.allSatisfy(hex.contains),
              m.build > 0, m.size > 0, m.size <= UpdateManifest.maxSize else {
            throw UpdateError.badManifest
        }
        return m
    }

    public static let maxSize = 200 * 1024 * 1024
}

/// The running app's build, from its Info.plist (stamped by build-mac-app.sh).
public struct InstalledBuild: Equatable, Sendable {
    public let commit: String?
    public let build: Int

    public init(commit: String?, build: Int) {
        self.commit = commit
        self.build = build
    }

    public init(infoDictionary info: [String: Any]?) {
        let commit = info?["MacPilotCommit"] as? String
        self.commit = (commit?.count == 40) ? commit : nil
        self.build = Int(info?["CFBundleVersion"] as? String ?? "") ?? 0
    }

    public var shortCommit: String? { commit.map { String($0.prefix(7)) } }

    /// A published build is offered only if it is a different commit with a higher build number
    /// (local builds are 0, so CI's builds count as newer; an older CI build is never offered).
    public func isOlder(than manifest: UpdateManifest) -> Bool {
        manifest.commit != commit && manifest.build > build
    }
}

public enum UpdateError: Error, Equatable, LocalizedError {
    case notConfigured
    case badManifest
    case http(Int)
    case checksumMismatch
    case notMacPilot
    case wrongBuild
    case signingFailed(String)
    case signatureWouldResetPermissions
    case install(String)

    public var errorDescription: String? {
        switch self {
        case .notConfigured: return "This build has no update address."
        case .badManifest: return "The published update information isn't valid."
        case .http(let code): return "GitHub answered \(code). Try again later."
        case .checksumMismatch: return "The download didn't match its checksum. Try again in a minute."
        case .notMacPilot: return "The download isn't a MacPilot app."
        case .wrongBuild: return "The download is a different build than announced. Try again in a minute."
        case .signingFailed(let detail):
            return "Couldn't sign with your certificate. Check it's in Keychain Access › login › My Certificates. \(detail)"
        case .signatureWouldResetPermissions:
            return "The new app would be signed by a different certificate, so macOS would reset its permissions. Nothing was changed."
        case .install(let detail): return "Couldn't replace the app: \(detail)"
        }
    }
}

public enum UpdateChecks {
    /// SHA-256 of a file as lowercase hex, read in chunks.
    public static func sha256Hex(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
            hasher.update(data: chunk)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    /// The new app's designated requirement must name a certificate (an ad hoc signature would
    /// make macOS forget Accessibility and Keychain access) and, when the running app is already
    /// certificate-signed, be exactly the same requirement.
    public static func checkRequirement(current: String?, new: String) throws {
        guard new.contains("certificate") else { throw UpdateError.signatureWouldResetPermissions }
        if let current, current.contains("certificate"), current != new {
            throw UpdateError.signatureWouldResetPermissions
        }
    }

    /// True when the running app is ad hoc signed, so this update is the one that moves it to the
    /// certificate and macOS asks for permissions one last time.
    public static func isFirstCertificateUpdate(current: String?) -> Bool {
        !(current?.contains("certificate") ?? false)
    }
}
