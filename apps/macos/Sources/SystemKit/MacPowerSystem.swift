import Foundation
import IOKit
import IOKit.ps
import IOKit.pwr_mgt

/// Battery, thermal state, the Remote Access Mode assertion, and sleep / display sleep.
///
/// Sleep and display sleep run `/usr/bin/pmset` with fixed arguments (`sleepnow`,
/// `displaysleepnow`), which macOS allows for the logged-in user without elevated privileges.
/// The arguments are constants: no remote input ever reaches the process.
public final class MacPowerSystem: PowerSystem, @unchecked Sendable {
    private let lock = NSLock()
    private var assertionId: IOPMAssertionID = IOPMAssertionID(0)
    private var assertionHeld = false
    private var onChange: (@Sendable () -> Void)?
    private var runLoopSource: CFRunLoopSource?
    private var thermalObserver: NSObjectProtocol?
    private var health: (at: Date, percent: Int?, cycles: Int?)?

    public init() {}

    deinit {
        if assertionHeld { IOPMAssertionRelease(assertionId) }
        if let thermalObserver { NotificationCenter.default.removeObserver(thermalObserver) }
    }

    public func battery() -> BatteryStatus? {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let list = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else { return nil }
        for source in list {
            guard let desc = IOPSGetPowerSourceDescription(info, source)?.takeUnretainedValue() as? [String: Any],
                  desc[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
                  let current = desc[kIOPSCurrentCapacityKey] as? Int,
                  let max = desc[kIOPSMaxCapacityKey] as? Int, max > 0 else { continue }
            let plugged = desc[kIOPSPowerSourceStateKey] as? String == kIOPSACPowerValue
            let minutes = (desc[kIOPSTimeToEmptyKey] as? Int).flatMap { $0 > 0 && !plugged ? $0 : nil }
            let health = cachedHealth()
            return BatteryStatus(percent: Swift.max(0, Swift.min(100, current * 100 / max)),
                                 charging: desc[kIOPSIsChargingKey] as? Bool ?? false,
                                 pluggedIn: plugged,
                                 minutesRemaining: minutes,
                                 healthPercent: health.healthPercent,
                                 cycleCount: health.cycleCount)
        }
        return nil
    }

    /// Battery wear changes over weeks, so the registry is read at most every 10 minutes.
    private func cachedHealth() -> (healthPercent: Int?, cycleCount: Int?) {
        lock.lock()
        defer { lock.unlock() }
        let now = Date()
        if let h = health, now.timeIntervalSince(h.at) < 600 { return (h.percent, h.cycles) }
        var percent: Int?, cycles: Int?
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("AppleSmartBattery"))
        if service != 0 {
            defer { IOObjectRelease(service) }
            var props: Unmanaged<CFMutableDictionary>?
            if IORegistryEntryCreateCFProperties(service, &props, kCFAllocatorDefault, 0) == KERN_SUCCESS,
               let dict = props?.takeRetainedValue() as? [String: Any] {
                (percent, cycles) = BatteryHealth.parse(dict)
            }
        }
        health = (now, percent, cycles)
        return (percent, cycles)
    }

    public func thermalState() -> ThermalLevel {
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: return .nominal
        case .fair: return .fair
        case .serious: return .serious
        case .critical: return .critical
        @unknown default: return .nominal
        }
    }

    @discardableResult
    public func setPreventIdleSleep(_ on: Bool) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if on && !assertionHeld {
            var id = IOPMAssertionID(0)
            let result = IOPMAssertionCreateWithName(
                kIOPMAssertionTypePreventUserIdleSystemSleep as CFString,
                IOPMAssertionLevel(kIOPMAssertionLevelOn),
                "MacPilot Remote Access Mode keeps this Mac reachable" as CFString,
                &id)
            if result == kIOReturnSuccess {
                assertionId = id
                assertionHeld = true
            }
        } else if !on && assertionHeld {
            IOPMAssertionRelease(assertionId)
            assertionHeld = false
        }
        return assertionHeld
    }

    public func sleepNow() throws { try runPmset("sleepnow") }

    public func displaySleepNow() throws { try runPmset("displaysleepnow") }

    /// Declares user activity (public IOKit API), which turns the screens on like a key press.
    /// The assertion is released at once; macOS's own idle timers then apply as usual.
    public func displayWakeNow() throws {
        var id: IOPMAssertionID = 0
        let r = IOPMAssertionDeclareUserActivity("MacPilot: screen on from a paired phone" as CFString,
                                                 kIOPMUserActiveLocal, &id)
        guard r == kIOReturnSuccess else { throw SystemControlError.failed("macOS did not turn the screen on (\(r)).") }
        IOPMAssertionRelease(id)
    }

    private func runPmset(_ verb: StaticString) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/pmset")
        process.arguments = ["\(verb)"]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
        } catch {
            throw SystemControlError.failed("Could not run pmset.")
        }
        // Bounded: pmset normally returns at once; a stuck one must not hold the command forever.
        let deadline = Date().addingTimeInterval(5)
        while process.isRunning && Date() < deadline { usleep(50_000) }
        if process.isRunning {
            process.terminate()
            throw SystemControlError.failed("pmset did not finish in time.")
        }
        guard process.terminationStatus == 0 else { throw SystemControlError.failed("pmset exited with \(process.terminationStatus).") }
    }

    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {
        lock.lock()
        self.onChange = onChange
        let alreadyObserving = runLoopSource != nil
        lock.unlock()
        guard !alreadyObserving else { return }

        let context = Unmanaged.passUnretained(self).toOpaque()
        if let source = IOPSNotificationCreateRunLoopSource({ ctx in
            guard let ctx else { return }
            Unmanaged<MacPowerSystem>.fromOpaque(ctx).takeUnretainedValue().notify()
        }, context)?.takeRetainedValue() {
            CFRunLoopAddSource(CFRunLoopGetMain(), source, .defaultMode)
            lock.lock()
            runLoopSource = source
            lock.unlock()
        }
        thermalObserver = NotificationCenter.default.addObserver(
            forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: nil) { [weak self] _ in
            self?.notify()
        }
    }

    private func notify() {
        lock.lock()
        let callback = onChange
        lock.unlock()
        callback?()
    }
}
