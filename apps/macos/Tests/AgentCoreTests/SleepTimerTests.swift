import AgentCore
import AudioKit
import BrowserKit
import Foundation
import ProtocolKit
import SecurityKit
import SystemKit
import XCTest

/// Audit batch 4: the music sleep timer and the two new YouTube Music commands.
final class SleepTimerTests: XCTestCase {
    let deviceId = "6f1c2a5e-0b7d-4c1e-9a43-2d5b8e9f0a11"
    let start: Int64 = 1_796_317_200_000
    let info = SystemInfo(name: "Test Mac", model: "Mac15,12", osVersion: "15.5", architecture: "arm64", agentVersion: "0.1.0")

    final class Clock: @unchecked Sendable { var now: Int64 = 1_796_317_200_000 }

    private func session(title: String = "Yellow", playing: Bool = true, position: Double = 100,
                         duration: Double = 266, at: Int64? = nil) -> [String: JSONValue] {
        var s: [String: JSONValue] = [
            "status": "ready", "provider": "youtube_music", "title": .string(title), "artist": "Coldplay",
            "playing": .bool(playing), "positionSeconds": .number(position), "durationSeconds": .number(duration),
        ]
        if let at { s["positionAt"] = .number(Double(at)) }
        return s
    }

    private func makeRouter(system: FakeSystem, clock: Clock) throws -> (CommandRouter, TestPhone, DeviceStateStore) {
        let phone = TestPhone()
        let trust = try TrustStore(store: InMemorySecretStore())
        try trust.trust(phone.trusted)
        let store = DeviceStateStore(deviceId: deviceId, sessionEpoch: "e")
        let router = CommandRouter(deviceId: deviceId, trust: trust, replay: try ReplayStore(path: nil),
                                   state: store, audio: FakeAudio(), system: system.services, info: info,
                                   clock: { clock.now })
        return (router, phone, store)
    }

    private func run(_ r: CommandRouter, _ p: TestPhone, _ clock: Clock, _ type: String, _ payload: JSONValue = [:]) async throws -> RouterOutput {
        await r.handle(try p.command(type, payload, deviceId: deviceId, now: clock.now))
    }

    private func pauses(_ b: FakeBrowser) -> Int { b.requests.filter { $0.0 == "media.pause" }.count }

    // MARK: Pure timer

    func testMinutesTimerIsDueOnlyAtItsEnd() {
        var t = SleepTimer()
        t.set(minutes: 5, now: start)
        XCTAssertEqual(t.state, .object(["endsAt": .number(Double(start + 300_000)), "endOfTrack": false]))
        XCTAssertFalse(t.due(now: start + 299_999, session: nil))
        XCTAssertTrue(t.due(now: start + 300_000, session: nil))
        XCTAssertEqual(t.nextCheckMs(now: start), 30_000)
        XCTAssertEqual(t.nextCheckMs(now: start + 290_000), 10_000)
        t.cancel()
        XCTAssertFalse(t.isSet)
        XCTAssertEqual(t.state, .null)
        XCTAssertNil(t.nextCheckMs(now: start))
    }

    func testEndOfTrackNeedsSomethingPlaying() {
        var t = SleepTimer()
        XCTAssertThrowsError(try t.setEndOfTrack(session: nil, now: start))
        XCTAssertThrowsError(try t.setEndOfTrack(session: ["status": "no_player"], now: start))
        XCTAssertFalse(t.isSet)
    }

    func testEndOfTrackFiresWhenTheNextSongStartsAndNotBefore() throws {
        var t = SleepTimer()
        try t.setEndOfTrack(session: session(at: start), now: start)
        XCTAssertEqual(t.state, .object(["endsAt": .null, "endOfTrack": true]))
        XCTAssertFalse(t.due(now: start + 1000, session: session(position: 101, at: start + 1000)))
        XCTAssertTrue(t.due(now: start + 2000, session: session(title: "Clocks", position: 0, at: start + 2000)))
    }

    func testEndOfTrackFiresAtTheComputedEndIfThePageStaysQuiet() throws {
        var t = SleepTimer()
        // 166 s left.
        try t.setEndOfTrack(session: session(at: start), now: start)
        let end = start + 166_000
        XCTAssertFalse(t.due(now: end, session: session(at: start)))
        XCTAssertFalse(t.due(now: end + SleepTimer.endSlackMs - 1, session: session(at: start)))
        XCTAssertTrue(t.due(now: end + SleepTimer.endSlackMs, session: session(at: start)))
    }

    func testEndOfTrackWaitsWhilePausedByHandAndFiresWhenTheQueueEnds() throws {
        var t = SleepTimer()
        try t.setEndOfTrack(session: session(at: start), now: start)
        // Paused by hand mid-song: no end time while paused.
        XCTAssertFalse(t.due(now: start + 500_000, session: session(playing: false, position: 120)))
        // Stopped at the very end (last song of the queue).
        XCTAssertTrue(t.due(now: start + 600_000, session: session(playing: false, position: 265.5)))
    }

    func testEndOfTrackFiresWhenThePlayerGoesAway() throws {
        var t = SleepTimer()
        try t.setEndOfTrack(session: session(at: start), now: start)
        XCTAssertTrue(t.due(now: start + 1000, session: nil))
    }

