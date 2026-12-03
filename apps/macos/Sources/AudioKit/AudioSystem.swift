import Foundation

public struct AudioOutputStatus: Equatable, Sendable {
    public var deviceName: String?
    /// 0...100, nil if the device has no readable volume (e.g. some HDMI/digital outputs).
    public var volume: Int?
    public var muted: Bool?
    public var volumeSettable: Bool
    public var muteSettable: Bool

    public init(deviceName: String?, volume: Int?, muted: Bool?, volumeSettable: Bool, muteSettable: Bool) {
        self.deviceName = deviceName
        self.volume = volume
        self.muted = muted
        self.volumeSettable = volumeSettable
        self.muteSettable = muteSettable
    }

    public static let noDevice = AudioOutputStatus(deviceName: nil, volume: nil, muted: nil, volumeSettable: false, muteSettable: false)
}

public enum AudioError: Error, Equatable {
    case noOutputDevice
    case volumeNotSettable
    case muteNotSettable
    case coreAudio(OSStatus)
}

/// Default system output. `CoreAudioSystem` is the real implementation; tests use a fake.
public protocol AudioSystem: AnyObject, Sendable {
    func outputStatus() -> AudioOutputStatus
    /// percent: 0...100
    func setVolume(_ percent: Int) throws
    func setMuted(_ muted: Bool) throws
    /// Calls `onChange` (on an arbitrary queue) when the default output device, its volume or
    /// its mute state changes, including changes made on the Mac itself.
    func startObserving(_ onChange: @escaping @Sendable () -> Void)
    func stopObserving()
}
