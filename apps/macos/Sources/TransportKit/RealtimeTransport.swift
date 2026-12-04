import AblyPubSubDevice
import CloudAPI
import Foundation
import ProtocolKit

public enum TransportStatus: Equatable, Sendable {
    case offline
    case connecting
    case connected
    case disconnected(reason: String?)
    case failed(reason: String?)

    public var label: String {
        switch self {
        case .offline: return "Offline"
        case .connecting: return "Connecting…"
        case .connected: return "Connected"
        case .disconnected(let reason): return "Reconnecting…" + (reason.map { ": \($0)" } ?? "")
        case .failed(let reason): return "Connection failed" + (reason.map { ": \($0)" } ?? "")
        }
    }
}

/// Device side of the realtime channels: receives commands, publishes results and state,
/// and announces presence. Abstracted so the agent logic can be tested without Ably.
public protocol RealtimeTransport: AnyObject {
    func connect(onCommand: @escaping (JSONValue) -> Void, onStatus: @escaping (TransportStatus) -> Void)
    func publish(result: CommandResult)
    func publish(state: StateMessage)
    /// Emergency disconnect: leaves presence and closes the socket. No reconnection until
    /// `connect` is called again.
    func disconnect()
}

/// Ably implementation. Authenticates with short-lived TokenRequests from
/// /api/v1/realtime/token (signed with the device key); the Ably API key never reaches the Mac.
/// Ably handles reconnection with backoff; `reconnectNow` is used after sleep/wake.
public final class AblyRealtimeTransport: RealtimeTransport {
    private let deviceId: String
    private let api: CloudAPI
    private var client: PubSubClient?

    public init(deviceId: String, api: CloudAPI) {
        self.deviceId = deviceId
        self.api = api
    }

    public func connect(onCommand: @escaping (JSONValue) -> Void, onStatus: @escaping (TransportStatus) -> Void) {
        disconnect()
        let options = ClientOptions()
        let api = self.api
        let deviceId = self.deviceId
        options.authCallback = { _, callback in
            Task {
                do {
                    let tokenRequest = try await api.realtimeTokenRequest(deviceId: deviceId)
                    guard let dict = tokenRequest.foundationObject as? NSDictionary else {
                        callback(nil, NSError(domain: "MacPilot", code: 1, userInfo: [NSLocalizedDescriptionKey: "Bad token request"]))
                        return
                    }
                    callback(try TokenRequest.fromJson(dict), nil)
                } catch {
                    callback(nil, error as NSError)
                }
            }
        }
        options.autoConnect = false
        options.echoMessages = false
        options.clientId = "device:\(deviceId)"
        // The device factory declares this client as running on an end-user device, which
        // Ably requires on accounts billed by monthly active users (error 40168 otherwise).
        let client = PubSubDevice.createClient(options: options)
        self.client = client

        client.connection.on { change in
            let reason = change.reason?.message
            switch change.current {
            case .initialized, .closed: onStatus(.offline)
            case .connecting: onStatus(.connecting)
            case .connected: onStatus(.connected)
            case .disconnected, .suspended, .closing: onStatus(.disconnected(reason: reason))
            case .failed: onStatus(.failed(reason: reason))
            @unknown default: onStatus(.disconnected(reason: reason))
            }
        }

        client.channels.get(Channels.commands(deviceId)).subscribe("command") { message in
            guard let data = message.data, let json = JSONValue.from(foundation: data) else { return }
            onCommand(json)
        }
        client.channels.get(Channels.presence(deviceId)).presence.enter(nil) { _ in }
        client.connect()
    }

    public func reconnectNow() {
        guard let client else { return }
        if client.connection.state != .connected { client.connect() }
    }

    public func publish(result: CommandResult) {
        client?.channels.get(Channels.results(deviceId)).publish("result", data: result.json.foundationObject)
    }

    public func publish(state: StateMessage) {
        client?.channels.get(Channels.state(deviceId)).publish("state", data: state.json.foundationObject)
    }

    public func disconnect() {
        guard let client else { return }
        client.channels.get(Channels.presence(deviceId)).presence.leave(nil) { _ in }
        client.close()
        self.client = nil
    }
}
