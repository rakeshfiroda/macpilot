import Foundation

/// Minimal JSON Schema subset used by command payloads. Instances are generated from
/// /contracts by packages/protocol/scripts/generate.mjs (see CommandCatalog.payloadSchemas);
/// the generator refuses schemas that use keywords this interpreter does not implement.
public indirect enum SchemaNode: Sendable {
    case object(properties: [String: SchemaNode], required: [String])
    case integer(minimum: Int64?, maximum: Int64?)
    case boolean
    case string(minLength: Int?, maxLength: Int?, pattern: String?, enumValues: [String]?)
    case array(items: SchemaNode, minItems: Int?, maxItems: Int, uniqueItems: Bool)
    /// Any object with at most `maxProperties` keys (checked again by the code that uses it).
    case anyObject(maxProperties: Int)

    public func validate(_ value: JSONValue) -> Bool {
        switch self {
        case .object(let properties, let required):
            guard let o = value.objectValue else { return false }
            for key in required where o[key] == nil { return false }
            for (key, v) in o {
                guard let schema = properties[key], schema.validate(v) else { return false }
            }
            return true
        case .anyObject(let maxProperties):
            guard let o = value.objectValue else { return false }
            return o.count <= maxProperties
        case .integer(let minimum, let maximum):
            // Ajv "integer": any finite number with no fractional part.
            guard case .number(let n) = value, n.isFinite, n.rounded() == n else { return false }
            if let minimum, n < Double(minimum) { return false }
            if let maximum, n > Double(maximum) { return false }
            return true
        case .boolean:
            return value.boolValue != nil
        case .array(let items, let minItems, let maxItems, let uniqueItems):
            guard let a = value.arrayValue, a.count <= maxItems else { return false }
            if let minItems, a.count < minItems { return false }
            if uniqueItems {
                for i in a.indices { for j in a.indices where j > i && a[i] == a[j] { return false } }
            }
            return a.allSatisfy(items.validate)
        case .string(let minLength, let maxLength, let pattern, let enumValues):
            guard let s = value.stringValue else { return false }
            let len = Patterns.jsLength(s)
            if let minLength, len < minLength { return false }
            if let maxLength, len > maxLength { return false }
            if let enumValues, !enumValues.contains(s) { return false }
            if let pattern {
                // ICU's `$` also matches before a final newline; JS does not.
                if s.hasSuffix("\n") && pattern.hasSuffix("$") { return false }
                if s.range(of: pattern, options: .regularExpression) == nil { return false }
            }
            return true
        }
    }
}
