import Foundation
import ProtocolKit

/// What may cross the native messaging host (contracts/schemas/local-message.schema.json).
/// The host forwards only these kinds and operations; the agent validates every field again.
public enum LocalRules {
    /// Native messaging host name, registered in Chrome's NativeMessagingHosts folder.
    public static let hostName = "dev.macpilot.browser"
    /// The only extension allowed to talk to MacPilot. Fixed by the public key in the
    /// extension manifest (apps/extension/wxt.config.ts).
    public static let extensionId = "cadeejlfleghgclangpapabenpcbhkhb"
    public static var extensionOrigin: String { "chrome-extension://\(extensionId)/" }

    /// Remote commands the extension carries out: media and browser commands only, less the
    /// ones the Mac runs itself (the sleep timer).
    static let agentOnly: Set<String> = [CommandType.mediaSleepTimer.rawValue]
    public static let operations: Set<String> = Set(
        CommandType.allCases.map(\.rawValue)
            .filter { ($0.hasPrefix("media.") || $0.hasPrefix("browser.")) && !agentOnly.contains($0) })

    static let idPattern = "^[A-Za-z0-9_-]{1,64}$"

    private static func validId(_ v: JSONValue?) -> Bool {
        guard let s = v?.stringValue else { return false }
        return s.range(of: idPattern, options: .regularExpression) != nil
    }

    /// Messages the extension may send towards the agent.
    public static func allowedFromExtension(_ m: JSONValue) -> Bool {
        guard let o = m.objectValue, o["v"] == 1, let kind = o["kind"]?.stringValue else { return false }
        switch kind {
        case "hello":
            return o["extensionVersion"]?.stringValue != nil && o["adapters"]?.arrayValue != nil
        case "state":
            return o["session"]?.objectValue != nil
        case "response":
            guard validId(o["id"]), o["ok"]?.boolValue != nil else { return false }
            if let r = o["result"], r.objectValue == nil { return false }
            if let e = o["error"], e.objectValue == nil { return false }
            return true
        default:
            return false
        }
    }

    /// Messages the agent may send towards the extension.
    public static func allowedFromAgent(_ m: JSONValue) -> Bool {
        guard let o = m.objectValue, o["v"] == 1, o["kind"]?.stringValue == "request",
              validId(o["id"]), let op = o["op"]?.stringValue, operations.contains(op),
              o["params"]?.objectValue != nil else { return false }
        return true
    }
}
