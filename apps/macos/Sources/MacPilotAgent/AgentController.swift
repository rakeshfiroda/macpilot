import AgentCore
import AppKit
import AudioKit
import BrowserKit
import CloudAPI
import Foundation
import Network
import ProtocolKit
import Security
import SecurityKit
import ServiceManagement
import SystemKit
import TransportKit

/// App-level coordinator. Everything security-relevant (verification, trust, replay) lives in
/// the tested libraries; this type wires them to the UI, the cloud API and the transport.
@MainActor
final class AgentController: ObservableObject {
    enum LinkState: Equatable {
        case unlinked
        case linking(code: String, url: String, fingerprint: String)
        case linked(deviceId: String)
    }

    enum PairingState: Equatable {
        case idle
        case waiting(code: String, url: String)
        case claimed(challengeId: String, name: String, fingerprint: String)
    }

    static let agentVersion = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0.1.0"
    static let defaultServer = "https://"

    @Published private(set) var link: LinkState = .unlinked
    @Published private(set) var pairing: PairingState = .idle
    @Published private(set) var transportStatus: TransportStatus = .offline {
        didSet { updateResponsiveness() }
    }
    @Published private(set) var audio: AudioOutputStatus = .noDevice
    @Published private(set) var trusted: [TrustedController] = []
    @Published private(set) var paused: Bool = UserDefaults.standard.bool(forKey: "remoteAccessPaused") {
        didSet { updateResponsiveness() }
    }
    @Published private(set) var emergencyStopped = false
    @Published var lastError: String?
    /// Other running MacPilot apps (an old build that still starts at login, for example).
    @Published private(set) var otherCopies: [OtherCopy] = []
    @Published var serverURL: String = UserDefaults.standard.string(forKey: "serverURL") ?? AgentController.defaultServer
    @Published private(set) var keyKind: String = ""
    @Published private(set) var battery: BatteryStatus?
    @Published private(set) var keepAwake: KeepAwakeSettings = AgentController.loadKeepAwake()
    @Published private(set) var keepAwakeActive = false
    @Published private(set) var accessibilityTrusted = false
    @Published private(set) var lastAction: LastAction?
    @Published private(set) var monitorLive = false
    @Published private(set) var builtInDisplay = false
    @Published private(set) var browserStatus = BrowserStatus(chromeInstalled: false, chromeRunning: false, extensionConnected: false)
    @Published private(set) var chromeIntegration: ChromeIntegration.State = .notInstalled
    @Published private(set) var scheduleRows: [ScheduleRow] = []
    @Published private(set) var recentRuns: [RunRecord] = []
    @Published private(set) var clipboardPolicy = AgentController.loadClipboardPolicy()
    /// How many texts the in-memory clipboard history holds (Settings shows it; never the text).
    @Published private(set) var clipboardHistoryCount = 0
    /// Low-battery notification threshold (0 = off). Phase 5 part 2.
    @Published private(set) var batteryNotifyBelow: Int = UserDefaults.standard.object(forKey: "notify.batteryBelow") as? Int
        ?? BatteryAlert.defaultThreshold
    private lazy var batteryAlert = BatteryAlert(threshold: batteryNotifyBelow)
    /// Charge level that sends "charged" (0 = off), and the two Mac health alerts.
    @Published private(set) var chargedNotifyAt: Int = UserDefaults.standard.object(forKey: "notify.chargedAt") as? Int
        ?? ChargedAlert.defaultTarget
    @Published private(set) var highCPUNotify: Bool = UserDefaults.standard.object(forKey: "notify.highCPU") as? Bool ?? true
    @Published private(set) var lowStorageNotify: Bool = UserDefaults.standard.object(forKey: "notify.lowStorage") as? Bool ?? true
    private lazy var chargedAlert = ChargedAlert(target: chargedNotifyAt)
    private lazy var highCPUAlert = HighCPUAlert(enabled: highCPUNotify)
    private lazy var lowStorageAlert = LowStorageAlert(enabled: lowStorageNotify)
    private var slowTicks = 0
    private var refusals = RefusalCoalescer()
    private var historyCountTimer: Timer?

