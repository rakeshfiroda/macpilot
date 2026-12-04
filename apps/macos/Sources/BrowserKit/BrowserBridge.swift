import Darwin
import Foundation
import ProtocolKit

/// Agent side of the local link to the Chrome extension. Accepts one native messaging host at
/// a time on the Unix socket, after checking that it is our own MacPilotHost running as this user.
public final class BrowserBridge: @unchecked Sendable {
    private let queue = DispatchQueue(label: "dev.macpilot.browser-bridge")
    private let lock = NSLock()
    private let expectedHost: URL
    private var listenFD: Int32 = -1
    private var listenSource: DispatchSourceRead?
    private var connFD: Int32 = -1
    private var connSource: DispatchSourceRead?
    private var decoder = LocalFraming.Decoder()
    private var pending: [String: CheckedContinuation<[String: JSONValue], Error>] = [:]
    private var onChange: (@Sendable () -> Void)?

    private var version: String?
    private var lastSession: [String: JSONValue]?

    public var extensionVersion: String? {
        lock.lock(); defer { lock.unlock() }
        return version
    }
    public var session: [String: JSONValue]? {
        lock.lock(); defer { lock.unlock() }
        return lastSession
    }
    public var isConnected: Bool {
        lock.lock(); defer { lock.unlock() }
        return connFD >= 0 && version != nil
    }

    public init(expectedHost: URL) {
        self.expectedHost = expectedHost
    }

    public func start(onChange: @escaping @Sendable () -> Void) throws {
        self.onChange = onChange
        let fd = try LocalSocket.listen()
        listenFD = fd
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
        source.setEventHandler { [weak self] in self?.acceptOne() }
        source.setCancelHandler { close(fd) }
        source.resume()
        listenSource = source
    }

    public func stop() {
        listenSource?.cancel()
        listenSource = nil
        queue.sync { dropConnection() }
        unlink(LocalSocket.path)
    }

    private func acceptOne() {
        let fd = accept(listenFD, nil, nil)
        guard fd >= 0 else { return }
        guard LocalSocket.peerIsTrustedHost(fd, expectedExecutable: expectedHost) else {
            close(fd)
            return
        }
        dropConnection()
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        lock.lock()
        connFD = fd
        decoder = LocalFraming.Decoder()
        lock.unlock()
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
        source.setEventHandler { [weak self] in self?.readAvailable(fd) }
        source.setCancelHandler { close(fd) }
        source.resume()
        connSource = source
    }

    private func readAvailable(_ fd: Int32) {
        var buf = [UInt8](repeating: 0, count: 16 * 1024)
        let n = read(fd, &buf, buf.count)
        guard n > 0 else {
            dropConnection()
            return
        }
        do {
            for message in try decoder.push(Data(buf[0 ..< n])) { handle(message) }
        } catch {
            dropConnection()
        }
    }

    private func handle(_ m: JSONValue) {
        guard LocalRules.allowedFromExtension(m), let o = m.objectValue, let kind = o["kind"]?.stringValue else { return }
        switch kind {
        case "hello":
            lock.lock()
            version = o["extensionVersion"]?.stringValue.map { String($0.prefix(32)) }
            lock.unlock()
            onChange?()
        case "state":
            lock.lock()
            lastSession = o["session"]?.objectValue
            lock.unlock()
            onChange?()
        case "response":
            guard let id = o["id"]?.stringValue else { return }
            lock.lock()
            let continuation = pending.removeValue(forKey: id)
            lock.unlock()
            if o["ok"]?.boolValue == true {
                continuation?.resume(returning: o["result"]?.objectValue ?? [:])
            } else {
                let e = o["error"]?.objectValue
                let code = e?["code"]?.stringValue ?? "EXTENSION_ERROR"
                let message = e?["message"]?.stringValue ?? "The Chrome extension reported an error."
                continuation?.resume(throwing: BrowserError.remote(
                    code: code.range(of: "^[A-Z][A-Z0-9_]{1,63}$", options: .regularExpression) != nil ? code : "EXTENSION_ERROR",
                    message: String(message.prefix(300))))
            }
        default:
            break
        }
    }

    private func dropConnection() {
        lock.lock()
        let hadConnection = connFD >= 0
        connFD = -1
        version = nil
        lastSession = nil
        let waiting = pending
        pending.removeAll()
        lock.unlock()
        connSource?.cancel()
        connSource = nil
        waiting.values.forEach { $0.resume(throwing: BrowserError.notConnected) }
        if hadConnection { onChange?() }
    }

    public func request(op: String, params: [String: JSONValue], timeoutMs: Int) async throws -> [String: JSONValue] {
        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "")
        let message: JSONValue = ["v": 1, "kind": "request", "id": .string(id), "op": .string(op), "params": .object(params)]
        guard LocalRules.allowedFromAgent(message) else { throw BrowserError.invalidResponse }
        let frame = LocalFraming.encode(message)
        return try await withCheckedThrowingContinuation { continuation in
            lock.lock()
            let fd = connFD
            guard fd >= 0, version != nil else {
                lock.unlock()
                continuation.resume(throwing: BrowserError.notConnected)
                return
            }
            pending[id] = continuation
            lock.unlock()
            queue.async { [weak self] in
                if !LocalSocket.writeAll(fd, frame) { self?.dropConnection() }
            }
            queue.asyncAfter(deadline: .now() + .milliseconds(timeoutMs)) { [weak self] in
                guard let self else { return }
                self.lock.lock()
                let c = self.pending.removeValue(forKey: id)
                self.lock.unlock()
                c?.resume(throwing: BrowserError.timeout)
            }
        }
    }
}
