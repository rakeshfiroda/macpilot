// swift-tools-version: 5.10
// MacPilot Mac agent. Build: `swift build`; test: `swift test`; app bundle: scripts/build-mac-app.sh
import PackageDescription

// ably-cocoa ships PrivateHeaders/Ably/ARTSRWebSocket.h as a symlink into SocketRocket/. Clang in
// Xcode 15.x resolves its `#import "ARTWebSocket.h"` relative to the symlink target and fails to
// build the Ably module. Adding the real header directory to the search path fixes that; newer
// toolchains don't need it, and it is harmless there.
let ablyPrivateHeaders = Context.packageDirectory + "/.build/checkouts/ably-cocoa/Source/PrivateHeaders/Ably"
let ablyHeaderFix: [SwiftSetting] = [.unsafeFlags(["-Xcc", "-I", "-Xcc", ablyPrivateHeaders])]

let package = Package(
    name: "MacPilot",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "MacPilotAgent", targets: ["MacPilotAgent"]),
    ],
    dependencies: [
        // 1.3+ needs Swift tools 6.1 (Xcode 16.3+); 1.2.62 builds with older Xcode and has the same API we use.
        .package(url: "https://github.com/ably/ably-cocoa", exact: "1.2.62"),
    ],
    targets: [
        // Wire protocol: generated catalog, envelope parsing, signature verification,
        // fingerprints and signed requests. Pure Foundation + CryptoKit.
        .target(name: "ProtocolKit"),
        // Keys, local trust store, replay store (SQLite).
        .target(name: "SecurityKit", dependencies: ["ProtocolKit"], linkerSettings: [.linkedLibrary("sqlite3")]),
        // Core Audio default-output volume/mute with property listeners.
        .target(name: "AudioKit", linkerSettings: [.linkedFramework("CoreAudio"), .linkedFramework("AudioToolbox")]),
        // Device state (epoch + revision), command router, handlers.
        .target(name: "AgentCore", dependencies: ["ProtocolKit", "SecurityKit", "AudioKit"]),
        // HTTPS client for the MacPilot API (enrollment, pairing, realtime tokens).
        .target(name: "CloudAPI", dependencies: ["ProtocolKit"]),
        // Ably realtime transport.
        .target(name: "TransportKit", dependencies: ["ProtocolKit", "CloudAPI", .product(name: "Ably", package: "ably-cocoa")],
                swiftSettings: ablyHeaderFix),
        // Menu bar app.
        .executableTarget(name: "MacPilotAgent", dependencies: ["AgentCore", "CloudAPI", "TransportKit", "SecurityKit", "AudioKit", "ProtocolKit"],
                          swiftSettings: ablyHeaderFix),

        .testTarget(name: "ProtocolKitTests", dependencies: ["ProtocolKit"]),
        .testTarget(name: "AgentCoreTests", dependencies: ["AgentCore", "SecurityKit", "ProtocolKit", "AudioKit"]),
    ]
)