    /// Scenes and schedules saved by paired phones; stored in Application Support.
    let automation = AutomationEngine(file: try? AgentController.supportFile("automations.json"))
    private let clipboard = MacClipboardSystem()
    private let clipboardHistory = MacClipboardHistory()
    private let urlOpener = MacURLOpener()
    private let appearance = MacAppearanceSystem()
    private let savedVolume = DefaultsSavedVolumeStore()

    private let secrets: SecretStore = KeychainSecretStore()
    private var key: DeviceKey?
    private var trust: TrustStore?
    private var replay: ReplayStore?
    private let audioSystem = CoreAudioSystem()
    private let power = MacPowerSystem()
    private let keys = MacKeyEventSystem()
    private let monitor = MacMonitorSystem()
    private let apps = MacAppsSystem()
    /// MacPilotHost ships next to the agent executable (Contents/MacOS in the app bundle).
    static let hostExecutable = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("MacPilotHost")
    private let bridge = BrowserBridge(expectedHost: AgentController.hostExecutable)
    private lazy var chrome = ChromeBrowser(bridge: bridge)
    private var browserRefreshPending = false
    private var lastBrowserPublish: Date = .distantPast
    /// Held while this Mac is reachable from a phone, so macOS does not App Nap the agent.
    private var responsiveActivity: NSObjectProtocol?
    private var system: SystemServices {
        SystemServices(power: power, keys: keys, monitor: monitor, apps: apps, browser: chrome,
                       clipboard: clipboard, urls: urlOpener, clipboardHistory: clipboardHistory,
                       appearance: appearance, savedVolume: savedVolume)
    }
    private var monitorTimer: Timer?
    private var slowTimer: Timer?
    private var appsRefreshPending = false
    private let pathMonitor = NWPathMonitor()
    private var lastPathSatisfied: Bool?
    private var router: CommandRouter?
    private var transport: AblyRealtimeTransport?
    private var pollTask: Task<Void, Never>?
    private var pairingTask: Task<Void, Never>?
    private var wakeObserver: NSObjectProtocol?
    private var screenObserver: NSObjectProtocol?
    private var displayObservers: [NSObjectProtocol] = []
    private var launchObservers: [NSObjectProtocol] = []

    private struct Registration: Codable {
        let deviceId: String
        let server: String
    }

