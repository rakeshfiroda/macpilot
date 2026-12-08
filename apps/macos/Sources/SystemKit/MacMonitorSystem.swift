import Darwin
import Foundation

/// CPU, memory, memory pressure, disk and uptime from public Mach / sysctl / Foundation APIs.
/// No temperatures: macOS exposes only the thermal state publicly (see MacPowerSystem).
public final class MacMonitorSystem: MonitorSystem, @unchecked Sendable {
    private let lock = NSLock()
    private var previousTicks: (busy: UInt64, total: UInt64)?
    /// Separate from the live sampling above, so the once-a-minute alert check and a phone
    /// watching Monitor don't shorten each other's measuring window.
    private var alertTicks: (busy: UInt64, total: UInt64)?
    private let topApps = TopAppsSampler()

    public init() {}

    /// Average CPU since the previous call of this method (nil on the first call).
    public func cpuAverageSinceLastCheck() -> Int? {
        guard let now = cpuTicks() else { return nil }
        lock.lock()
        defer { lock.unlock() }
        let previous = alertTicks
        alertTicks = now
        return Self.percent(from: previous, to: now)
    }

    public func diskFreeBytes() -> UInt64? { diskUsage()?.free }

    public func sample() -> MonitorSample {
        let memory = memoryUsage()
        let disk = diskUsage()
        return MonitorSample(
            cpuPercent: cpuPercent(),
            memoryUsedBytes: memory.used,
            memoryTotalBytes: ProcessInfo.processInfo.physicalMemory,
            memoryPressure: memoryPressure(),
            diskFreeBytes: disk?.free,
            diskTotalBytes: disk?.total,
            uptimeSeconds: Int(ProcessInfo.processInfo.systemUptime),
            topApps: topApps.sample())
    }

    /// Called when a phone stops watching, so the next watch doesn't average CPU over the gap.
    public func resetTopApps() { topApps.reset() }

    private func cpuTicks() -> (busy: UInt64, total: UInt64)? {
        var info = host_cpu_load_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &count)
            }
        }
        guard result == KERN_SUCCESS else { return nil }
        let user = UInt64(info.cpu_ticks.0), system = UInt64(info.cpu_ticks.1)
        let idle = UInt64(info.cpu_ticks.2), nice = UInt64(info.cpu_ticks.3)
        let busy = user + system + nice
        return (busy, busy + idle)
    }

    private static func percent(from previous: (busy: UInt64, total: UInt64)?, to now: (busy: UInt64, total: UInt64)) -> Int? {
        guard let previous, now.total > previous.total else { return nil }
        let percent = Double(now.busy &- previous.busy) / Double(now.total - previous.total) * 100
        return max(0, min(100, Int(percent.rounded())))
    }

    private func cpuPercent() -> Int? {
        guard let now = cpuTicks() else { return nil }
        lock.lock()
        defer { lock.unlock() }
        let previous = previousTicks
        previousTicks = now
        return Self.percent(from: previous, to: now)
    }

    /// "Used" as Activity Monitor counts it: app (active + inactive anonymous ≈ internal) + wired + compressed.
    private func memoryUsage() -> (used: UInt64, total: UInt64) {
        var stats = vm_statistics64_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &stats) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count)
            }
        }
        let total = ProcessInfo.processInfo.physicalMemory
        guard result == KERN_SUCCESS else { return (0, total) }
        let page = UInt64(vm_kernel_page_size)
        let internalPages = UInt64(stats.internal_page_count) &- UInt64(stats.purgeable_count)
        let used = (internalPages + UInt64(stats.wire_count) + UInt64(stats.compressor_page_count)) * page
        return (min(used, total), total)
    }

    /// kern.memorystatus_vm_pressure_level: 1 normal, 2 warning, 4 critical.
    private func memoryPressure() -> String {
        var level: Int32 = 0
        var size = MemoryLayout<Int32>.size
        guard sysctlbyname("kern.memorystatus_vm_pressure_level", &level, &size, nil, 0) == 0 else { return "normal" }
        switch level {
        case 4: return "critical"
        case 2: return "warning"
        default: return "normal"
        }
    }

    private func diskUsage() -> (free: UInt64, total: UInt64)? {
        let keys: Set<URLResourceKey> = [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey]
        guard let values = try? URL(fileURLWithPath: "/").resourceValues(forKeys: keys),
              let free = values.volumeAvailableCapacityForImportantUsage,
              let total = values.volumeTotalCapacity else { return nil }
        return (UInt64(max(0, free)), UInt64(max(0, total)))
    }
}
