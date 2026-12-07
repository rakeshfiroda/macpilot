import BrowserKit
import Darwin
import Foundation
import ProtocolKit

// MacPilot's Chrome native messaging host. Chrome starts it when the MacPilot extension
// connects, passing the caller's origin as the first argument. It relays a small, fixed set of
// messages between the extension (stdin/stdout) and the MacPilot agent (local socket). It never
// runs commands itself.

setvbuf(stdout, nil, _IONBF, 0)
signal(SIGPIPE, SIG_IGN)

func log(_ message: String) {
    FileHandle.standardError.write(Data("MacPilotHost: \(message)\n".utf8))
}

guard CommandLine.arguments.count >= 2, CommandLine.arguments[1] == LocalRules.extensionOrigin else {
    log("refusing caller \(CommandLine.arguments.dropFirst().first ?? "(none)")")
    exit(1)
}

final class Relay: @unchecked Sendable {
    private let lock = NSLock()
    private var agentFD: Int32 = -1
    private var failedConnects = 0
    private var lastHello: JSONValue?
    private var lastState: JSONValue?
    private let stdoutLock = NSLock()

    func toExtension(_ message: JSONValue) {
        let frame = LocalFraming.encode(message)
        guard frame.count <= LocalFraming.maxToChromeBytes else { return }
        stdoutLock.lock()
        defer { stdoutLock.unlock() }
        if !LocalSocket.writeAll(STDOUT_FILENO, frame) { exit(0) }
    }

    /// From Chrome. Remembers hello and the latest state so they can be replayed after the agent restarts.
    func fromExtension(_ message: JSONValue) {
        guard LocalRules.allowedFromExtension(message) else {
            log("dropped a message from the extension that is not allowed")
            return
        }
        lock.lock()
        switch message["kind"]?.stringValue {
        case "hello": lastHello = message
        case "state": lastState = message
        default: break
        }
        let fd = agentFD
        lock.unlock()
        if fd >= 0, !LocalSocket.writeAll(fd, LocalFraming.encode(message)) { agentGone(fd) }
    }

    func agentGone(_ fd: Int32) {
        lock.lock()
        let wasCurrent = agentFD == fd
        if wasCurrent { agentFD = -1 }
        lock.unlock()
        guard wasCurrent else { return }
        close(fd)
        toExtension(["v": 1, "kind": "host", "agentConnected": false])
        scheduleConnect(after: 2)
    }

    func scheduleConnect(after seconds: Double) {
        DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { [weak self] in self?.connect() }
    }

    func connect() {
        guard let fd = LocalSocket.connect() else {
            // The app isn't running: wait longer each time (2, 4, 8, 16, then every 30 s).
            lock.lock()
            failedConnects += 1
            let wait = min(30, 2 * pow(2, Double(min(failedConnects - 1, 4))))
            lock.unlock()
            scheduleConnect(after: wait)
            return
        }
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        lock.lock()
        agentFD = fd
        failedConnects = 0
        let replay = [lastHello, lastState].compactMap { $0 }
        lock.unlock()
        toExtension(["v": 1, "kind": "host", "agentConnected": true])
        for m in replay { _ = LocalSocket.writeAll(fd, LocalFraming.encode(m)) }
        Thread.detachNewThread { [weak self] in self?.readAgent(fd) }
    }

    private func readAgent(_ fd: Int32) {
        var decoder = LocalFraming.Decoder()
        var buf = [UInt8](repeating: 0, count: 16 * 1024)
        while true {
            let n = read(fd, &buf, buf.count)
            if n < 0 && errno == EINTR { continue }
            guard n > 0, let messages = try? decoder.push(Data(buf[0 ..< n])) else { break }
            for m in messages where LocalRules.allowedFromAgent(m) { toExtension(m) }
        }
        agentGone(fd)
    }

    func readExtension() {
        var decoder = LocalFraming.Decoder()
        var buf = [UInt8](repeating: 0, count: 16 * 1024)
        while true {
            let n = read(STDIN_FILENO, &buf, buf.count)
            if n < 0 && errno == EINTR { continue }
            guard n > 0 else { exit(0) } // Chrome closed the port
            do {
                for m in try decoder.push(Data(buf[0 ..< n])) { fromExtension(m) }
            } catch {
                log("invalid frame from the extension: \(error)")
                exit(1)
            }
        }
    }
}

let relay = Relay()
relay.toExtension(["v": 1, "kind": "host", "agentConnected": false])
relay.connect()
relay.readExtension()
