import Foundation
import ProtocolKit
import SystemKit

enum ClipboardRefusal: Error, Equatable {
    case off
    case privateItem
}

extension CommandRouter {
    static let clipboardMaxCharacters = 30_000

    // MARK: - Automation commands

    func performAutomation(id: String, type: CommandType, payload p: [String: JSONValue]) async throws -> RouterOutput {
        func base() throws -> Int {
            guard let b = p["baseRevision"]?.safeIntegerValue else { throw AutomationError.invalid("Missing revision.") }
            return Int(b)
        }
        switch type {
        case .automationList:
            return RouterOutput(results: [result(id, .succeeded, result: await automation.listJSON())])

        case .automationSaveScene:
            guard let value = p["scene"], let scene = JSONBridge.decode(AutomationScene.self, from: value) else {
                return invalid(id, "The scene is not valid.")
            }
            let revision = try await automation.saveScene(scene, baseRevision: try base())
            return await succeed(id, ["revision": .number(Double(revision))], changes: await automation.stateChanges())

        case .automationDeleteScene:
            guard let sceneId = p["id"]?.stringValue else { return invalid(id, "Missing scene.") }
            let revision = try await automation.deleteScene(id: sceneId, baseRevision: try base())
            return await succeed(id, ["revision": .number(Double(revision))], changes: await automation.stateChanges())

        case .automationSaveSchedule:
            guard let value = p["schedule"], let schedule = JSONBridge.decode(Schedule.self, from: value) else {
                return invalid(id, "The schedule is not valid.")
            }
            let saved = try await automation.saveSchedule(schedule, baseRevision: try base())
            return await succeed(id, ["revision": .number(Double(saved.revision)), "needsApproval": .bool(saved.needsApproval)],
                                 changes: await automation.stateChanges())

        case .automationDeleteSchedule:
            guard let scheduleId = p["id"]?.stringValue else { return invalid(id, "Missing schedule.") }
            let revision = try await automation.deleteSchedule(id: scheduleId, baseRevision: try base())
            return await succeed(id, ["revision": .number(Double(revision))], changes: await automation.stateChanges())

        case .automationExecute:
            guard let sceneId = p["sceneId"]?.stringValue else { return invalid(id, "Missing scene.") }
            let runId = try await automation.run(sceneId: sceneId, source: .phone, confirmed: p["confirmed"]?.boolValue ?? false)
            return await succeed(id, ["runId": .string(runId)], changes: await automation.stateChanges())

        case .automationCancel:
            guard let runId = p["runId"]?.stringValue else { return invalid(id, "Missing run.") }
            let cancelled = await automation.cancel(runId: runId)
            return RouterOutput(results: [result(id, .succeeded, result: ["cancelled": .bool(cancelled)])])

        default:
            return invalid(id, "Not an automation command.")
        }
    }

    /// One scene step, through the same handler as a remote command. Only allowlisted types with
    /// a payload that passes the command's own schema are run.
    func runStep(_ type: CommandType, _ payload: [String: JSONValue]) async -> StepOutcome {
        guard AutomationRules.stepTypes.contains(type.rawValue),
              CommandCatalog.payloadSchemas[type]?.validate(.object(payload)) == true else {
            return StepOutcome(ok: false, code: "NOT_ALLOWED", message: "This step is not allowed in a scene.")
        }
        if isPaused { return StepOutcome(ok: false, code: "REMOTE_ACCESS_PAUSED", message: "Remote access is paused on this Mac.") }
        let out = await performBounded(id: UUID().uuidString.lowercased(), type: type, payload: payload, controllerId: "automation")
        if !out.state.isEmpty { await stateSink?(out.state) }
        guard let r = out.results.first else { return StepOutcome(ok: false, code: "INTERNAL_ERROR") }
        if r.status == .succeeded { return StepOutcome(ok: true, deferred: out.deferred) }
        // In a scene, quitting an app that is already closed has done its job (Game Mode quits
        // apps that may or may not be open). A direct apps.quit from the phone still reports it.
        if type == .appsQuit, r.error?.code == "APP_NOT_RUNNING" { return StepOutcome(ok: true) }
        return StepOutcome(ok: false, code: r.error?.code ?? r.status.rawValue, message: r.error?.message)
    }

    /// AutomationScene progress or definitions changed outside a command: publish the automation paths.
    func automationChanged() async {
        let messages = await publish(await automation.stateChanges(), now: clock())
        if !messages.isEmpty { await stateSink?(messages) }
    }

    func automationContext() -> AutomationContext {
        let browser = system.browser.status()
        let playing = browser.session?["status"]?.stringValue == "ready" && browser.session?["playing"]?.boolValue == true
        return AutomationContext(battery: system.power.battery(),
                                 runningApps: Set(system.apps.running().map(\.bundleId)),
                                 mediaPlaying: playing)
    }

    /// The Mac woke from sleep (NSWorkspace notification).
    public func didWake() async {
        await automation.didWake()
    }

    /// Local change from the Mac's Settings window.
    public func setClipboardPolicy(_ policy: ClipboardPolicy) async -> [StateMessage] {
        clipboardPolicy = policy
        return await publish([:], now: clock())
    }

    static func commandError(for error: AutomationError) -> CommandError {
        switch error {
        case .conflict:
            return CommandError(code: "CONFLICT", message: "Scenes changed on this Mac or another phone. Reload and try again.", retryable: false)
        case .invalid(let message):
            return CommandError(code: "INVALID_PAYLOAD", message: message, retryable: false)
        case .notFound:
            return CommandError(code: "NOT_FOUND", message: "That scene or schedule no longer exists.", retryable: false)
        case .inUse(let name):
            return CommandError(code: "IN_USE", message: "Used by \(name). Delete that schedule first.", retryable: false)
        case .limit:
            return CommandError(code: "LIMIT_REACHED", message: "This Mac keeps up to 30 scenes and 30 schedules.", retryable: false)
        case .alreadyRunning:
            return CommandError(code: "ALREADY_RUNNING", message: "This scene is already running.", retryable: false)
        case .busy:
            return CommandError(code: "BUSY", message: "Two scenes are already running. Try again when one ends.", retryable: true)
        case .confirmationRequired:
            return CommandError(code: "CONFIRMATION_REQUIRED", message: "This scene puts the Mac to sleep. Confirm it on the phone first.", retryable: false)
        case .paused:
            return CommandError(code: "REMOTE_ACCESS_PAUSED", message: "Remote access is paused on this Mac.", retryable: false)
        }
    }

    static func commandError(for error: ClipboardRefusal) -> CommandError {
        switch error {
        case .off:
            return CommandError(code: "DISABLED_ON_MAC", message: "Turn this on in MacPilot Settings on the Mac.", retryable: false)
        case .privateItem:
            return CommandError(code: "CLIPBOARD_PRIVATE", message: "The Mac's clipboard holds a password or other private item, so it was not sent.", retryable: false)
        }
    }
}