    // MARK: Router

    func testMinutesTimerPausesOnceThenClearsState() async throws {
        let system = FakeSystem()
        system.browser.current.session = session(at: start)
        let clock = Clock()
        let (router, phone, store) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        let snap = await store.value(at: "media.sleepTimer")
        XCTAssertEqual(snap, .null)

        let out = try await run(router, phone, clock, "media.sleepTimer", ["action": "minutes", "minutes": 1])
        XCTAssertEqual(out.results[0].status, .succeeded)
        XCTAssertEqual(out.results[0].result?["endsAt"], .number(Double(start + 60_000)))
        let set = await store.value(at: "media.sleepTimer")
        XCTAssertEqual(set, .object(["endsAt": .number(Double(start + 60_000)), "endOfTrack": false]))

        clock.now = start + 59_000
        _ = await router.refreshBrowser()
        XCTAssertEqual(pauses(system.browser), 0)
        clock.now = start + 60_000
        let fired = await router.refreshBrowser()
        XCTAssertFalse(fired.isEmpty)
        XCTAssertEqual(pauses(system.browser), 1)
        let cleared = await store.value(at: "media.sleepTimer")
        XCTAssertEqual(cleared, .null)
        clock.now = start + 120_000
        _ = await router.refreshBrowser()
        XCTAssertEqual(pauses(system.browser), 1)
    }

    func testCancelStopsTheTimer() async throws {
        let system = FakeSystem()
        let clock = Clock()
        let (router, phone, store) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        _ = try await run(router, phone, clock, "media.sleepTimer", ["action": "minutes", "minutes": 5])
        let out = try await run(router, phone, clock, "media.sleepTimer", ["action": "cancel"])
        XCTAssertEqual(out.results[0].result, ["endsAt": .null, "endOfTrack": false])
        let state = await store.value(at: "media.sleepTimer")
        XCTAssertEqual(state, .null)
        clock.now = start + 600_000
        _ = await router.refreshBrowser()
        XCTAssertEqual(pauses(system.browser), 0)
    }

    func testEndOfTrackThroughTheRouter() async throws {
        let system = FakeSystem()
        system.browser.current.session = session(at: start)
        let clock = Clock()
        let (router, phone, _) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        let out = try await run(router, phone, clock, "media.sleepTimer", ["action": "endOfTrack"])
        XCTAssertEqual(out.results[0].result, ["endsAt": .null, "endOfTrack": true])
        clock.now = start + 1000
        _ = await router.refreshBrowser()
        XCTAssertEqual(pauses(system.browser), 0)
        system.browser.current.session = session(title: "Clocks", position: 0, at: start + 1500)
        clock.now = start + 1500
        _ = await router.refreshBrowser()
        XCTAssertEqual(pauses(system.browser), 1)
    }

    func testEndOfTrackWithNothingPlayingIsRefused() async throws {
        let system = FakeSystem()
        let clock = Clock()
        let (router, phone, _) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        let out = try await run(router, phone, clock, "media.sleepTimer", ["action": "endOfTrack"])
        XCTAssertEqual(out.results[0].status, .rejected)
        XCTAssertEqual(out.results[0].error?.code, "NOTHING_PLAYING")
    }

    func testInvalidSleepTimerPayloadsAreRejected() async throws {
        let (router, phone, _) = try makeRouter(system: FakeSystem(), clock: Clock())
        _ = await router.start()
        let clock = Clock()
        for payload: JSONValue in [["action": "minutes"], ["action": "minutes", "minutes": 0],
                                   ["action": "minutes", "minutes": 241], ["action": "later"]] {
            let out = try await run(router, phone, clock, "media.sleepTimer", payload)
            XCTAssertEqual(out.results[0].status, .rejected, "\(payload)")
        }
    }

    // MARK: New YouTube Music commands go to the extension unchanged

    func testCollectionAndQueueCommandsGoToTheExtension() async throws {
        let system = FakeSystem()
        let clock = Clock()
        let (router, phone, _) = try makeRouter(system: system, clock: clock)
        _ = await router.start()
        system.browser.reply = .success(["status": "started"])
        let a = try await run(router, phone, clock, "media.playCollection", ["kind": "album", "id": "MPREb_abc"])
        XCTAssertEqual(a.results[0].status, .succeeded)
        XCTAssertEqual(a.results[0].result, ["status": "started"])
        system.browser.reply = .success(["confirmed": true])
        let q = try await run(router, phone, clock, "media.queueAdd", ["trackId": "dQw4w9WgXcQ", "position": "next"])
        XCTAssertEqual(q.results[0].status, .succeeded)
        system.browser.reply = .success(["results": []])
        _ = try await run(router, phone, clock, "media.search", ["query": "coldplay", "kind": "albums"])
        XCTAssertEqual(system.browser.requests.map(\.0), ["media.playCollection", "media.queueAdd", "media.search"])
        XCTAssertEqual(system.browser.requests[0].1, ["kind": "album", "id": "MPREb_abc"])
        XCTAssertEqual(system.browser.requests[1].1, ["trackId": "dQw4w9WgXcQ", "position": "next"])
        XCTAssertEqual(system.browser.requests[2].1, ["query": "coldplay", "kind": "albums"])
    }
}
