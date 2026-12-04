import Foundation

/// Which side of the default audio route a call is about.
public enum AudioScope: Sendable, CaseIterable {
    case output
    case input
}

/// An audio device as the phone sees it: a stable Core Audio UID and a display name.
public struct AudioDevice: Equatable, Sendable {
    public var id: String
    public var name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}

/// The default device of one scope.
public struct AudioEndpointStatus: Equatable, Sendable {
    /// Core Audio device UID; nil when there is no default device.
    public var deviceId: String?
    public var deviceName: String?
    /// 0...100, nil if the device has no readable volume (e.g. some HDMI/digital outputs, many mics).
    public var volume: Int?
    /// nil if the device has no mute control. For inputs this is the device's own mute; it is not
    /// a guaranteed hardware or privacy mute.
    public var muted: Bool?
    public var volumeSettable: Bool
    public var muteSettable: Bool

    public init(deviceId: String? = nil, deviceName: String?, volume: Int?, muted: Bool?,
                volumeSettable: Bool, muteSettable: Bool) {
        self.deviceId = deviceId
        self.deviceName = deviceName
        self.volume = volume
        self.muted = muted
        self.volumeSettable = volumeSettable
        self.muteSettable = muteSettable
    }

    public var hasDevice: Bool { deviceName != nil || deviceId != nil || volume != nil || muted != nil }

    public static let noDevice = AudioEndpointStatus(deviceName: nil, volume: nil, muted: nil, volumeSettable: false, muteSettable: false)
}

public typealias AudioOutputStatus = AudioEndpointStatus

public enum AudioError: Error, Equatable {
    case noOutputDevice
    case noInputDevice
    case volumeNotSettable
    case muteNotSettable
    case unknownDevice
    case coreAudio(OSStatus)
}

/// Default system output and input. `CoreAudioSystem` is the real implementation; tests use a fake.
public protocol AudioSystem: AnyObject, Sendable {
    func status(_ scope: AudioScope) -> AudioEndpointStatus
    func devices(_ scope: AudioScope) -> [AudioDevice]
    /// percent: 0...100
    func setVolume(_ percent: Int, scope: AudioScope) throws
    func setMuted(_ muted: Bool, scope: AudioScope) throws
    /// Makes the device with this UID the system default for the scope.
    func setDefaultDevice(_ uid: String, scope: AudioScope) throws
    /// Calls `onChange` (on an arbitrary queue) when the default devices, the device list, or the
    /// volume/mute of a default device changes, including changes made on the Mac itself.
    func startObserving(_ onChange: @escaping @Sendable () -> Void)
    func stopObserving()
}

public extension AudioSystem {
    func outputStatus() -> AudioEndpointStatus { status(.output) }
    func setVolume(_ percent: Int) throws { try setVolume(percent, scope: .output) }
    func setMuted(_ muted: Bool) throws { try setMuted(muted, scope: .output) }
}
