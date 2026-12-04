// swift-tools-version: 5.10
// MacPilot Mac agent. Build: `swift build`; test: `swift test`; app bundle: scripts/build-mac-app.sh
import PackageDescription

let package = Package(
    name: "MacPilot",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "MacPilotAgent", targets: ["MacPilotAgent"]),
    ],
    dependencies: [
        // Ably's device SDK (2.x). Ably rejects the 1.x SDK on accounts billed by monthly active
        // users, because 1.x does not declare a device or server side. Needs Swift 6.2 (Xcode 26).
        .package(url: "https://github.com/ably/ably-pubsub-cocoa", exact: "2.0.0"),
    ],
    targets: [
        // Wire protocol: generated catalog, envelope parsing, signature verification,
        // fingerprints and signed requests. Pure Foundation + CryptoKit.
        .target(name: "ProtocolKit"),
        // Keys, local trust store, replay store (SQLite).
        .target(name: "SecurityKit", dependencies: ["ProtocolKit"], linkerSettings: [.linkedLibrary("sqlite3")]),
        // Core Audio default-output volume/mute with property listeners.
        .target(name: "AudioKit", linkerSettings: [.linkedFramework("CoreAudio"), .linkedFramework("AudioToolbox")]),
        // Power, displays, key events (lock, brightness), monitoring and apps through public APIs.
        .target(name: "SystemKit", linkerSettings: [.linkedFramework("IOKit"), .linkedFramework("AppKit"),
                                                    .linkedFramework("ApplicationServices")]),
        // Device state (epoch + revision), command router, handlers.
        .target(name: "AgentCore", dependencies: ["ProtocolKit", "SecurityKit", "AudioKit", "SystemKit"]),
        // HTTPS client for the MacPilot API (enrollment, pairing, realtime tokens).
        .target(name: "CloudAPI", dependencies: ["ProtocolKit"]),
        // Ably realtime transport.
        .target(name: "TransportKit", dependencies: ["ProtocolKit", "CloudAPI", .product(name: "AblyPubSubDevice", package: "ably-pubsub-cocoa")]),
        // Menu bar app.
        .executableTarget(name: "MacPilotAgent", dependencies: ["AgentCore", "CloudAPI", "TransportKit", "SecurityKit", "AudioKit", "SystemKit", "ProtocolKit"]),

        .testTarget(name: "ProtocolKitTests", dependencies: ["ProtocolKit"]),
        .testTarget(name: "AgentCoreTests", dependencies: ["AgentCore", "SecurityKit", "ProtocolKit", "AudioKit", "SystemKit"]),
    ]
)
