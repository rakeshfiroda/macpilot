import AudioKit
import Foundation
import ProtocolKit

/// What the transport should publish after handling an input.
public struct RouterOutput: Sendable {
    public var results: [CommandResult] = []
    public var state: [StateMessage] = []

    public init(results: [CommandResult] = [], state: [StateMessage] = []) {
        self.results = results
        self.state = state
    }
}

/// Verifies and executes remote commands. Only the typed commands in CommandCatalog
/// exist; there is no generic or shell execution path.
public actor CommandRouter {
    public nonisolated let deviceId: String
    private let verifier: CommandVerifier
    private let trust: TrustedKeyProvider
    private let replay: ReplayGuard
    private let state: DeviceStateStore
    private let audio: AudioSystem
    private let info: SystemInfo
    private let clock: @Sendable () -> Int64
    public private(set) var isPaused: Bool

    public init(deviceId: String, trust: TrustedKeyProvider, replay: ReplayGuard, state: DeviceStateStore,
                audio: AudioSystem, info: SystemInfo, paused: Bool = false,
                clock: @escaping @Sendable () -> Int64 = { currentTimeMillis() }) {
        self.deviceId = deviceId
        self.verifier = CommandVerifier(deviceId: deviceId)
        self.trust = trust
        self.replay = replay
        self.state = state
        self.audio = audio
        self.info = info
        self.isPaused = paused
        self.clock = clock
    }

    /// Fills the state store from the real system and returns the first snapshot.
    public func start() async -> StateMessage {
        let now = clock()
        let status = audio.outputStatus()
        var initial = StateMapping.device(info)
        initial.merge(StateMapping.audio(status)) { a, _ in a }
        initial.merge(StateMapping.connection(paused: isPaused)) { a, _ in a }
        _ = await state.update(initial, now: now)
        _ = await state.setCapabilities(StateMapping.capabilities(audio: status, paused: isPaused), now: now)
        return await state.snapshot(now: now)
    }

    public func snapshot() async -> StateMessage {
        await state.snapshot(now: clock())
    }

    /// Re-reads audio state (called from Core Audio listeners). Returns messages to publish.
    public func refreshAudio() async -> [StateMessage] {
        let now = clock()
        let status = audio.outputStatus()
        var out: [StateMessage] = []
        if let patch = await state.update(StateMapping.audio(status), now: now) { out.append(patch) }
        if let snap = await state.setCapabilities(StateMapping.capabilities(audio: status, paused: isPaused), now: now) {
            out.append(snap)
        }
        return out
    }

    public func setPaused(_ paused: Bool) async -> [StateMessage] {
        isPaused = paused
        let now = clock()
        var out: [StateMessage] = []
        if let patch = await state.update(StateMapping.connection(paused: paused), now: now) { out.append(patch) }
        let caps = StateMapping.capabilities(audio: audio.outputStatus(), paused: paused)
        if let snap = await state.setCapabilities(caps, now: now) { out.append(snap) }
        return out
    }

    /// Handles one message from the commands channel.
    public func handle(_ raw: JSONValue) async -> RouterOutput {
        let now = clock()
        switch verifier.verify(raw, now: now, keys: trust, replay: replay) {
        case .rejected(let code, let commandId):
            // Messages we cannot attribute to a command get no reply.
            guard let commandId else { return RouterOutput() }
            return RouterOutput(results: [result(commandId, code.resultStatus, error: CommandError(
                code: code.rawValue, message: Self.message(for: code), retryable: false))])
        case .accepted(let cmd):
            if isPaused && cmd.type != .stateRequestSnapshot {
                return RouterOutput(results: [result(cmd.envelope.commandId, .rejected, error: CommandError(
                    code: "REMOTE_ACCESS_PAUSED", message: "Remote access is paused on this Mac.", retryable: false))])
            }
            return await execute(cmd)
        }
    }

    private func execute(_ cmd: VerifiedCommand) async -> RouterOutput {
        let id = cmd.envelope.commandId
        do {
            switch cmd.type {
            case .audioOutputSetVolume:
                guard let volume = cmd.envelope.payload["volume"]?.safeIntegerValue else {
                    return RouterOutput(results: [result(id, .rejected, error: CommandError(
                        code: "INVALID_PAYLOAD", message: "Missing volume.", retryable: false))])
                }
                guard audio.outputStatus().volumeSettable else { throw AudioError.volumeNotSettable }
                try audio.setVolume(Int(volume))
                return await afterAudioChange(id) { ["volume": .number(Double($0.volume ?? Int(volume)))] }

            case .audioOutputMute, .audioOutputUnmute:
                let mute = cmd.type == .audioOutputMute
                guard audio.outputStatus().muteSettable else { throw AudioError.muteNotSettable }
                try audio.setMuted(mute)
                return await afterAudioChange(id) { ["muted": .bool($0.muted ?? mute)] }

            case .systemGetInfo:
                return RouterOutput(results: [result(id, .succeeded, result: [
                    "model": .string(info.model), "osVersion": .string(info.osVersion),
                    "architecture": .string(info.architecture), "agentVersion": .string(info.agentVersion),
                ])])

            case .stateRequestSnapshot:
                let snap = await state.snapshot(now: clock())
                return RouterOutput(results: [result(id, .succeeded, result: ["revision": .number(Double(snap.revision))])],
                                    state: [snap])
            }
        } catch let error as AudioError {
            return RouterOutput(results: [result(id, Self.status(for: error), error: Self.commandError(for: error))])
        } catch {
            return RouterOutput(results: [result(id, .failed, error: CommandError(
                code: "INTERNAL_ERROR", message: "The command failed on the Mac.", retryable: true))])
        }
    }

    /// Reads back the real state after a change so the phone sees what actually happened.
    private func afterAudioChange(_ id: String, _ makeResult: (AudioOutputStatus) -> [String: JSONValue]) async -> RouterOutput {
        let status = audio.outputStatus()
        var messages: [StateMessage] = []
        if let patch = await state.update(StateMapping.audio(status), now: clock()) { messages.append(patch) }
        let revision = await state.revision
        return RouterOutput(results: [result(id, .succeeded, result: makeResult(status), stateRevision: revision)],
                            state: messages)
    }

    private func result(_ commandId: String, _ status: CommandStatus, result: [String: JSONValue]? = nil,
                        error: CommandError? = nil, stateRevision: Int? = nil) -> CommandResult {
        CommandResult(commandId: commandId, deviceId: deviceId, status: status, timestamp: clock(),
                      result: result, error: error, stateRevision: stateRevision)
    }

    static func status(for error: AudioError) -> CommandStatus {
        switch error {
        case .volumeNotSettable, .muteNotSettable: return .unsupported
        case .noOutputDevice, .coreAudio: return .failed
        }
    }

    static func commandError(for error: AudioError) -> CommandError {
        switch error {
        case .noOutputDevice:
            return CommandError(code: "NO_OUTPUT_DEVICE", message: "This Mac has no audio output device right now.", retryable: true)
        case .volumeNotSettable:
            return CommandError(code: "VOLUME_NOT_SETTABLE", message: "The current output device does not allow volume changes.", retryable: false)
        case .muteNotSettable:
            return CommandError(code: "MUTE_NOT_SETTABLE", message: "The current output device cannot be muted.", retryable: false)
        case .coreAudio(let status):
            return CommandError(code: "AUDIO_ERROR", message: "Core Audio error \(status).", retryable: true)
        }
    }

    static func message(for code: RejectionCode) -> String {
        switch code {
        case .untrustedController: return "This phone is not paired with this Mac."
        case .invalidSignature: return "The command signature is not valid."
        case .commandExpired: return "The command expired before it reached the Mac."
        case .commandNotYetValid: return "The phone's clock is ahead of the Mac's clock."
        case .replayedCommand: return "This command was already received."
        case .unknownCommand: return "This Mac does not support that command. Update the agent."
        case .protocolVersionUnsupported: return "The phone and Mac use incompatible protocol versions."
        default: return "The command was rejected by the Mac."
        }
    }
}
