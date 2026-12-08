import AppKit
import Foundation
import Security
import UpdateKit

/// "Update and Restart": installs the newest green build of main, published by CI as the release
/// "mac-latest", in place of the running app.
///
/// 1. Reads MacPilot.json (commit, build, SHA-256, size); offers it only if newer.
/// 2. Downloads MacPilot.zip and checks its size and SHA-256 against the manifest.
/// 3. Unzips it and checks it is MacPilot, of the announced commit.
/// 4. Signs it with the user's own certificate ("MacPilot Local", in their login keychain), so
///    macOS keeps Accessibility and Keychain access. Refuses if that would change the signer.
/// 5. Moves the running app to the Trash, puts the new one in its place, quits, and a tiny shell
///    waits for this process to exit before opening the new app.
/// Nothing is replaced until steps 1–4 have passed.
@MainActor
final class AppUpdater: ObservableObject {
    enum Phase: Equatable {
        case idle
        case checking
        case upToDate
        case available(UpdateManifest)
        case downloading(UpdateManifest)
        case verifying(UpdateManifest)
        case signing(UpdateManifest)
        case restarting(UpdateManifest)
        case failed(String, UpdateManifest?)

        var isBusy: Bool {
            switch self {
            case .checking, .downloading, .verifying, .signing, .restarting: return true
            default: return false
            }
        }

        var isFailed: Bool {
            if case .failed = self { return true }
            return false
        }

        var manifest: UpdateManifest? {
            switch self {
            case .available(let m), .downloading(let m), .verifying(let m), .signing(let m), .restarting(let m): return m
            case .failed(_, let m): return m
            default: return nil
            }
        }
    }

    @Published private(set) var phase: Phase = .idle
    @Published private(set) var lastChecked: Date?
    @Published var autoCheck: Bool {
        didSet { defaults.set(autoCheck, forKey: Keys.autoCheck); scheduleTimer() }
    }
    @Published var signingIdentity: String {
        didSet { defaults.set(signingIdentity, forKey: Keys.identity) }
    }

    let installed = InstalledBuild(infoDictionary: Bundle.main.infoDictionary)
    private let baseURL: URL? = (Bundle.main.object(forInfoDictionaryKey: "MacPilotUpdateURL") as? String)
        .flatMap(URL.init(string:))
    private let defaults = UserDefaults.standard
    private var timer: Timer?

    private enum Keys {
        static let autoCheck = "update.autoCheck"
        static let identity = "update.signingIdentity"
    }

    init() {
        autoCheck = defaults.object(forKey: Keys.autoCheck) as? Bool ?? true
        signingIdentity = defaults.string(forKey: Keys.identity) ?? "MacPilot Local"
    }

    var isConfigured: Bool { baseURL != nil }

    var installedLabel: String {
        let build = installed.build > 0 ? "Build \(installed.build)" : "Local build"
        return installed.shortCommit.map { "\(build) · \($0)" } ?? build
    }

    /// True when the running app is still ad hoc signed: the next update asks for permissions once more.
    var nextUpdateResetsPermissions: Bool {
        UpdateChecks.isFirstCertificateUpdate(current: Self.requirement(of: Bundle.main.bundleURL))
    }

