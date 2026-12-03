import Foundation

/// The string patterns used by /contracts, implemented without regular expressions so
/// that anchoring and line-terminator behaviour cannot differ from JavaScript.
public enum Patterns {
    private static func isLowerHex(_ b: UInt8) -> Bool { (b >= 0x30 && b <= 0x39) || (b >= 0x61 && b <= 0x66) }
    private static func isLower(_ b: UInt8) -> Bool { b >= 0x61 && b <= 0x7A }
    private static func isAlpha(_ b: UInt8) -> Bool { isLower(b) || (b >= 0x41 && b <= 0x5A) }

    /// ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$
    static func isUUID(_ s: String) -> Bool {
        let b = Array(s.utf8)
        guard b.count == 36 else { return false }
        for (i, c) in b.enumerated() {
            if [8, 13, 18, 23].contains(i) {
                if c != 0x2D { return false }
            } else if !isLowerHex(c) {
                return false
            }
        }
        return true
    }

    /// ^[A-Za-z0-9_-]{min,max}$
    static func isBase64URL(_ s: String, min: Int, max: Int) -> Bool {
        let b = Array(s.utf8)
        return b.count >= min && b.count <= max && b.allSatisfy(Base64URL.isBase64URLByte)
    }

    /// Dotted identifier: first segment `firstSegmentLower ? [a-z]+ : [a-zA-Z]+`, then
    /// `extra` more `.[a-zA-Z]+` segments (inclusive range).
    static func isDotted(_ s: String, firstSegmentLower: Bool, extra: ClosedRange<Int>) -> Bool {
        let parts = s.split(separator: ".", omittingEmptySubsequences: false)
        guard let first = parts.first, extra.contains(parts.count - 1) else { return false }
        guard !first.isEmpty, first.utf8.allSatisfy({ firstSegmentLower ? isLower($0) : isAlpha($0) }) else {
            return false
        }
        return parts.dropFirst().allSatisfy { !$0.isEmpty && $0.utf8.allSatisfy(isAlpha) }
    }

    /// ^[a-z]+(\.[a-zA-Z]+){1,3}$ (command types and capability names)
    static func isCommandType(_ s: String) -> Bool { isDotted(s, firstSegmentLower: true, extra: 1...3) }

    /// ^[a-zA-Z]+(\.[a-zA-Z]+){0,4}$ (state patch paths)
    public static func isStatePath(_ s: String) -> Bool { isDotted(s, firstSegmentLower: false, extra: 0...4) }

    /// JavaScript string length (UTF-16 code units), as used by JSON Schema maxLength in Ajv.
    static func jsLength(_ s: String) -> Int { s.utf16.count }
}
