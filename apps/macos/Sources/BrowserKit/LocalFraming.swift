import Foundation
import ProtocolKit

/// Chrome native messaging framing: a 32-bit length in native byte order (little-endian on
/// every Mac MacPilot supports) followed by that many bytes of UTF-8 JSON. The same framing is
/// used on the local socket between the host and the agent.
public enum LocalFraming {
    /// Largest message accepted from the extension or the agent.
    public static let maxMessageBytes = 256 * 1024
    /// Chrome refuses host-to-extension messages over 1 MB.
    public static let maxToChromeBytes = 1024 * 1024

    public enum FramingError: Error, Equatable {
        case tooLarge(Int)
        case invalidJSON
    }

    public static func encode(_ value: JSONValue) -> Data {
        let body = Data(value.jsonString.utf8)
        var length = UInt32(body.count).littleEndian
        var out = Data(bytes: &length, count: 4)
        out.append(body)
        return out
    }

    /// Accumulates bytes and yields complete messages. Oversized or non-JSON frames are errors:
    /// the caller drops the connection.
    public struct Decoder {
        private var buffer = Data()
        private let limit: Int

        public init(limit: Int = LocalFraming.maxMessageBytes) {
            self.limit = limit
        }

        public mutating func push(_ data: Data) throws -> [JSONValue] {
            buffer.append(data)
            var out: [JSONValue] = []
            while buffer.count >= 4 {
                let length = buffer.prefix(4).withUnsafeBytes { raw in
                    Int(UInt32(littleEndian: raw.loadUnaligned(as: UInt32.self)))
                }
                guard length <= limit else { throw FramingError.tooLarge(length) }
                guard buffer.count >= 4 + length else { break }
                let body = buffer.subdata(in: buffer.startIndex + 4 ..< buffer.startIndex + 4 + length)
                buffer = Data(buffer.dropFirst(4 + length))
                guard let value = JSONValue.parse(body), value.objectValue != nil else { throw FramingError.invalidJSON }
                out.append(value)
            }
            return out
        }
    }
}