    func start() {
        scheduleTimer()
        // A first check shortly after launch, off the critical start-up path.
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            guard let self, self.autoCheck else { return }
            Task { await self.check() }
        }
    }

    /// Opening the menu re-checks when the last check is older than 30 minutes.
    func checkIfStale() {
        guard autoCheck, !phase.isBusy else { return }
        if let lastChecked, Date().timeIntervalSince(lastChecked) < 30 * 60 { return }
        Task { await check() }
    }

    func check() async {
        guard !phase.isBusy else { return }
        guard let baseURL else { phase = .failed(UpdateError.notConfigured.localizedDescription, nil); return }
        phase = .checking
        do {
            let data = try await Self.fetch(baseURL.appendingPathComponent("MacPilot.json"))
            let manifest = try UpdateManifest.parse(data)
            lastChecked = Date()
            phase = installed.isOlder(than: manifest) ? .available(manifest) : .upToDate
        } catch {
            lastChecked = Date()
            phase = .failed("Couldn't check for updates. \(Self.describe(error))", nil)
        }
    }

    func install() {
        guard let manifest = phase.manifest, !phase.isBusy, let baseURL else { return }
        let identity = signingIdentity.trimmingCharacters(in: .whitespaces)
        let target = Bundle.main.bundleURL
        let current = Self.requirement(of: target)
        Task {
            do {
                phase = .downloading(manifest)
                let work = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                                       appropriateFor: target, create: true)
                let zip = work.appendingPathComponent("MacPilot.zip")
                try await Self.download(baseURL.appendingPathComponent("MacPilot.zip"), to: zip)

                phase = .verifying(manifest)
                let app = try await Task.detached {
                    try Self.unpackAndCheck(zip: zip, in: work, manifest: manifest)
                }.value

                phase = .signing(manifest)
                try await Task.detached {
                    try Self.sign(app: app, identity: identity)
                    guard let new = Self.requirement(of: app) else { throw UpdateError.signingFailed("No signature.") }
                    try UpdateChecks.checkRequirement(current: current, new: new)
                }.value

                phase = .restarting(manifest)
                try Self.swap(installed: target, with: app)
                Self.relaunchAfterExit(path: target.path)
                try? FileManager.default.removeItem(at: work)
                NSApp.terminate(nil)
            } catch {
                phase = .failed(Self.describe(error), manifest)
            }
        }
    }

    // MARK: - Steps

    private func scheduleTimer() {
        timer?.invalidate()
        timer = nil
        guard autoCheck else { return }
        let t = Timer(timeInterval: 6 * 3600, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in await self?.check() }
        }
        t.tolerance = 600
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    private static func fetch(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("MacPilot-Updater", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw UpdateError.http(code) }
        return data
    }

    private static func download(_ url: URL, to destination: URL) async throws {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 120)
        request.setValue("MacPilot-Updater", forHTTPHeaderField: "User-Agent")
        let (file, response) = try await URLSession.shared.download(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw UpdateError.http(code) }
        try? FileManager.default.removeItem(at: destination)
        try FileManager.default.moveItem(at: file, to: destination)
    }

    nonisolated private static func unpackAndCheck(zip: URL, in work: URL, manifest: UpdateManifest) throws -> URL {
        let size = (try FileManager.default.attributesOfItem(atPath: zip.path)[.size] as? Int) ?? -1
        guard size == manifest.size, try UpdateChecks.sha256Hex(of: zip) == manifest.sha256 else {
            throw UpdateError.checksumMismatch
        }
        let out = work.appendingPathComponent("unpacked")
        try? FileManager.default.removeItem(at: out)
        try run("/usr/bin/ditto", ["-x", "-k", zip.path, out.path])
        let app = out.appendingPathComponent("MacPilot.app")
        guard let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist")) as? [String: Any],
              info["CFBundleIdentifier"] as? String == "dev.macpilot.agent",
              FileManager.default.isExecutableFile(atPath: app.appendingPathComponent("Contents/MacOS/MacPilot").path),
              FileManager.default.isExecutableFile(atPath: app.appendingPathComponent("Contents/MacOS/MacPilotHost").path)
        else { throw UpdateError.notMacPilot }
        guard info["MacPilotCommit"] as? String == manifest.commit else { throw UpdateError.wrongBuild }
        return app
    }

    /// Same steps as scripts/sign-mac-app.sh: the Chrome helper first, then the app.
    nonisolated private static func sign(app: URL, identity: String) throws {
        guard !identity.isEmpty, identity != "-" else { throw UpdateError.signingFailed("No certificate name set.") }
        let host = app.appendingPathComponent("Contents/MacOS/MacPilotHost").path
        do {
            try run("/usr/bin/codesign", ["--force", "--sign", identity, "--options", "runtime", "--timestamp=none",
                                          "--identifier", "dev.macpilot.host", host])
            // Builds that ship entitlements (Apple Events for Dark Mode) keep them when re-signed.
            let entitlements = app.appendingPathComponent("Contents/Resources/MacPilot.entitlements")
            let extra = FileManager.default.fileExists(atPath: entitlements.path) ? ["--entitlements", entitlements.path] : []
            try run("/usr/bin/codesign", ["--force", "--sign", identity, "--options", "runtime", "--timestamp=none",
                                          "--identifier", "dev.macpilot.agent"] + extra + [app.path])
            try run("/usr/bin/codesign", ["--verify", "--strict", app.path])
        } catch UpdateError.install(let detail) {
            throw UpdateError.signingFailed(detail)
        }
    }

    /// The designated requirement of the app at `url`, as text (nil if unsigned).
    nonisolated static func requirement(of url: URL) -> String? {
        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code else { return nil }
        var req: SecRequirement?
        guard SecCodeCopyDesignatedRequirement(code, [], &req) == errSecSuccess, let req else { return nil }
        var text: CFString?
        guard SecRequirementCopyString(req, [], &text) == errSecSuccess else { return nil }
        return text as String?
    }

    /// Old app to the Trash (so it can be put back), new app into its place. If the move fails,
    /// the old app is restored.
    private static func swap(installed target: URL, with app: URL) throws {
        let fm = FileManager.default
        var trashed: NSURL?
        do {
            try fm.trashItem(at: target, resultingItemURL: &trashed)
        } catch {
            throw UpdateError.install(error.localizedDescription)
        }
        do {
            try fm.moveItem(at: app, to: target)
        } catch {
            if let trashed = trashed as URL? { try? fm.moveItem(at: trashed, to: target) }
            throw UpdateError.install(error.localizedDescription)
        }
    }

    /// A detached shell waits for this process to exit, then opens the new app. The pid and path are
    /// passed as arguments, never pasted into the script text.
    private static func relaunchAfterExit(path: String) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", "while /bin/kill -0 \"$1\" 2>/dev/null; do /bin/sleep 0.2; done; /usr/bin/open \"$2\"",
                       "macpilot-relaunch", String(ProcessInfo.processInfo.processIdentifier), path]
        try? p.run()
    }

    @discardableResult
    nonisolated private static func run(_ tool: String, _ args: [String]) throws -> String {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: tool)
        p.arguments = args
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = pipe
        try p.run()
        let output = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        p.waitUntilExit()
        guard p.terminationStatus == 0 else {
            let last = output.split(separator: "\n").last.map(String.init) ?? "exit \(p.terminationStatus)"
            throw UpdateError.install(last)
        }
        return output
    }

    private static func describe(_ error: Error) -> String {
        if let e = error as? UpdateError {
            if e == .http(404) { return "No published build was found yet." }
            return e.localizedDescription
        }
        if let e = error as? URLError {
            switch e.code {
            case .notConnectedToInternet, .networkConnectionLost: return "The Mac is offline."
            case .timedOut: return "GitHub didn't answer in time."
            default: return e.localizedDescription
            }
        }
        return error.localizedDescription
    }
}
