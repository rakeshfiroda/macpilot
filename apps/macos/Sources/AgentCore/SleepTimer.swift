import Foundation
import ProtocolKit

/// The music sleep timer: pause after some minutes, or when the current song ends. Pure value
/// type; the router owns one, checks `due` on every player update and on a short timer, and
/// pauses through the Chrome extension when it is due. Kept in memory only: quitting MacPilot
/// clears it.
public struct SleepTimer: Equatable, Sendable {
    /// When a minutes timer fires (epoch ms).
    public private(set) var endsAt: Int64?
    public private(set) var endOfTrack = false
    /// The song that was playing when "end of track" was set.
    private(set) var title: String?
    /// When the remembered song is expected to end (epoch ms), from the latest player update.
    private(set) var trackEndsAt: Int64?

    /// Extra time after the computed end before pausing, in case the page reports late.
    public static let endSlackMs: Int64 = 2000

    public init() {}

    public var isSet: Bool { endsAt != nil || endOfTrack }

    public enum Failure: Error, Equatable {
        /// "End of track" with nothing playing in YouTube Music.
        case nothingPlaying
    }

    public mutating func set(minutes: Int, now: Int64) {
        self = SleepTimer()
        endsAt = now + Int64(minutes) * 60_000
    }

    public mutating func setEndOfTrack(session: [String: JSONValue]?, now: Int64) throws {
        guard let s = Self.ready(session), let title = s["title"]?.stringValue, !title.isEmpty else {
            throw Failure.nothingPlaying
        }
        self = SleepTimer()
        endOfTrack = true
        self.title = title
        trackEndsAt = Self.expectedEnd(s, now: now)
    }

    public mutating func cancel() {
        self = SleepTimer()
    }

    /// Whether the timer should pause the music now. Does not clear it; the caller does after pausing.
    public mutating func due(now: Int64, session: [String: JSONValue]?) -> Bool {
        if let endsAt { return now >= endsAt }
        guard endOfTrack else { return false }
        // The player went away (tab closed, Chrome quit): nothing left to wait for.
        guard let s = Self.ready(session) else { return true }
        // The next song started.
        if let t = s["title"]?.stringValue, t != title { return true }
        let playing = s["playing"]?.boolValue ?? false
        if playing {
            trackEndsAt = Self.expectedEnd(s, now: now)
        } else {
            // The last song in the queue finished and the player stopped at its end.
            if let d = Self.number(s["durationSeconds"]), let p = Self.number(s["positionSeconds"]),
               d > 0, p >= d - 1 { return true }
            // Paused by hand: wait until it plays again.
            trackEndsAt = nil
        }
        if let end = trackEndsAt, now >= end + Self.endSlackMs { return true }
        return false
    }

    /// How long to wait before checking again (ms), or nil when nothing is set.
    public func nextCheckMs(now: Int64) -> Int64? {
        if let endsAt { return min(30_000, max(0, endsAt - now)) }
        return endOfTrack ? 1000 : nil
    }

    /// `media.sleepTimer` in device state.
    public var state: JSONValue {
        guard isSet else { return .null }
        return .object(result)
    }

    /// The command result (also used when cancelled).
    public var result: [String: JSONValue] {
        ["endsAt": endsAt.map { .number(Double($0)) } ?? .null, "endOfTrack": .bool(endOfTrack)]
    }

    private static func ready(_ s: [String: JSONValue]?) -> [String: JSONValue]? {
        guard let s, s["status"]?.stringValue == "ready" else { return nil }
        return s
    }

    private static func number(_ v: JSONValue?) -> Double? {
        if case .number(let n) = v, n.isFinite { return n }
        return nil
    }

    /// positionAt + remaining time, or nil when the page doesn't report a position or length.
    private static func expectedEnd(_ s: [String: JSONValue], now: Int64) -> Int64? {
        guard s["playing"]?.boolValue == true, let d = number(s["durationSeconds"]),
              let p = number(s["positionSeconds"]), d > 0 else { return nil }
        let at = s["positionAt"]?.safeIntegerValue ?? now
        return at + Int64(max(0, d - p) * 1000)
    }
}
