import AudioKit
import BrowserKit
import Foundation
import ProtocolKit
import SystemKit

/// What the transport should publish after handling an input.
public struct RouterOutput: Sendable {
    public var results: [CommandResult] = []
    public var state: [StateMessage] = []
    /// Runs after `results` and `state` are published (e.g. sleep: acknowledge first, then act).
    public var deferred: (@Sendable () async -> Void)?

    public init(results: [CommandResult] = [], state: [StateMessage] = [], deferred: (@Sendable () async -> Void)? = nil) {
        self.results = results
        self.state = state
        self.deferred = deferred
    }
}

/// The parts of the Mac the router controls besides audio.
public struct SystemServices: Sendable {
    public let power: PowerSystem
    public let keys: KeyEventSystem
    public let monitor: MonitorSystem
    public let apps: AppsSystem
    public let browser: BrowserSystem
    public let clipboard: ClipboardSystem
    public let clipboardHistory: ClipboardHistorySource
    public let urls: URLOpener
    public let appearance: AppearanceSystem
    public let savedVolume: SavedVolumeStore

    public init(power: PowerSystem, keys: KeyEventSystem, monitor: MonitorSystem, apps: AppsSystem, browser: BrowserSystem,
                clipboard: ClipboardSystem = NoClipboard(), urls: URLOpener = NoURLOpener(),
                clipboardHistory: ClipboardHistorySource = NoClipboardHistory(),
                appearance: AppearanceSystem = NoAppearance(),
                savedVolume: SavedVolumeStore = MemorySavedVolumeStore()) {
        self.appearance = appearance
        self.savedVolume = savedVolume
        self.power = power
        self.keys = keys
        self.monitor = monitor
        self.apps = apps
        self.browser = browser
        self.clipboard = clipboard
        self.clipboardHistory = clipboardHistory
        self.urls = urls
    }
}

/// Clipboard switches set on the Mac (Settings). Reading is off until the person turns it on.
public struct ClipboardPolicy: Equatable, Sendable {
    public var phonesCanSend: Bool
    public var phonesCanRead: Bool
    /// Remember recent clipboard text in memory for phones (needs `phonesCanRead`). Off by default.
    public var keepsHistory: Bool

    public init(phonesCanSend: Bool = true, phonesCanRead: Bool = false, keepsHistory: Bool = false) {
        self.phonesCanSend = phonesCanSend
        self.phonesCanRead = phonesCanRead
        self.keepsHistory = keepsHistory
    }

    /// Whether the history is recorded and can be sent.
    public var historyOn: Bool { phonesCanRead && keepsHistory }
}

/// The most recent remote action, for the menu bar ("Recent remote action").
public struct LastAction: Equatable, Sendable {
    public let type: String
    public let at: Int64
    public let ok: Bool
}

