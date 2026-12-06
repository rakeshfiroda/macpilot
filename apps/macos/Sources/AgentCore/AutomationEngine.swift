import Foundation
import ProtocolKit
import SystemKit

/// What conditions and event triggers look at.
public struct AutomationContext: Equatable, Sendable {
    public var battery: BatteryStatus?
    public var runningApps: Set<String>
    public var mediaPlaying: Bool

    public init(battery: BatteryStatus?, runningApps: Set<String>, mediaPlaying: Bool) {
        self.battery = battery
        self.runningApps = runningApps
        self.mediaPlaying = mediaPlaying
    }
}

/// How one step ended. `deferred` runs after the run is recorded (sleep acknowledges first).
public struct StepOutcome: Sendable {
    public var ok: Bool
    public var code: String?
    public var message: String?
    public var deferred: (@Sendable () async -> Void)?

    public init(ok: Bool, code: String? = nil, message: String? = nil, deferred: (@Sendable () async -> Void)? = nil) {
        self.ok = ok
        self.code = code
        self.message = message
        self.deferred = deferred
    }
}

/// Local-first automation: stores scenes and schedules (JSON in Application Support), runs scenes
/// step by step through the router's own command handlers, and fires schedules from one timer
/// (the earliest next time) and from events the router reports. Rules (spec 18.4):
/// - one run per scene at a time and at most two runs at once;
/// - cooldown per schedule; events during a run or within 5 s after one are ignored, so a scene
///   cannot trigger itself or another scene through the changes it makes (loop prevention);
/// - a missed time (Mac asleep or off) is skipped and recorded, or run once on wake if it was
///   missed by at most 6 hours and the schedule asks for that;
/// - schedules whose scene has a high-risk step run only after approval on this Mac, and any
///   change to the steps, trigger or conditions needs a new approval;
/// - pausing remote access cancels runs and stops schedules.
public actor AutomationEngine {
    struct Stored: Codable {
        var revision = 0
        var scenes: [AutomationScene] = []
        var schedules: [Schedule] = []
        var runs: [RunRecord] = []
        var approvals: [String: String] = [:]
        var lastFired: [String: Int64] = [:]
        var lastCheckedAt: Int64?
    }

    struct Progress: Sendable {
        var sceneId: String
        var sceneName: String
        var source: RunSource
        var step: Int
        var of: Int
        var startedAt: Int64
    }

    public typealias Executor = @Sendable (CommandType, [String: JSONValue]) async -> StepOutcome

    static let maxRuns = 20
    static let maxConcurrent = 2
    static let lateWindowMs: Int64 = 90_000
    static let runOnWakeWindowMs: Int64 = 6 * 3_600_000
    static let quietAfterRunMs: Int64 = 5_000

    private var data: Stored
    private let file: URL?
    private let clock: @Sendable () -> Int64
    private var executor: Executor?
    private var onChange: (@Sendable () async -> Void)?
    private var onEvent: (@Sendable (PushEvent) -> Void)?
    private var approvalReminder = ApprovalReminder()
    private var context: AutomationContext?
    private var progress: [String: Progress] = [:]
    private var tasks: [String: Task<Void, Never>] = [:]
    private var cancelled: Set<String> = []
    private var lastRunEndedAt: Int64 = 0
    private var paused = false
    private var timerTask: Task<Void, Never>?
    private var timerEnabled = false

    public init(file: URL?, clock: @escaping @Sendable () -> Int64 = { currentTimeMillis() }) {
        self.file = file
        self.clock = clock
        if let file, let bytes = try? Data(contentsOf: file), let stored = try? JSONDecoder().decode(Stored.self, from: bytes) {
            data = stored
        } else {
            data = Stored()
        }
    }

    public func configure(executor: @escaping Executor, onChange: @escaping @Sendable () async -> Void) {
        self.executor = executor
        self.onChange = onChange
    }

    /// Receives run results and approval reminders for notifications (Phase 5 part 2).
    public func setEventSink(_ sink: @escaping @Sendable (PushEvent) -> Void) {
        onEvent = sink
    }

    /// Starts the real timer (the app; tests call `tick()` themselves).
    public func startTimer() {
        timerEnabled = true
        if data.lastCheckedAt == nil { data.lastCheckedAt = clock(); save() }
        rescheduleTimer()
    }

    public func stop() {
        timerEnabled = false
        timerTask?.cancel()
        timerTask = nil
        for id in tasks.keys { cancel(runId: id) }
    }

    // MARK: - Definitions

    public var revision: Int { data.revision }
    public var scenes: [AutomationScene] { data.scenes }
    public var schedules: [Schedule] { data.schedules }
    public var runs: [RunRecord] { data.runs }

    public func needsApproval(_ schedule: Schedule) -> Bool {
        guard let scene = data.scenes.first(where: { $0.id == schedule.sceneId }), AutomationRules.isHighRisk(scene) else { return false }
        return data.approvals[schedule.id] != AutomationRules.approvalDigest(schedule, scene: scene)
    }

    public var awaitingApproval: [Schedule] { data.schedules.filter { $0.enabled && needsApproval($0) } }

    private func checkBase(_ base: Int) throws {
        if base != data.revision { throw AutomationError.conflict }
    }

    private func bump() {
        data.revision += 1
        save()
        rescheduleTimer()
    }

    @discardableResult
    public func saveScene(_ scene: AutomationScene, baseRevision: Int) async throws -> Int {
        try checkBase(baseRevision)
        if let problem = AutomationRules.problems(scene).first { throw AutomationError.invalid(problem) }
        var s = scene
        s.updatedAt = clock()
        if let i = data.scenes.firstIndex(where: { $0.id == s.id }) {
            data.scenes[i] = s
        } else {
            guard data.scenes.count < AutomationRules.maxScenes else { throw AutomationError.limit }
            data.scenes.append(s)
        }
        bump()
        await notify()
        return data.revision
    }

    @discardableResult
    public func deleteScene(id: String, baseRevision: Int) async throws -> Int {
        try checkBase(baseRevision)
        guard data.scenes.contains(where: { $0.id == id }) else { throw AutomationError.notFound }
        if let user = data.schedules.first(where: { $0.sceneId == id }) {
            throw AutomationError.inUse(user.name?.isEmpty == false ? user.name! : "a schedule")
        }
        data.scenes.removeAll { $0.id == id }
        bump()
        await notify()
        return data.revision
    }

    public func saveSchedule(_ schedule: Schedule, baseRevision: Int) async throws -> (revision: Int, needsApproval: Bool) {
        try checkBase(baseRevision)
        if let problem = AutomationRules.problems(schedule, scenes: data.scenes).first { throw AutomationError.invalid(problem) }
        var s = schedule
        s.updatedAt = clock()
        if let i = data.schedules.firstIndex(where: { $0.id == s.id }) {
            data.schedules[i] = s
        } else {
            guard data.schedules.count < AutomationRules.maxSchedules else { throw AutomationError.limit }
            data.schedules.append(s)
        }
        bump()
        await notify()
        return (data.revision, needsApproval(s))
    }

    @discardableResult
    public func deleteSchedule(id: String, baseRevision: Int) async throws -> Int {
        try checkBase(baseRevision)
        guard data.schedules.contains(where: { $0.id == id }) else { throw AutomationError.notFound }
        data.schedules.removeAll { $0.id == id }
        data.approvals[id] = nil
        data.lastFired[id] = nil
        bump()
        await notify()
        return data.revision
    }

    /// Local approval from the Mac's own Settings window (never from a phone).
    public func approve(scheduleId: String) async {
        guard let s = data.schedules.first(where: { $0.id == scheduleId }),
              let scene = data.scenes.first(where: { $0.id == s.sceneId }) else { return }
        data.approvals[scheduleId] = AutomationRules.approvalDigest(s, scene: scene)
        bump()
        await notify()
    }

    /// Local switch from the Mac's Settings window.
    public func setEnabled(scheduleId: String, _ enabled: Bool) async {
        guard let i = data.schedules.firstIndex(where: { $0.id == scheduleId }) else { return }
        data.schedules[i].enabled = enabled
        data.schedules[i].updatedAt = clock()
        bump()
        await notify()
    }

    public func nextRun(_ schedule: Schedule) -> Int64? {
        guard schedule.enabled, !needsApproval(schedule), schedule.trigger.kind == .time else { return nil }
        let after = max(clock(), schedule.updatedAt ?? 0)
        return ScheduleMath.nextFire(schedule.trigger, after: Date(ms: after)).map(\.ms)
    }

    private func dueTime(_ schedule: Schedule) -> Int64? {
        guard schedule.enabled, schedule.trigger.kind == .time else { return nil }
        let after = max(clock(), schedule.updatedAt ?? 0)
        return ScheduleMath.nextFire(schedule.trigger, after: Date(ms: after)).map(\.ms)
    }

    /// automation.list result.
    public func listJSON() -> [String: JSONValue] {
        let schedules: [JSONValue] = data.schedules.map { s in
            guard case .object(var o) = JSONBridge.encode(s) else { return .null }
            o["nextRunAt"] = nextRun(s).map { .number(Double($0)) } ?? .null
            o["needsApproval"] = .bool(needsApproval(s))
            if let last = data.runs.first(where: { $0.scheduleId == s.id }) {
                o["lastRun"] = ["status": .string(last.status.rawValue), "at": .number(Double(last.finishedAt ?? last.startedAt))]
            } else {
                o["lastRun"] = .null
            }
            return .object(o)
        }
        return [
            "revision": .number(Double(data.revision)),
            "scenes": JSONBridge.encode(data.scenes),
            "schedules": .array(schedules),
            "runs": JSONBridge.encode(data.runs),
        ]
    }

    /// State paths published to phones.
    public func stateChanges() -> [String: JSONValue] {
        var running: JSONValue = .null
        if let entry = progress.max(by: { $0.value.startedAt < $1.value.startedAt }) {
            let id = entry.key, p = entry.value
            running = [
                "runId": .string(id), "sceneId": .string(p.sceneId), "sceneName": .string(p.sceneName),
                "step": .number(Double(p.step)), "of": .number(Double(p.of)),
                "startedAt": .number(Double(p.startedAt)), "source": .string(p.source.rawValue),
            ]
        }
        var last: JSONValue = .null
        if let r = data.runs.first(where: { $0.status != .running }) {
            var o: [String: JSONValue] = [
                "runId": .string(r.runId), "sceneId": .string(r.sceneId), "sceneName": .string(r.sceneName),
                "status": .string(r.status.rawValue), "finishedAt": .number(Double(r.finishedAt ?? r.startedAt)),
                "source": .string(r.source.rawValue),
            ]
            if let m = r.message { o["message"] = .string(m) }
            last = .object(o)
        }
        return [
            "automation.revision": .number(Double(data.revision)),
            "automation.awaitingApproval": .number(Double(awaitingApproval.count)),
            "automation.running": running,
            "automation.lastRun": last,
        ]
    }

    // MARK: - Runs

    public var isRunning: Bool { !tasks.isEmpty }

    /// Starts a scene in the background and returns its run id.
    public func run(sceneId: String, source: RunSource, scheduleId: String? = nil, confirmed: Bool = false,
                    message: String? = nil) async throws -> String {
        if paused { throw AutomationError.paused }
        guard let scene = data.scenes.first(where: { $0.id == sceneId }) else { throw AutomationError.notFound }
        if source == .phone && AutomationRules.isHighRisk(scene) && !confirmed { throw AutomationError.confirmationRequired }
        if progress.values.contains(where: { $0.sceneId == sceneId }) { throw AutomationError.alreadyRunning }
        if tasks.count >= Self.maxConcurrent { throw AutomationError.busy }
        if let problem = AutomationRules.problems(scene).first { throw AutomationError.invalid(problem) }

        let runId = UUID().uuidString.lowercased()
        let now = clock()
        record(RunRecord(runId: runId, sceneId: scene.id, sceneName: scene.name, source: source, scheduleId: scheduleId,
                         startedAt: now, finishedAt: nil, status: .running, message: message,
                         steps: scene.steps.map { StepRecord(type: $0.type, status: "pending") }))
        progress[runId] = Progress(sceneId: scene.id, sceneName: scene.name, source: source, step: 0, of: scene.steps.count, startedAt: now)
        tasks[runId] = Task { await self.perform(runId: runId, scene: scene) }
        await notify()
        return runId
    }

    @discardableResult
    public func cancel(runId: String) -> Bool {
        guard let task = tasks[runId] else { return false }
        cancelled.insert(runId)
        task.cancel()
        return true
    }

    /// Waits until no scene is running (tests).
    public func waitForRuns() async {
        while let task = tasks.values.first { await task.value }
    }

    private func perform(runId: String, scene: AutomationScene) async {
        var failures = 0
        var stopped = false
        var deferred: [@Sendable () async -> Void] = []
        for (i, step) in scene.steps.enumerated() {
            if stopped || cancelled.contains(runId) {
                updateStep(runId, i, status: cancelled.contains(runId) ? "cancelled" : "skipped")
                continue
            }
            progress[runId]?.step = i + 1
            updateStep(runId, i, status: "running")
            await notify()
            if let seconds = AutomationRules.waitSeconds(step) {
                do {
                    try await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000)
                    updateStep(runId, i, status: "succeeded")
                } catch {
                    updateStep(runId, i, status: "cancelled")
                }
                continue
            }
            guard let type = CommandType(rawValue: step.type), let executor else {
                updateStep(runId, i, status: "failed", code: "NOT_ALLOWED")
                failures += 1
                if step.continueOnError != true { stopped = true }
                continue
            }
            let outcome = await executor(type, step.payload)
            if outcome.ok {
                updateStep(runId, i, status: "succeeded")
                if let d = outcome.deferred { deferred.append(d) }
            } else {
                updateStep(runId, i, status: "failed", code: outcome.code, message: outcome.message)
                failures += 1
                if step.continueOnError != true { stopped = true }
            }
        }
        let done = data.runs.first { $0.runId == runId }?.steps.filter { $0.status == "succeeded" }.count ?? 0
        let status: RunStatus
        if cancelled.contains(runId) { status = .cancelled }
        else if failures == 0 { status = .succeeded }
        else if done > 0 { status = .partial }
        else { status = .failed }
        finish(runId, status: status)
        if let run = data.runs.first(where: { $0.runId == runId }),
           let event = PushEvent.run(scene: run.sceneName, source: run.source, status: status) {
            onEvent?(event)
        }
        await notify()
        // Sleep and display-off happen only after the run is recorded and published.
        if !cancelled.contains(runId) { for d in deferred { await d() } }
        cancelled.remove(runId)
    }

    private func record(_ run: RunRecord) {
        data.runs.insert(run, at: 0)
        if data.runs.count > Self.maxRuns { data.runs.removeLast(data.runs.count - Self.maxRuns) }
        save()
    }

    private func updateStep(_ runId: String, _ index: Int, status: String, code: String? = nil, message: String? = nil) {
        guard let r = data.runs.firstIndex(where: { $0.runId == runId }), data.runs[r].steps.indices.contains(index) else { return }
        data.runs[r].steps[index].status = status
        data.runs[r].steps[index].code = code
        data.runs[r].steps[index].message = message.map { String($0.prefix(200)) }
    }

    private func finish(_ runId: String, status: RunStatus) {
        if let r = data.runs.firstIndex(where: { $0.runId == runId }) {
            data.runs[r].status = status
            data.runs[r].finishedAt = clock()
            if data.runs[r].message == nil, let failed = data.runs[r].steps.first(where: { $0.status == "failed" }) {
                data.runs[r].message = failed.message ?? failed.code
            }
        }
        progress[runId] = nil
        tasks[runId] = nil
        lastRunEndedAt = clock()
        save()
    }

    // MARK: - Triggers

    public func setPaused(_ value: Bool) async {
        paused = value
        if value { for id in tasks.keys { cancel(runId: id) } }
        rescheduleTimer()
    }

    /// Checks time schedules that came due since the last check.
    public func tick() async {
        let now = clock()
        let last = data.lastCheckedAt ?? now
        var changed = false
        for schedule in data.schedules where schedule.enabled && schedule.trigger.kind == .time {
            let armed = max(last, schedule.updatedAt ?? 0)
            guard let fire = ScheduleMath.nextFire(schedule.trigger, after: Date(ms: armed))?.ms, fire <= now else { continue }
            let late = now - fire
            if late <= Self.lateWindowMs {
                await fireSchedule(schedule, recordSkips: true)
            } else if schedule.missed == .runOnWake && late <= Self.runOnWakeWindowMs {
                await fireSchedule(schedule, recordSkips: true, message: "Ran late: the Mac was asleep or off at the scheduled time.")
            } else if !paused && !needsApproval(schedule) {
                recordSkipped(schedule, "Missed: the Mac was asleep or off at the scheduled time.")
            }
            if schedule.trigger.date != nil, let i = data.schedules.firstIndex(where: { $0.id == schedule.id }) {
                data.schedules[i].enabled = false // one-off: done
                data.revision += 1
            }
            changed = true
        }
        data.lastCheckedAt = now
        save()
        rescheduleTimer()
        if changed { await notify() }
    }

    /// The Mac woke from sleep: catch up on time schedules, then fire wake schedules.
    public func didWake() async {
        await tick()
        guard !quiet() else { return }
        for s in data.schedules where s.enabled && s.trigger.kind == .wake { await fireSchedule(s, recordSkips: false) }
    }

    /// Reports battery, running apps and media; edges fire event schedules.
    public func observe(_ next: AutomationContext) async {
        guard let prev = context else { context = next; return }
        context = next
        guard !quiet() else { return }
        for s in data.schedules where s.enabled {
            let t = s.trigger
            var hit = false
            switch t.kind {
            case .battery:
                if let th = t.batteryBelow, let a = prev.battery, let b = next.battery, !b.pluggedIn {
                    hit = a.percent >= th && b.percent < th
                }
            case .charging:
                if let want = t.charging, let a = prev.battery, let b = next.battery, a.pluggedIn != b.pluggedIn {
                    hit = b.pluggedIn == want
                }
            case .appLaunched:
                if let id = t.bundleId { hit = !prev.runningApps.contains(id) && next.runningApps.contains(id) }
            case .appQuit:
                if let id = t.bundleId { hit = prev.runningApps.contains(id) && !next.runningApps.contains(id) }
            case .time, .wake:
                break
            }
            if hit { await fireSchedule(s, recordSkips: false) }
        }
    }

    /// Events caused by a run (it launched an app, changed power) must not trigger runs.
    private func quiet() -> Bool {
        !tasks.isEmpty || clock() - lastRunEndedAt < Self.quietAfterRunMs
    }

    private func conditionProblem(_ s: Schedule) -> String? {
        guard let c = s.conditions else { return nil }
        let ctx = context
        if c.onlyWhileCharging == true && ctx?.battery?.pluggedIn != true { return "the Mac was not charging" }
        if let min = c.minBattery, let b = ctx?.battery, b.percent < min { return "the battery was below \(min)%" }
        if let start = c.betweenStart, let end = c.betweenEnd {
            let tz = s.trigger.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
            if !ScheduleMath.inWindow(start: start, end: end, now: Date(ms: clock()), timeZone: tz) { return "it was outside \(start)–\(end)" }
        }
        if let app = c.appRunning, ctx?.runningApps.contains(app) != true { return "the app was not open" }
        if let playing = c.mediaPlaying, (ctx?.mediaPlaying ?? false) != playing { return playing ? "nothing was playing" : "music was playing" }
        return nil
    }

    private func fireSchedule(_ s: Schedule, recordSkips: Bool, message: String? = nil) async {
        guard !paused else { return }
        if needsApproval(s) {
            // It would have run now: remind the owner to approve it on this Mac.
            if approvalReminder.shouldSend(scheduleId: s.id, now: clock()) {
                let name = s.name ?? data.scenes.first { $0.id == s.sceneId }?.name ?? "Schedule"
                onEvent?(.approvalNeeded(schedule: name))
            }
            return
        }
        let now = clock()
        if let last = data.lastFired[s.id], now - last < Int64(s.cooldownMinutes) * 60_000 { return }
        if let why = conditionProblem(s) {
            if recordSkips { recordSkipped(s, "Skipped: \(why).") }
            return
        }
        data.lastFired[s.id] = now
        do {
            _ = try await run(sceneId: s.sceneId, source: .schedule, scheduleId: s.id, message: message)
        } catch {
            recordSkipped(s, "Skipped: \(Self.describe(error)).")
        }
    }

    private func recordSkipped(_ s: Schedule, _ message: String) {
        let name = data.scenes.first { $0.id == s.sceneId }?.name ?? "Scene"
        let now = clock()
        record(RunRecord(runId: UUID().uuidString.lowercased(), sceneId: s.sceneId, sceneName: name, source: .schedule,
                         scheduleId: s.id, startedAt: now, finishedAt: now, status: .skipped, message: message, steps: []))
    }

    static func describe(_ error: Error) -> String {
        switch error as? AutomationError {
        case .alreadyRunning: return "the scene was already running"
        case .busy: return "two scenes were already running"
        case .paused: return "remote access is paused"
        case .notFound: return "the scene no longer exists"
        case .invalid(let m): return m
        default: return "it could not start"
        }
    }

    // MARK: - Timer and storage

    private func rescheduleTimer() {
        timerTask?.cancel()
        timerTask = nil
        guard timerEnabled, !paused else { return }
        let now = clock()
        // Schedules still waiting for approval wake the timer too, so their reminder goes out on time.
        let next = data.schedules.compactMap { dueTime($0) }.min()
        guard let next else { return }
        let delay = UInt64(max(0, next - now) + 250) * 1_000_000
        timerTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: delay)
            guard !Task.isCancelled else { return }
            await self?.tick()
        }
    }

    private func notify() async {
        await onChange?()
    }

    private func save() {
        guard let file else { return }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let bytes = try? encoder.encode(data) else { return }
        try? bytes.write(to: file, options: [.atomic])
    }
}

extension Date {
    init(ms: Int64) { self.init(timeIntervalSince1970: Double(ms) / 1000) }
    var ms: Int64 { Int64((timeIntervalSince1970 * 1000).rounded()) }
}
