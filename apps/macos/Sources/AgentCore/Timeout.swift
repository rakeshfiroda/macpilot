import Foundation

/// Runs `work` and returns its value, or `fallback` once `ms` milliseconds have passed, whichever
/// comes first. The work is not cancelled (system calls can't be interrupted safely); its late
/// result is dropped.
public func withTimeout<T: Sendable>(ms: Int, fallback: T, _ work: @escaping @Sendable () async -> T) async -> T {
    let gate = OnceGate<T>()
    return await withCheckedContinuation { (cont: CheckedContinuation<T, Never>) in
        gate.set(cont)
        Task { gate.resume(await work()) }
        Task {
            try? await Task.sleep(nanoseconds: UInt64(max(1, ms)) * 1_000_000)
            gate.resume(fallback)
        }
    }
}

/// Resumes a continuation exactly once, from whichever side gets there first. The continuation
/// is set before either task starts.
private final class OnceGate<T: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var cont: CheckedContinuation<T, Never>?

    func set(_ c: CheckedContinuation<T, Never>) {
        lock.lock(); cont = c; lock.unlock()
    }

    func resume(_ value: T) {
        lock.lock()
        let c = cont
        cont = nil
        lock.unlock()
        c?.resume(returning: value)
    }
}
