import Foundation
import UpdateKit
import XCTest

final class UpdateKitTests: XCTestCase {
    private let commitA = String(repeating: "a", count: 40)
    private let commitB = String(repeating: "b", count: 40)
    private let sha = String(repeating: "0", count: 64)

    func testManifestParsesTheCIShape() throws {
        let json = #"{"commit":"\#(commitA)","build":58,"sha256":"\#(sha)","size":1417223}"#
        let m = try UpdateManifest.parse(Data(json.utf8))
        XCTAssertEqual(m, UpdateManifest(commit: commitA, build: 58, sha256: sha, size: 1_417_223))
        XCTAssertEqual(m.shortCommit, "aaaaaaa")
    }

    func testManifestRejectsAnythingUnexpected() {
        let bad = [
            #"{"commit":"abc","build":1,"sha256":"\#(sha)","size":1}"#,                       // short commit
            #"{"commit":"\#(commitA)","build":0,"sha256":"\#(sha)","size":1}"#,                // build 0
            #"{"commit":"\#(commitA)","build":1,"sha256":"XYZ","size":1}"#,                    // bad hash
            #"{"commit":"\#(commitA)","build":1,"sha256":"\#(sha)","size":999999999999}"#,     // too big
            #"{"commit":"\#(commitA.uppercased())","build":1,"sha256":"\#(sha)","size":1}"#,   // not lowercase hex
            "not json",
        ]
        for json in bad {
            XCTAssertThrowsError(try UpdateManifest.parse(Data(json.utf8)), json)
        }
    }

    func testOnlyANewerDifferentBuildIsOffered() {
        let published = UpdateManifest(commit: commitB, build: 58, sha256: sha, size: 1)
        XCTAssertTrue(InstalledBuild(commit: commitA, build: 57).isOlder(than: published))
        XCTAssertTrue(InstalledBuild(commit: nil, build: 0).isOlder(than: published), "old or local builds update")
        XCTAssertFalse(InstalledBuild(commit: commitB, build: 58).isOlder(than: published), "same build")
        XCTAssertFalse(InstalledBuild(commit: commitA, build: 60).isOlder(than: published), "never go back")
    }

    func testInstalledBuildReadsInfoPlist() {
        let b = InstalledBuild(infoDictionary: ["MacPilotCommit": commitA, "CFBundleVersion": "57"])
        XCTAssertEqual(b, InstalledBuild(commit: commitA, build: 57))
        XCTAssertEqual(InstalledBuild(infoDictionary: ["CFBundleVersion": "1"]), InstalledBuild(commit: nil, build: 1))
        XCTAssertEqual(InstalledBuild(infoDictionary: ["MacPilotCommit": "unknown"]), InstalledBuild(commit: nil, build: 0))
    }

    func testSHA256OfAFile() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data("abc".utf8).write(to: url)
        defer { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(try UpdateChecks.sha256Hex(of: url),
                       "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    }

    func testSignatureMustKeepPermissions() {
        let cert = #"identifier "dev.macpilot.agent" and certificate leaf = H"f9aa""#
        let other = #"identifier "dev.macpilot.agent" and certificate leaf = H"0000""#
        let adHoc = #"cdhash H"1234""#
        // Ad hoc → certificate: allowed (the one-time switch).
        XCTAssertNoThrow(try UpdateChecks.checkRequirement(current: adHoc, new: cert))
        XCTAssertNoThrow(try UpdateChecks.checkRequirement(current: nil, new: cert))
        // Same certificate: allowed.
        XCTAssertNoThrow(try UpdateChecks.checkRequirement(current: cert, new: cert))
        // A different certificate or an ad hoc result would reset permissions: refused.
        XCTAssertThrowsError(try UpdateChecks.checkRequirement(current: cert, new: other))
        XCTAssertThrowsError(try UpdateChecks.checkRequirement(current: cert, new: adHoc))
        XCTAssertTrue(UpdateChecks.isFirstCertificateUpdate(current: adHoc))
        XCTAssertFalse(UpdateChecks.isFirstCertificateUpdate(current: cert))
    }
}
