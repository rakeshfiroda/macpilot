import Foundation
import ProtocolKit

/// Loads /contracts/fixtures/<name>.json (shared with the TypeScript test suites).
func fixture(_ name: String, file: String = #filePath) throws -> JSONValue {
    // Tests/ProtocolKitTests/Fixtures.swift -> repo root is five levels up.
    var url = URL(fileURLWithPath: file)
    for _ in 0..<5 { url.deleteLastPathComponent() }
    let path = url.appendingPathComponent("contracts/fixtures/\(name).json")
    guard let value = JSONValue.parse(try Data(contentsOf: path)) else {
        throw NSError(domain: "fixture", code: 1, userInfo: [NSLocalizedDescriptionKey: "invalid JSON in \(path.path)"])
    }
    return value
}

final class MemoryReplayGuard: ReplayGuard {
    private var seen = Set<String>()

    func checkAndRecord(commandId: String, nonce: String, expiresAt: Int64, now: Int64) throws -> Bool {
        if seen.contains("c:" + commandId) || seen.contains("n:" + nonce) { return true }
        seen.insert("c:" + commandId)
        seen.insert("n:" + nonce)
        return false
    }
}
