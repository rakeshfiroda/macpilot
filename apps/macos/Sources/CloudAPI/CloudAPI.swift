import Foundation
import ProtocolKit

public struct APIError: Error, Sendable, CustomStringConvertible {
    public let httpStatus: Int
    public let code: String
    public let message: String
    public let retryable: Bool

    public var description: String { "\(code): \(message)" }
}

public struct EnrollmentStart: Decodable, Sendable {
    public let enrollmentId: String
    public let userCode: String
    public let pollSecret: String
    public let expiresAt: String
    public let verificationUrl: String
    public let fingerprint: String
}

public struct EnrollmentPoll: Decodable, Sendable {
    public let status: String
    public let deviceId: String?
}

public struct PairingChallenge: Decodable, Sendable {
    public let challengeId: String
    public let code: String
    public let expiresAt: String
    public let pairingUrl: String
}

public struct PairingClaim: Decodable, Sendable {
    public struct Controller: Decodable, Sendable {
        public let id: String
        public let name: String
        public let platform: String?
        public let keyId: String
        public let publicKey: String
        public let fingerprint: String
    }

    public let challengeId: String
    public let status: String
    public let expiresAt: String
    public let controller: Controller?
}

public struct PairingResolution: Decodable, Sendable {
    public let status: String
}

/// HTTPS client for /api/v1. Requests from a linked Mac are signed with its device key;
/// there is no bearer secret on the Mac.
public final class CloudAPI: @unchecked Sendable {
    public let baseURL: URL
    private let signer: P256Signer
    private let session: URLSession
    private let clock: @Sendable () -> Int64

    public init(baseURL: URL, signer: P256Signer, session: URLSession = .shared,
                clock: @escaping @Sendable () -> Int64 = { currentTimeMillis() }) {
        self.baseURL = baseURL
        self.signer = signer
        self.session = session
        self.clock = clock
    }

    // MARK: - Enrollment (link this Mac to an account)

    public func startEnrollment(info: [String: JSONValue]) async throws -> EnrollmentStart {
        var body = info
        body["publicKey"] = .string(signer.publicKeyBase64URL)
        return try await send("POST", "/api/v1/devices/enroll", body: .object(body), auth: .none)
    }

    public func pollEnrollment(enrollmentId: String, pollSecret: String) async throws -> EnrollmentPoll {
        try await send("POST", "/api/v1/devices/enroll/poll",
                       body: ["enrollmentId": .string(enrollmentId), "pollSecret": .string(pollSecret)], auth: .signed(deviceId: nil))
    }

    // MARK: - Pairing (approve a phone)

    public func createPairingChallenge(deviceId: String) async throws -> PairingChallenge {
        try await send("POST", "/api/v1/pairing/challenge", body: nil, auth: .signed(deviceId: deviceId))
    }

    public func pairing(deviceId: String, challengeId: String) async throws -> PairingClaim {
        try await send("GET", "/api/v1/pairing/\(challengeId)/device", body: nil, auth: .signed(deviceId: deviceId))
    }

    public func resolvePairing(deviceId: String, challengeId: String, approve: Bool) async throws -> PairingResolution {
        try await send("POST", "/api/v1/pairing/\(challengeId)/resolve", body: ["approve": .bool(approve)],
                       auth: .signed(deviceId: deviceId))
    }

    // MARK: - Realtime

    /// Returns the Ably TokenRequest JSON object issued for this device.
    public func realtimeTokenRequest(deviceId: String) async throws -> JSONValue {
        let out: JSONValue = try await send("POST", "/api/v1/realtime/token", body: [:], auth: .signed(deviceId: deviceId))
        guard let tr = out["tokenRequest"], tr.objectValue != nil else {
            throw APIError(httpStatus: 200, code: "BAD_RESPONSE", message: "Missing tokenRequest.", retryable: true)
        }
        return tr
    }

    // MARK: - Notifications

    /// Reports an event; the server words the notification and sends it to the owner's phones.
    /// Returns how many phones it reached.
    @discardableResult
    public func notify(deviceId: String, event: JSONValue) async throws -> Int {
        let out: JSONValue = try await send("POST", "/api/v1/devices/\(deviceId)/notify", body: event,
                                            auth: .signed(deviceId: deviceId))
        return Int(out["delivered"]?.safeIntegerValue ?? 0)
    }

    // MARK: - Transport

    enum Auth { case none, signed(deviceId: String?) }

    func send<T: Decodable>(_ method: String, _ path: String, body: JSONValue?, auth: Auth) async throws -> T {
        guard let url = URL(string: path, relativeTo: baseURL) else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 15
        req.cachePolicy = .reloadIgnoringLocalCacheData
        let bodyData = body.map { Data($0.jsonString.utf8) } ?? Data()
        if body != nil {
            req.httpBody = bodyData
            req.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        req.setValue("application/json", forHTTPHeaderField: "accept")
        if case .signed(let deviceId) = auth {
            // The server signs over the URL path it sees, which is `path` (no query string).
            let headers = try SignedRequest.headers(method: method, path: path, timestamp: clock(), body: bodyData, signer: signer)
            for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
            if let deviceId { req.setValue(deviceId, forHTTPHeaderField: "x-macpilot-device-id") }
        }
        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let err = JSONValue.parse(data)?["error"]
            throw APIError(httpStatus: status,
                           code: err?["code"]?.stringValue ?? "HTTP_\(status)",
                           message: err?["message"]?.stringValue ?? "Request failed (\(status)).",
                           retryable: err?["retryable"]?.boolValue ?? (status >= 500))
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}
