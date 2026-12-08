import Darwin
import Foundation

/// One entry of the "busiest apps" list. `cpuPercent` is a share of the whole Mac (all cores
/// together are 100), so it reads like the overall CPU figure next to it.
public struct TopApp: Equatable, Sendable {
    public var name: String
    public var cpuPercent: Double
    public var memoryBytes: UInt64

    public init(name: String, cpuPercent: Double, memoryBytes: UInt64) {
        self.name = name
        self.cpuPercent = cpuPercent
        self.memoryBytes = memoryBytes
    }
}

/// One process as read from libproc: its executable path, CPU time used so far and memory footprint.
public struct ProcessUsage: Equatable, Sendable {
    public var pid: Int32
    public var path: String
    public var cpuTimeNs: UInt64
    public var footprintBytes: UInt64

    public init(pid: Int32, path: String, cpuTimeNs: UInt64, footprintBytes: UInt64) {
        self.pid = pid
        self.path = path
        self.cpuTimeNs = cpuTimeNs
        self.footprintBytes = footprintBytes
    }
}

public enum TopAppsMath {
    public static let limit = 5

    /// Higher CPU first, then more memory, then by name so the order is stable.
    static func busier(_ a: TopApp, _ b: TopApp) -> Bool {
        if a.cpuPercent != b.cpuPercent { return a.cpuPercent > b.cpuPercent }
        if a.memoryBytes != b.memoryBytes { return a.memoryBytes > b.memoryBytes }
        return a.name < b.name
    }

    /// The outermost `.app` in the path names the app, so helpers inside Chrome or an Electron app
    /// count as that app. Anything else is shown by its executable name.
    public static func displayName(path: String) -> String {
        let parts = path.split(separator: "/")
        if let app = parts.first(where: { $0.hasSuffix(".app") }) {
            return String(app.dropLast(4))
        }
        return parts.last.map(String.init) ?? "Unknown"
    }

    /// Groups processes by app and ranks them by CPU since the previous sample, then by memory.
    /// Processes not seen last time have no CPU figure yet and count only towards memory.
    public static func rank(_ now: [ProcessUsage], previous: [Int32: UInt64], elapsedNs: UInt64,
                            cores: Int) -> [TopApp] {
        let capacity = Double(elapsedNs) * Double(max(1, cores))
        var byName: [String: TopApp] = [:]
        for p in now {
            let name = displayName(path: p.path)
            var entry = byName[name] ?? TopApp(name: name, cpuPercent: 0, memoryBytes: 0)
            if let before = previous[p.pid], p.cpuTimeNs >= before, capacity > 0 {
                entry.cpuPercent += Double(p.cpuTimeNs - before) / capacity * 100
            }
            entry.memoryBytes += p.footprintBytes
            byName[name] = entry
        }
        var apps: [TopApp] = []
        for var a in byName.values {
            a.cpuPercent = min(100, (a.cpuPercent * 10).rounded() / 10)
            apps.append(a)
        }
        apps.sort(by: busier)
        return Array(apps.prefix(limit))
    }
}

/// Reads the signed-in user's own processes with public libproc calls (no root, no other users).
/// Only called while a phone watches Monitor.
public final class TopAppsSampler: @unchecked Sendable {
    private let lock = NSLock()
    private var previous: [Int32: UInt64] = [:]
    private var previousAt: UInt64?
    private let timebase: mach_timebase_info_data_t = {
        var t = mach_timebase_info_data_t()
        mach_timebase_info(&t)
        return t
    }()

    public init() {}

    public func sample() -> [TopApp] {
        let procs = readProcesses()
        let now = DispatchTime.now().uptimeNanoseconds
        lock.lock()
        defer { lock.unlock() }
        let elapsed = previousAt.map { now - $0 } ?? 0
        let ranked = TopAppsMath.rank(procs, previous: previous, elapsedNs: elapsed,
                                      cores: ProcessInfo.processInfo.activeProcessorCount)
        previous = Dictionary(procs.map { ($0.pid, $0.cpuTimeNs) }, uniquingKeysWith: { a, _ in a })
        previousAt = now
        return ranked
    }

    /// Forget the last sample, so CPU after a pause isn't averaged over the pause.
    public func reset() {
        lock.lock()
        previous = [:]
        previousAt = nil
        lock.unlock()
    }

    private func readProcesses() -> [ProcessUsage] {
        let count = proc_listallpids(nil, 0)
        guard count > 0 else { return [] }
        var pids = [Int32](repeating: 0, count: Int(count) + 32)
        let got = pids.withUnsafeMutableBufferPointer {
            proc_listallpids($0.baseAddress, Int32($0.count * MemoryLayout<Int32>.size))
        }
        guard got > 0 else { return [] }
        let uid = getuid()
        var out: [ProcessUsage] = []
        var pathBuffer = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
        for pid in pids.prefix(Int(got)) where pid > 0 {
            var info = proc_bsdshortinfo()
            let size = Int32(MemoryLayout<proc_bsdshortinfo>.size)
            guard proc_pidinfo(pid, PROC_PIDT_SHORTBSDINFO, 0, &info, size) == size, info.pbsi_uid == uid else { continue }
            var usage = rusage_info_v4()
            let ok = withUnsafeMutablePointer(to: &usage) {
                $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
            }
            guard ok == 0 else { continue }
            guard proc_pidpath(pid, &pathBuffer, UInt32(pathBuffer.count)) > 0 else { continue }
            let ticks = usage.ri_user_time + usage.ri_system_time
            // rusage CPU times are Mach absolute time units on Apple silicon.
            let ns = ticks * UInt64(timebase.numer) / UInt64(max(1, timebase.denom))
            out.append(ProcessUsage(pid: pid, path: String(cString: pathBuffer), cpuTimeNs: ns,
                                    footprintBytes: usage.ri_phys_footprint))
        }
        return out
    }
}