    func start() {
        startClipboardHistory()
        // Local audio readout does not depend on the Keychain, so set it up first.
        audio = audioSystem.outputStatus()
        // Observe audio for the whole app lifetime: the menu shows it even when not linked,
        // and audioChanged() also publishes to the phone while online.
        audioSystem.startObserving { [weak self] in
            Task { @MainActor [weak self] in await self?.audioChanged() }
        }
        battery = power.battery()
        accessibilityTrusted = keys.accessibilityTrusted()
        builtInDisplay = keys.refreshDisplays()
        // Lid opened or closed, monitor connected or removed: re-check the built-in display.
        screenObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor [weak self] in await self?.screensChanged() }
        }
        // Screens off / on (display sleep), so the phone can offer "Screen On" at the right time.
        let ws = NSWorkspace.shared.notificationCenter
        for (name, asleep) in [(NSWorkspace.screensDidSleepNotification, true), (NSWorkspace.screensDidWakeNotification, false)] {
            displayObservers.append(ws.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor [weak self] in
                    guard let router = self?.router else { return }
                    self?.publish(await router.setDisplayAsleep(asleep))
                }
            })
        }
        // Another MacPilot (an old build, say) running at the same time.
        refreshOtherCopies()
        for name in [NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
            launchObservers.append(ws.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor [weak self] in self?.refreshOtherCopies() }
            })
        }
        power.startObserving { [weak self] in
            Task { @MainActor [weak self] in await self?.powerChanged() }
        }
        startBrowserLink()
        appearance.startObserving { [weak self] in
            Task { @MainActor [weak self] in
                guard let router = self?.router else { return }
                self?.publish(await router.refreshAppearance())
            }
        }
        apps.startObserving { [weak self] in
            Task { @MainActor [weak self] in self?.appsChanged() }
        }
        // Battery level, Remote Access Mode expiry, and the Accessibility permission (which has
        // no change notification) are re-read once a minute. Cheap: no sampling happens here.
        slowTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in await self?.slowTick() }
        }
        slowTimer?.tolerance = 10
        // Reconnect as soon as the network comes back instead of waiting for Ably's backoff.
        pathMonitor.pathUpdateHandler = { [weak self] path in
            let satisfied = path.status == .satisfied
            Task { @MainActor [weak self] in self?.networkChanged(satisfied: satisfied) }
        }
        pathMonitor.start(queue: DispatchQueue(label: "dev.macpilot.network"))
        do {
            let key = try DeviceKey.loadOrCreate(store: secrets)
            self.key = key
            keyKind = key.kind == .secureEnclave ? "Secure Enclave" : "Keychain (software)"
            let trust = try TrustStore(store: secrets)
            self.trust = trust
            trusted = trust.all
            replay = try ReplayStore(path: Self.supportFile("replay.sqlite").path)
        } catch let error as KeychainError where error.status == errSecUserCanceled || error.status == errSecAuthFailed {
            lastError = "Keychain access was denied. MacPilot keeps its device key there; quit and reopen MacPilot, then choose Always Allow."
            return
        } catch {
            lastError = "Could not open the local key store: \(error)"
            return
        }
        wakeObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.transport?.reconnectNow()
                await self?.router?.didWake()
            }
        }
        if let data = try? secrets.read("registration.v1"),
           let reg = try? JSONDecoder().decode(Registration.self, from: data) {
            serverURL = reg.server
            link = .linked(deviceId: reg.deviceId)
            goOnline(deviceId: reg.deviceId)
        }
    }

    nonisolated static func supportFile(_ name: String) throws -> URL {
        let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("MacPilot", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return dir.appendingPathComponent(name)
    }

    private func api() -> CloudAPI? {
        guard let key, let url = URL(string: serverURL), url.scheme == "https" || url.host == "localhost", url.host != nil else {
            lastError = "Enter the HTTPS address of your MacPilot web app first."
            return nil
        }
        return CloudAPI(baseURL: url, signer: key)
    }

    // MARK: - Linking

    func startLinking() {
        guard let api = api() else { return }
        UserDefaults.standard.set(serverURL, forKey: "serverURL")
        lastError = nil
        pollTask?.cancel()
        let info = SystemInfo.current(agentVersion: Self.agentVersion)
        pollTask = Task {
            do {
                let start = try await api.startEnrollment(info: [
                    "name": .string(info.name), "osVersion": .string(info.osVersion),
                    "architecture": .string(info.architecture), "model": .string(info.model),
                    "agentVersion": .string(info.agentVersion),
                ])
                link = .linking(code: start.userCode, url: start.verificationUrl, fingerprint: start.fingerprint)
                while !Task.isCancelled {
                    try await Task.sleep(for: .seconds(3))
                    let poll = try await api.pollEnrollment(enrollmentId: start.enrollmentId, pollSecret: start.pollSecret)
                    if poll.status == "approved", let deviceId = poll.deviceId {
                        let reg = Registration(deviceId: deviceId, server: serverURL)
                        try secrets.write("registration.v1", try JSONEncoder().encode(reg))
                        link = .linked(deviceId: deviceId)
                        goOnline(deviceId: deviceId)
                        return
                    }
                    if poll.status == "expired" {
                        link = .unlinked
                        lastError = "The link code expired. Try again."
                        return
                    }
                }
            } catch is CancellationError {
            } catch {
                link = .unlinked
                lastError = "\(error)"
            }
        }
    }

    func cancelLinking() {
        pollTask?.cancel()
        link = .unlinked
    }

    /// Forget the account link and all paired phones on this Mac.
    func unlink() {
        goOffline()
        try? secrets.delete("registration.v1")
        try? trust?.revokeAll()
        trusted = []
        link = .unlinked
    }

    // MARK: - Realtime

    private func goOnline(deviceId: String) {
        guard let trust, let replay, let api = api() else { return }
        let state = DeviceStateStore(deviceId: deviceId)
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: replay, state: state, audio: audioSystem,
                                   system: system, info: SystemInfo.current(agentVersion: Self.agentVersion),
                                   paused: paused, keepAwake: keepAwake, automation: automation,
                                   clipboardPolicy: clipboardPolicy)
        let transport = AblyRealtimeTransport(deviceId: deviceId, api: api)
        self.router = router
        self.transport = transport
        emergencyStopped = false

        transport.connect(onCommand: { [weak self] json in
            Task { @MainActor [weak self] in await self?.handle(json) }
        }, onStatus: { [weak self] status in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.transportStatus = status
                // After every (re)connect publish a fresh snapshot so phones resynchronize.
                if status == .connected, let router = self.router {
                    self.transport?.publish(state: await router.snapshot())
                }
            }
        })
        Task {
            await router.setKeepAwakeObserver { settings in
                Task { @MainActor [weak self] in self?.keepAwakeChanged(settings) }
            }
            await router.setRefusalObserver { reason in
                Task { @MainActor [weak self] in self?.commandRefused(reason) }
            }
            await self.automation.setEventSink { event in
                Task { @MainActor [weak self] in self?.report(event) }
            }
            await router.setStateSink { [weak self] messages in
                await MainActor.run {
                    self?.publish(messages)
                    self?.refreshAutomationRows()
                }
            }
            let snapshot = await router.start()
            transport.publish(state: snapshot)
            await automation.startTimer()
            refreshAutomationRows()
            audio = audioSystem.outputStatus()
            await syncFromRouter()
        }
    }

    /// Before quitting. Returns whether a connection was closed (worth a moment to send).
    func prepareToQuit() -> Bool {
        let wasOnline = transport != nil
        goOffline()
        return wasOnline
    }

    private func goOffline() {
        let automation = automation
        Task { await automation.stop() }
        transport?.disconnect()
        transport = nil
        router = nil
        transportStatus = .offline
        stopMonitorTimer()
        // Offline the Mac is not reachable anyway, so Remote Access Mode stops holding the Mac awake.
        keepAwakeActive = power.setPreventIdleSleep(false)
    }

    private func handle(_ json: JSONValue) async {
        guard let router, let transport else { return }
        let out = await router.handle(json)
        for message in out.state { transport.publish(state: message) }
        for result in out.results { transport.publish(result: result) }
        audio = audioSystem.outputStatus()
        await syncFromRouter()
        if await router.monitorLive { startMonitorTimer() }
        if let deferred = out.deferred { await deferred() }
    }

    private func publish(_ messages: [StateMessage]) {
        guard let transport else { return }
        for message in messages { transport.publish(state: message) }
    }

    /// Mirrors router-owned state into the menu.
    private func syncFromRouter() async {
        guard let router else { return }
        lastAction = await router.lastAction
        monitorLive = await router.monitorLive
        keepAwake = await router.keepAwake
    }

    private func powerChanged() async {
        battery = power.battery()
        if let percent = batteryAlert.observe(battery) { report(.batteryLow(percent: percent)) }
        if let percent = chargedAlert.observe(battery) { report(.batteryCharged(percent: percent)) }
        guard let router else { return }
        publish(await router.refreshPower())
        await syncFromRouter()
        keepAwakeActive = keepAwake.enabled && KeepAwakePolicy.evaluate(keepAwake, battery: battery, now: currentTimeMillis()).active && !paused
    }

    /// Launch/quit/activate notifications arrive in bursts; publish the list once per burst.
    private func appsChanged() {
        guard router != nil, !appsRefreshPending else { return }
        appsRefreshPending = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(400))
            guard let self else { return }
            self.appsRefreshPending = false
            self.browserStatus = self.chrome.status()
            guard let router = self.router else { return }
            self.publish(await router.refreshApps())
            self.publish(await router.refreshBrowser())
        }
    }

    // MARK: - Chrome

    private func startBrowserLink() {
        do {
            try bridge.start { [weak self] in
                Task { @MainActor [weak self] in self?.browserChanged() }
            }
        } catch {
            lastError = "Could not start the Chrome link: \(error.localizedDescription)"
        }
        chromeIntegration = ChromeIntegration.state(hostPath: Self.hostExecutable.path)
        // Keep the registration pointing at this copy of the app (e.g. after it was moved).
        if chromeIntegration == .needsUpdate { installChromeIntegration() }
        browserStatus = chrome.status()
    }

    /// Extension events can arrive several times a second. The first change is published at
    /// once (so the phone sees play/pause without a wait); later ones at most every 150 ms.
    private func browserChanged() {
        guard !browserRefreshPending else { return }
        browserRefreshPending = true
        let wait = max(0, 0.15 - Date().timeIntervalSince(lastBrowserPublish))
        Task { @MainActor [weak self] in
            if wait > 0 { try? await Task.sleep(for: .milliseconds(Int(wait * 1000))) }
            guard let self else { return }
            self.browserRefreshPending = false
            self.lastBrowserPublish = Date()
            self.browserStatus = self.chrome.status()
            guard let router = self.router else { return }
            self.publish(await router.refreshBrowser())
        }
    }

    /// A menu bar app with no window is App Napped by macOS when idle: its timers and network
    /// callbacks are delayed, which made the first command after a quiet spell slow. While the
    /// Mac is connected and remote access is not paused, tell macOS the agent is doing
    /// user-initiated work. This does not keep the Mac awake (idle sleep stays allowed).
    private func updateResponsiveness() {
        let wanted: Bool
        if case .connected = transportStatus { wanted = !paused } else { wanted = false }
        if wanted, responsiveActivity == nil {
            responsiveActivity = ProcessInfo.processInfo.beginActivity(
                options: [.userInitiatedAllowingIdleSystemSleep],
                reason: "Responding to commands from paired phones")
        } else if !wanted, let activity = responsiveActivity {
            ProcessInfo.processInfo.endActivity(activity)
            responsiveActivity = nil
        }
    }

    /// Registers MacPilotHost with Chrome (local click only).
    func installChromeIntegration() {
        do {
            try ChromeIntegration.install(hostPath: Self.hostExecutable.path)
        } catch {
            lastError = "Could not register MacPilot with Chrome: \(error.localizedDescription)"
        }
        chromeIntegration = ChromeIntegration.state(hostPath: Self.hostExecutable.path)
    }

    func removeChromeIntegration() {
        try? ChromeIntegration.uninstall()
        chromeIntegration = ChromeIntegration.state(hostPath: Self.hostExecutable.path)
    }

    /// The unpacked extension bundled in the app is copied to a stable folder, because Chrome
    /// keeps loading an unpacked extension from the folder it was added from.
    static var extensionFolder: URL { LocalSocket.directory.appendingPathComponent("ChromeExtension", isDirectory: true) }

    var bundledExtensionAvailable: Bool {
        Bundle.main.resourceURL.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent("ChromeExtension/manifest.json").path) } ?? false
    }

    func revealExtensionFolder() {
        guard let source = Bundle.main.resourceURL?.appendingPathComponent("ChromeExtension") else { return }
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: LocalSocket.directory, withIntermediateDirectories: true)
            if fm.fileExists(atPath: Self.extensionFolder.path) { try fm.removeItem(at: Self.extensionFolder) }
            try fm.copyItem(at: source, to: Self.extensionFolder)
            NSWorkspace.shared.activateFileViewerSelecting([Self.extensionFolder])
        } catch {
            lastError = "Could not prepare the extension folder: \(error.localizedDescription)"
        }
    }

    func openChromeExtensionsPage() {
        guard let app = ChromeBrowser.appURL, let url = URL(string: "chrome://extensions") else { return }
        NSWorkspace.shared.open([url], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration())
    }

    func refreshOtherCopies() {
        let running = NSWorkspace.shared.runningApplications.map {
            (bundleId: $0.bundleIdentifier, pid: $0.processIdentifier, path: $0.bundleURL?.path)
        }
        let found = OtherCopy.find(running: running, ownPid: ProcessInfo.processInfo.processIdentifier)
        if found != otherCopies { otherCopies = found }
    }

    /// A normal Quit of the other copy, only when the user taps the button.
    func quitOtherCopy(_ copy: OtherCopy) {
        NSRunningApplication(processIdentifier: copy.pid)?.terminate()
    }

    func showOtherCopy(_ copy: OtherCopy) {
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: copy.path)])
    }

    private func screensChanged() async {
        builtInDisplay = keys.refreshDisplays()
        guard let router else { return }
        publish(await router.refreshEnvironment())
    }

    private func slowTick() async {
        let now = currentTimeMillis()
        if let pending = refusals.flush(now: now) { report(pending) }
        // One cheap host_statistics read a minute; the disk every 10 minutes.
        if let event = highCPUAlert.observe(minuteAverage: monitor.cpuAverageSinceLastCheck(), now: now) { report(event) }
        if slowTicks % 10 == 0, let event = lowStorageAlert.observe(freeBytes: monitor.diskFreeBytes().map { Int64(clamping: $0) }, now: now) {
            report(event)
        }
        slowTicks += 1
        accessibilityTrusted = keys.accessibilityTrusted()
        builtInDisplay = keys.refreshDisplays()
        await powerChanged()
        guard let router else { return }
        publish(await router.refreshEnvironment())
    }

    private func networkChanged(satisfied: Bool) {
        defer { lastPathSatisfied = satisfied }
        guard satisfied, lastPathSatisfied == false, !emergencyStopped else { return }
        transport?.reconnectNow()
    }

    // MARK: - Live monitoring (only while a phone holds a lease)

    private func startMonitorTimer() {
        guard monitorTimer == nil else { return }
        monitorTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in await self?.monitorTick() }
        }
        monitorTimer?.tolerance = 0.3
    }

    private func stopMonitorTimer() {
        monitorTimer?.invalidate()
        monitorTimer = nil
        monitorLive = false
        monitor.resetTopApps()
    }

    private func monitorTick() async {
        guard let router else { return stopMonitorTimer() }
        publish(await router.monitorTick())
        if await !router.monitorLive { stopMonitorTimer() }
    }

    // MARK: - Remote Access Mode (local controls)

    private static func loadKeepAwake() -> KeepAwakeSettings {
        guard let data = UserDefaults.standard.data(forKey: "keepAwake.v1"),
              let settings = try? JSONDecoder().decode(KeepAwakeSettings.self, from: data) else { return .off }
        return settings
    }

    private func keepAwakeChanged(_ settings: KeepAwakeSettings) {
        keepAwake = settings
        if let data = try? JSONEncoder().encode(settings) { UserDefaults.standard.set(data, forKey: "keepAwake.v1") }
    }

    /// From the menu or Settings. Takes effect while MacPilot is online.
    func setKeepAwake(_ settings: KeepAwakeSettings) {
        keepAwakeChanged(settings)
        guard let router else { return }
        Task {
            publish(await router.setKeepAwake(settings))
            await powerChanged()
        }
    }

    func setKeepAwake(enabled: Bool, minutes: Int? = nil) {
        var s = keepAwake
        s.enabled = enabled
        s.until = enabled ? minutes.map { currentTimeMillis() + Int64($0) * 60_000 } : nil
        setKeepAwake(s)
    }

    func requestAccessibility() {
        MacKeyEventSystem.requestAccessibility()
        accessibilityTrusted = keys.accessibilityTrusted()
    }

    func openAccessibilitySettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
            NSWorkspace.shared.open(url)
        }
    }

    private func audioChanged() async {
        audio = audioSystem.outputStatus()
        guard let router, let transport else { return }
        for message in await router.refreshAudio() { transport.publish(state: message) }
    }

    // MARK: - Automations and clipboard (local controls)

    struct ScheduleRow: Identifiable, Equatable {
        let id: String
        let title: String
        let trigger: String
        let steps: [String]
        let enabled: Bool
        let needsApproval: Bool
        let nextRun: Date?
    }

    func refreshAutomationRows() {
        let automation = automation
        Task { @MainActor [weak self] in
            let scenes = await automation.scenes
            let schedules = await automation.schedules
            var rows: [ScheduleRow] = []
            for s in schedules {
                let scene = scenes.first { $0.id == s.sceneId }
                let name = scene?.name ?? "Scene"
                rows.append(ScheduleRow(
                    id: s.id, title: (s.name?.isEmpty == false ? s.name! : name),
                    trigger: AutomationText.trigger(s.trigger) + " · runs “\(name)”",
                    steps: scene?.steps.map { AutomationText.step($0) } ?? [],
                    enabled: s.enabled, needsApproval: await automation.needsApproval(s),
                    nextRun: await automation.nextRun(s).map { Date(timeIntervalSince1970: Double($0) / 1000) }))
            }
            let runs = Array(await automation.runs.prefix(8))
            self?.scheduleRows = rows
            self?.recentRuns = runs
        }
    }

    /// Approval happens only here, on the Mac, for schedules whose scene can sleep the Mac.
    func approveSchedule(_ id: String) {
        let automation = automation
        Task { @MainActor [weak self] in
            await automation.approve(scheduleId: id)
            self?.refreshAutomationRows()
        }
    }

    func setScheduleEnabled(_ id: String, _ enabled: Bool) {
        let automation = automation
        Task { @MainActor [weak self] in
            await automation.setEnabled(scheduleId: id, enabled)
            self?.refreshAutomationRows()
        }
    }

    private static func loadClipboardPolicy() -> ClipboardPolicy {
        let d = UserDefaults.standard
        return ClipboardPolicy(phonesCanSend: d.object(forKey: "clipboard.send") as? Bool ?? true,
                               phonesCanRead: d.bool(forKey: "clipboard.read"),
                               keepsHistory: d.bool(forKey: "clipboard.history"))
    }

    func clearClipboardHistory() {
        clipboardHistory.clear()
        clipboardHistoryCount = 0
    }

    /// Starts recording if it was left on, and keeps the Settings count current.
    private func startClipboardHistory() {
        clipboardHistory.setEnabled(clipboardPolicy.historyOn)
        historyCountTimer?.invalidate()
        historyCountTimer = nil
        // The Settings count only changes while history is recording.
        guard clipboardPolicy.historyOn else {
            clipboardHistoryCount = clipboardHistory.count
            return
        }
        historyCountTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let n = self.clipboardHistory.count
                if n != self.clipboardHistoryCount { self.clipboardHistoryCount = n }
            }
        }
    }

    // MARK: - Notifications (the server words them and sends them to the owner's phones)

    private func report(_ event: PushEvent) {
        guard !emergencyStopped, case .linked(let deviceId) = link, let api = api() else { return }
        let json = event.json
        Task {
            // Best effort: a missed notification must never affect control of the Mac.
            do { try await api.notify(deviceId: deviceId, event: json) } catch {}
        }
    }

    private func commandRefused(_ reason: PushEvent.RefusedReason) {
        if let event = refusals.record(reason, now: currentTimeMillis()) { report(event) }
    }

    func setBatteryNotifyBelow(_ value: Int) {
        batteryNotifyBelow = value
        UserDefaults.standard.set(value, forKey: "notify.batteryBelow")
        batteryAlert = BatteryAlert(threshold: value)
    }

    func setChargedNotifyAt(_ value: Int) {
        chargedNotifyAt = value
        UserDefaults.standard.set(value, forKey: "notify.chargedAt")
        chargedAlert = ChargedAlert(target: value)
    }

    func setHighCPUNotify(_ on: Bool) {
        highCPUNotify = on
        UserDefaults.standard.set(on, forKey: "notify.highCPU")
        highCPUAlert.enabled = on
    }

    func setLowStorageNotify(_ on: Bool) {
        lowStorageNotify = on
        UserDefaults.standard.set(on, forKey: "notify.lowStorage")
        lowStorageAlert.enabled = on
    }

    func setClipboardPolicy(_ policy: ClipboardPolicy) {
        clipboardPolicy = policy
        UserDefaults.standard.set(policy.phonesCanSend, forKey: "clipboard.send")
        UserDefaults.standard.set(policy.phonesCanRead, forKey: "clipboard.read")
        UserDefaults.standard.set(policy.keepsHistory, forKey: "clipboard.history")
        startClipboardHistory()
        clipboardHistoryCount = clipboardHistory.count
        guard let router else { return }
        Task { publish(await router.setClipboardPolicy(policy)) }
    }

    // MARK: - Safety controls

    func setPaused(_ value: Bool) {
        paused = value
        UserDefaults.standard.set(value, forKey: "remoteAccessPaused")
        guard let router, let transport else { return }
        Task {
            for message in await router.setPaused(value) { transport.publish(state: message) }
            await powerChanged()
        }
    }

    /// Works without the cloud: closes the realtime connection immediately and keeps it
    /// closed until the user reconnects from the menu.
    func emergencyDisconnect() {
        goOffline()
        emergencyStopped = true
    }

    func reconnect() {
        if case .linked(let deviceId) = link { goOnline(deviceId: deviceId) }
    }

    // MARK: - Pairing

    func startPairing() {
        guard case .linked(let deviceId) = link, let api = api() else { return }
        lastError = nil
        pairingTask?.cancel()
        pairingTask = Task {
            do {
                let challenge = try await api.createPairingChallenge(deviceId: deviceId)
                pairing = .waiting(code: challenge.code, url: challenge.pairingUrl)
                while !Task.isCancelled {
                    try await Task.sleep(for: .seconds(2))
                    let claim = try await api.pairing(deviceId: deviceId, challengeId: challenge.challengeId)
                    switch claim.status {
                    case "claimed":
                        guard let c = claim.controller else { continue }
                        // Recompute the fingerprint locally rather than trusting the server's.
                        guard let fp = keyFingerprint(publicKeyBase64URL: c.publicKey), fp == c.fingerprint else {
                            lastError = "The phone's key did not match its fingerprint. Pairing refused."
                            _ = try? await api.resolvePairing(deviceId: deviceId, challengeId: challenge.challengeId, approve: false)
                            pairing = .idle
                            return
                        }
                        pendingClaim = claim
                        pairing = .claimed(challengeId: challenge.challengeId, name: c.name, fingerprint: fp)
                        return
                    case "pending":
                        continue
                    default:
                        pairing = .idle
                        lastError = "The pairing code expired. Try again."
                        return
                    }
                }
            } catch is CancellationError {
            } catch {
                pairing = .idle
                lastError = "\(error)"
            }
        }
    }

    private var pendingClaim: PairingClaim?

    func resolvePairing(approve: Bool) {
        guard case .linked(let deviceId) = link, case .claimed(let challengeId, _, _) = pairing,
              let claim = pendingClaim, let c = claim.controller, let api = api(), let trust else { return }
        pendingClaim = nil
        pairing = .idle
        Task {
            do {
                if approve {
                    // Local trust first: the Mac's own list is what authorizes commands.
                    try trust.trust(TrustedController(controllerId: c.id, keyId: c.keyId, publicKey: c.publicKey,
                                                      name: c.name, fingerprint: c.fingerprint, pairedAt: Date()))
                    trusted = trust.all
                }
                _ = try await api.resolvePairing(deviceId: deviceId, challengeId: challengeId, approve: approve)
            } catch {
                if approve { try? trust.revoke(controllerId: c.id); trusted = trust.all }
                lastError = "\(error)"
            }
        }
    }

    func cancelPairing() {
        pairingTask?.cancel()
        pendingClaim = nil
        pairing = .idle
    }

    func revoke(_ controller: TrustedController) {
        try? trust?.revoke(controllerId: controller.controllerId)
        trusted = trust?.all ?? []
    }

    // MARK: - Misc

    var launchAtLogin: Bool { SMAppService.mainApp.status == .enabled }

    func setLaunchAtLogin(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            lastError = "Start at login needs the packaged MacPilot.app: \(error.localizedDescription)"
        }
        objectWillChange.send()
    }

    func openDashboard() {
        guard let url = URL(string: serverURL), url.host != nil else { return }
        NSWorkspace.shared.open(url)
    }
}