/// Verifies and executes remote commands. Only the typed commands in CommandCatalog
/// exist; there is no generic or shell execution path.
public actor CommandRouter {
    public nonisolated let deviceId: String
    let verifier: CommandVerifier
    let trust: TrustedKeyProvider
    let replay: ReplayGuard
    let state: DeviceStateStore
    let audio: AudioSystem
    let system: SystemServices
    let info: SystemInfo
    let clock: @Sendable () -> Int64
    public private(set) var isPaused: Bool
    public internal(set) var keepAwake: KeepAwakeSettings
    public private(set) var lastAction: LastAction?
    /// Called when Remote Access Mode settings change, so the app can persist them.
    var onKeepAwakeChange: (@Sendable (KeepAwakeSettings) -> Void)?
    /// Security-relevant refusals (bad signature, replay, untrusted phone), for notifications.
    var onRefused: (@Sendable (PushEvent.RefusedReason) -> Void)?
    /// Monitoring leases by controller id (expiry, epoch ms).
    var monitorLeases: [String: Int64] = [:]
    var monitorWasLive = false
    /// Scenes and schedules (local-first).
    public nonisolated let automation: AutomationEngine
    public internal(set) var clipboardPolicy: ClipboardPolicy
    /// Publishes state that changes outside a command (scene progress, schedules).
    var stateSink: (@Sendable ([StateMessage]) async -> Void)?
    /// Music sleep timer (memory only) and the task that checks it.
    var sleepTimer = SleepTimer()
    var sleepTask: Task<Void, Never>?
    /// Screens off (display sleep), from the Mac's screensDidSleep / screensDidWake notifications.
    var displayAsleep = false

    public static let monitorLeaseSeconds = 30

    public init(deviceId: String, trust: TrustedKeyProvider, replay: ReplayGuard, state: DeviceStateStore,
                audio: AudioSystem, system: SystemServices, info: SystemInfo, paused: Bool = false,
                keepAwake: KeepAwakeSettings = .off, automation: AutomationEngine? = nil,
                clipboardPolicy: ClipboardPolicy = ClipboardPolicy(),
                clock: @escaping @Sendable () -> Int64 = { currentTimeMillis() }) {
        self.deviceId = deviceId
        self.verifier = CommandVerifier(deviceId: deviceId)
        self.trust = trust
        self.replay = replay
        self.state = state
        self.audio = audio
        self.system = system
        self.info = info
        self.isPaused = paused
        self.keepAwake = keepAwake
        self.clock = clock
        self.automation = automation ?? AutomationEngine(file: nil, clock: clock)
        self.clipboardPolicy = clipboardPolicy
    }

    public func setStateSink(_ sink: @escaping @Sendable ([StateMessage]) async -> Void) {
        stateSink = sink
    }

    public func setRefusalObserver(_ observer: @escaping @Sendable (PushEvent.RefusedReason) -> Void) {
        onRefused = observer
    }

    public func setKeepAwakeObserver(_ observer: @escaping @Sendable (KeepAwakeSettings) -> Void) {
        onKeepAwakeChange = observer
    }

    // MARK: - State refresh

    func capabilityInputs() -> CapabilityInputs {
        CapabilityInputs(output: audio.status(.output), input: audio.status(.input),
                         accessibility: system.keys.accessibilityTrusted(),
                         hasBuiltInDisplay: system.keys.hasBuiltInDisplay(), paused: isPaused,
                         browser: system.browser.status(), clipboard: clipboardPolicy,
                         appearance: system.appearance.availability())
    }

    /// `expected` covers the moment right after a change, before macOS has written the new value.
    func appearanceChanges(expected: Appearance? = nil) -> [String: JSONValue] {
        guard let mode = expected ?? system.appearance.current() else { return [:] }
        return ["display.appearance": .string(mode.rawValue)]
    }

    /// Called when the Mac's appearance changes (from the Mac itself or a command).
    public func refreshAppearance() async -> [StateMessage] {
        await publish(appearanceChanges(), now: clock())
    }

    func audioChanges() -> [String: JSONValue] {
        var changes = StateMapping.audio(audio.status(.output), scope: .output, devices: audio.devices(.output))
        changes.merge(StateMapping.audio(audio.status(.input), scope: .input, devices: audio.devices(.input))) { a, _ in a }
        return changes
    }

    /// Applies Remote Access Mode policy (assertion on/off) and returns the power state paths.
    func powerChanges(now: Int64) -> [String: JSONValue] {
        let battery = system.power.battery()
        let decision = KeepAwakePolicy.evaluate(keepAwake, battery: battery, now: now)
        if decision.settings != keepAwake {
            keepAwake = decision.settings
            onKeepAwakeChange?(keepAwake)
        }
        let held = system.power.setPreventIdleSleep(decision.active && !isPaused)
        var shown = decision
        shown.active = held
        return StateMapping.power(battery: battery, thermal: system.power.thermalState(), keepAwake: shown)
    }

    func environmentChanges() -> [String: JSONValue] {
        var out = StateMapping.environment(accessibility: system.keys.accessibilityTrusted(),
                                           hasBuiltInDisplay: system.keys.hasBuiltInDisplay())
        out.merge(appearanceChanges()) { a, _ in a }
        return out
    }

    /// Publishes `changes` and, if the capability map changed, a new snapshot.
    func publish(_ changes: [String: JSONValue], now: Int64) async -> [StateMessage] {
        var out: [StateMessage] = []
        if !changes.isEmpty, let patch = await state.update(changes, now: now) { out.append(patch) }
        if let snap = await state.setCapabilities(StateMapping.capabilities(capabilityInputs()), now: now) {
            out.append(snap)
        }
        return out
    }

    /// Fills the state store from the real system and returns the first snapshot.
    public func start() async -> StateMessage {
        let now = clock()
        var initial = StateMapping.device(info)
        initial.merge(audioChanges()) { a, _ in a }
        initial.merge(StateMapping.connection(paused: isPaused)) { a, _ in a }
        initial.merge(powerChanges(now: now)) { a, _ in a }
        initial.merge(environmentChanges()) { a, _ in a }
        initial.merge(StateMapping.apps(system.apps.running())) { a, _ in a }
        initial.merge(StateMapping.browser(system.browser.status())) { a, _ in a }
        initial["media.sleepTimer"] = sleepTimer.state
        initial["display.asleep"] = .bool(displayAsleep)
        initial.merge(StateMapping.monitor(nil, live: false, at: now)) { a, _ in a }
        await automation.configure(executor: { [weak self] type, payload in
            guard let self else { return StepOutcome(ok: false, code: "STOPPED") }
            return await self.runStep(type, payload)
        }, onChange: { [weak self] in await self?.automationChanged() })
        await automation.observe(automationContext())
        initial.merge(await automation.stateChanges()) { a, _ in a }
        _ = await state.update(initial, now: now)
        _ = await state.setCapabilities(StateMapping.capabilities(capabilityInputs()), now: now)
        return await state.snapshot(now: now)
    }

    public func snapshot() async -> StateMessage {
        await state.snapshot(now: clock())
    }

    /// Re-reads audio state (called from Core Audio listeners).
    public func refreshAudio() async -> [StateMessage] {
        await publish(audioChanges(), now: clock())
    }

    /// Re-reads battery/thermal and re-applies Remote Access Mode (power listener and a slow timer).
    public func refreshPower() async -> [StateMessage] {
        let now = clock()
        let out = await publish(powerChanges(now: now), now: now)
        await automation.observe(automationContext())
        return out
    }

    /// Re-reads running apps (NSWorkspace notifications).
    public func refreshApps() async -> [StateMessage] {
        let out = await publish(StateMapping.apps(system.apps.running()), now: clock())
        await automation.observe(automationContext())
        return out
    }

    /// Re-reads Chrome and extension status and the now-playing session (extension events,
    /// Chrome launch or quit).
    public func refreshBrowser() async -> [StateMessage] {
        var out = await publish(StateMapping.browser(system.browser.status()), now: clock())
        await automation.observe(automationContext())
        out += await checkSleepTimer()
        return out
    }

    // MARK: - Music sleep timer

    /// Pauses the music if the sleep timer is due, then clears it. Returns the state change.
    func checkSleepTimer() async -> [StateMessage] {
        guard sleepTimer.isSet else { return [] }
        let now = clock()
        guard sleepTimer.due(now: now, session: system.browser.status().session) else { return [] }
        sleepTimer.cancel()
        sleepTask?.cancel()
        sleepTask = nil
        // Best effort: if Chrome or the page is gone there is nothing playing to pause.
        _ = try? await system.browser.request(op: CommandType.mediaPause.rawValue, params: [:],
                                              timeoutMs: Self.browserTimeout(.mediaPause))
        return await publish(["media.sleepTimer": .null], now: clock())
    }

    func sleepCheckDelay() -> Int64? { sleepTimer.nextCheckMs(now: clock()) }

    func sleepTimerTick() async {
        let messages = await checkSleepTimer()
        if !messages.isEmpty, let sink = stateSink { await sink(messages) }
    }

    /// One task per timer: sleeps until the next check, then checks. Replaced on every change.
    func scheduleSleepTimer() {
        sleepTask?.cancel()
        sleepTask = nil
        guard sleepTimer.isSet else { return }
        sleepTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, let wait = await self.sleepCheckDelay() else { return }
                try? await Task.sleep(nanoseconds: UInt64(max(50, wait)) * 1_000_000)
                if Task.isCancelled { return }
                await self.sleepTimerTick()
            }
        }
    }

    /// The Mac's screens went off or came back on.
    public func setDisplayAsleep(_ asleep: Bool) async -> [StateMessage] {
        displayAsleep = asleep
        return await publish(["display.asleep": .bool(asleep)], now: clock())
    }

    /// Re-reads permissions and displays (slow timer; there is no Accessibility change notification).
    public func refreshEnvironment() async -> [StateMessage] {
        await publish(environmentChanges(), now: clock())
    }

    public func setPaused(_ paused: Bool) async -> [StateMessage] {
        isPaused = paused
        let now = clock()
        if paused { monitorLeases.removeAll() }
        await automation.setPaused(paused)
        var changes = StateMapping.connection(paused: paused)
        changes.merge(powerChanges(now: now)) { a, _ in a }
        return await publish(changes, now: now)
    }

    /// Local change from the Mac's own UI.
    public func setKeepAwake(_ settings: KeepAwakeSettings) async -> [StateMessage] {
        keepAwake = settings
        onKeepAwakeChange?(settings)
        return await refreshPower()
    }

    // MARK: - Monitoring leases

    public var monitorLive: Bool { !monitorLeases.isEmpty }

    /// Called by the app's timer while live. Drops expired leases, samples when any lease is
    /// active, and publishes `monitor.live = false` once when the last lease ends.
    public func monitorTick() async -> [StateMessage] {
        let now = clock()
        monitorLeases = monitorLeases.filter { $0.value > now }
        let live = !monitorLeases.isEmpty
        defer { monitorWasLive = live }
        if live {
            return await publish(StateMapping.monitor(system.monitor.sample(), live: true, at: now), now: now)
        }
        if monitorWasLive { return await publish(StateMapping.monitor(nil, live: false, at: now), now: now) }
        return []
    }

    // MARK: - Commands

    /// Handles one message from the commands channel.
    public func handle(_ raw: JSONValue) async -> RouterOutput {
        let now = clock()
        switch verifier.verify(raw, now: now, keys: trust, replay: replay) {
        case .rejected(let code, let commandId):
            if let reason = PushEvent.refusedReason(code) { onRefused?(reason) }
            // Messages we cannot attribute to a command get no reply.
            guard let commandId else { return RouterOutput() }
            return RouterOutput(results: [result(commandId, code.resultStatus, error: CommandError(
                code: code.rawValue, message: Self.message(for: code), retryable: false))])
        case .accepted(let cmd):
            if isPaused && cmd.type != .stateRequestSnapshot {
                return RouterOutput(results: [result(cmd.envelope.commandId, .rejected, error: CommandError(
                    code: "REMOTE_ACCESS_PAUSED", message: "Remote access is paused on this Mac.", retryable: false))])
            }
            let output = await execute(cmd)
            if Self.recordsLastAction(cmd.type), let status = output.results.first?.status {
                lastAction = LastAction(type: cmd.type.rawValue, at: now, ok: status == .succeeded)
            }
            return output
        }
    }

    static func recordsLastAction(_ type: CommandType) -> Bool {
        switch type {
        case .stateRequestSnapshot, .monitorSubscribe, .monitorUnsubscribe, .appsList, .appsIcon, .systemGetInfo,
             .mediaSearch, .mediaGetQueue, .browserListTabs, .automationList: return false
        default: return true
        }
    }

    func result(_ commandId: String, _ status: CommandStatus, result: [String: JSONValue]? = nil,
                error: CommandError? = nil, stateRevision: Int? = nil) -> CommandResult {
        CommandResult(commandId: commandId, deviceId: deviceId, status: status, timestamp: clock(),
                      result: result, error: error, stateRevision: stateRevision)
    }

    func invalid(_ id: String, _ message: String) -> RouterOutput {
        RouterOutput(results: [result(id, .rejected, error: CommandError(code: "INVALID_PAYLOAD", message: message, retryable: false))])
    }

    /// Succeeds with `payload` after publishing `changes` (re-read from the system, never assumed).
    func succeed(_ id: String, _ payload: [String: JSONValue], changes: [String: JSONValue] = [:]) async -> RouterOutput {
        let messages = await publish(changes, now: clock())
        let revision = await state.revision
        return RouterOutput(results: [result(id, .succeeded, result: payload, stateRevision: revision)], state: messages)
    }

    static func message(for code: RejectionCode) -> String {
        switch code {
        case .untrustedController: return "This phone is not paired with this Mac."
        case .invalidSignature: return "The command signature is not valid."
        case .commandExpired: return "The command expired before it reached the Mac."
        case .commandNotYetValid: return "The phone's clock is ahead of the Mac's clock."
        case .replayedCommand: return "This command was already received."
        case .unknownCommand: return "This Mac does not support that command. Update the agent."
        case .invalidPayload: return "The Mac refused the request because some of its details were not in the expected form."
        case .payloadTooLarge: return "The request was too large for the Mac to accept."
        case .protocolVersionUnsupported: return "The phone and Mac use incompatible protocol versions."
        default: return "The command was rejected by the Mac."
        }
    }
}
