import AudioToolbox
import CoreAudio
import Foundation

/// Default-output volume and mute through public Core Audio APIs only.
///
/// Volume uses the virtual main volume (kAudioHardwareServiceDeviceProperty_VirtualMainVolume),
/// which is what the menu bar volume control uses; if a device does not expose it, the
/// per-channel volume scalars are used instead.
public final class CoreAudioSystem: AudioSystem, @unchecked Sendable {
    private let queue = DispatchQueue(label: "dev.macpilot.audio")
    private var onChange: (@Sendable () -> Void)?
    private var observedDevice: AudioObjectID = AudioObjectID(kAudioObjectUnknown)
    private var systemListener: AudioObjectPropertyListenerBlock?
    private var deviceListener: AudioObjectPropertyListenerBlock?

    public init() {}

    // MARK: - Addresses

    private static func address(_ selector: AudioObjectPropertySelector,
                                scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal,
                                element: AudioObjectPropertyElement = kAudioObjectPropertyElementMain) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: element)
    }

    private static let defaultOutput = address(kAudioHardwarePropertyDefaultOutputDevice)
    private static let mainVolume = address(kAudioHardwareServiceDeviceProperty_VirtualMainVolume, scope: kAudioDevicePropertyScopeOutput)
    private static let mute = address(kAudioDevicePropertyMute, scope: kAudioDevicePropertyScopeOutput)
    private static let name = address(kAudioObjectPropertyName)
    private static func channelVolume(_ channel: UInt32) -> AudioObjectPropertyAddress {
        address(kAudioDevicePropertyVolumeScalar, scope: kAudioDevicePropertyScopeOutput, element: channel)
    }

    // MARK: - Reads

    private func defaultOutputDevice() -> AudioObjectID? {
        var addr = Self.defaultOutput
        var id = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &id)
        guard status == noErr, id != kAudioObjectUnknown else { return nil }
        return id
    }

    private func has(_ device: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Bool {
        var addr = address
        return AudioObjectHasProperty(device, &addr)
    }

    private func settable(_ device: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Bool {
        var addr = address
        var isSettable: DarwinBoolean = false
        guard AudioObjectHasProperty(device, &addr),
              AudioObjectIsPropertySettable(device, &addr, &isSettable) == noErr else { return false }
        return isSettable.boolValue
    }

    private func readFloat(_ device: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Float32? {
        guard has(device, address) else { return nil }
        var addr = address
        var value: Float32 = 0
        var size = UInt32(MemoryLayout<Float32>.size)
        guard AudioObjectGetPropertyData(device, &addr, 0, nil, &size, &value) == noErr else { return nil }
        return value
    }

    private func readUInt32(_ device: AudioObjectID, _ address: AudioObjectPropertyAddress) -> UInt32? {
        guard has(device, address) else { return nil }
        var addr = address
        var value: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        guard AudioObjectGetPropertyData(device, &addr, 0, nil, &size, &value) == noErr else { return nil }
        return value
    }

    private func deviceName(_ device: AudioObjectID) -> String? {
        guard has(device, Self.name) else { return nil }
        var addr = Self.name
        var value: Unmanaged<CFString>?
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let status = withUnsafeMutablePointer(to: &value) { ptr in
            AudioObjectGetPropertyData(device, &addr, 0, nil, &size, ptr)
        }
        guard status == noErr, let name = value?.takeRetainedValue() else { return nil }
        return String((name as String).prefix(128))
    }

    private func channelVolumes(_ device: AudioObjectID) -> [Float32] {
        [1, 2].compactMap { readFloat(device, Self.channelVolume($0)) }
    }

    private static func percent(_ scalar: Float32) -> Int {
        max(0, min(100, Int((scalar * 100).rounded())))
    }

    public func outputStatus() -> AudioOutputStatus {
        guard let device = defaultOutputDevice() else { return .noDevice }
        let volume: Int?
        if let main = readFloat(device, Self.mainVolume) {
            volume = Self.percent(main)
        } else {
            let channels = channelVolumes(device)
            volume = channels.isEmpty ? nil : Self.percent(channels.reduce(0, +) / Float32(channels.count))
        }
        let volumeSettable = settable(device, Self.mainVolume)
            || [1, 2].contains { settable(device, Self.channelVolume($0)) }
        return AudioOutputStatus(
            deviceName: deviceName(device),
            volume: volume,
            muted: readUInt32(device, Self.mute).map { $0 != 0 },
            volumeSettable: volumeSettable,
            muteSettable: settable(device, Self.mute))
    }

    // MARK: - Writes

    public func setVolume(_ percent: Int) throws {
        guard let device = defaultOutputDevice() else { throw AudioError.noOutputDevice }
        var value = Float32(max(0, min(100, percent))) / 100
        if settable(device, Self.mainVolume) {
            var addr = Self.mainVolume
            let status = AudioObjectSetPropertyData(device, &addr, 0, nil, UInt32(MemoryLayout<Float32>.size), &value)
            guard status == noErr else { throw AudioError.coreAudio(status) }
            return
        }
        let channels = [UInt32(1), 2].filter { settable(device, Self.channelVolume($0)) }
        guard !channels.isEmpty else { throw AudioError.volumeNotSettable }
        for ch in channels {
            var addr = Self.channelVolume(ch)
            let status = AudioObjectSetPropertyData(device, &addr, 0, nil, UInt32(MemoryLayout<Float32>.size), &value)
            guard status == noErr else { throw AudioError.coreAudio(status) }
        }
    }

    public func setMuted(_ muted: Bool) throws {
        guard let device = defaultOutputDevice() else { throw AudioError.noOutputDevice }
        guard settable(device, Self.mute) else { throw AudioError.muteNotSettable }
        var addr = Self.mute
        var value: UInt32 = muted ? 1 : 0
        let status = AudioObjectSetPropertyData(device, &addr, 0, nil, UInt32(MemoryLayout<UInt32>.size), &value)
        guard status == noErr else { throw AudioError.coreAudio(status) }
    }

    // MARK: - Listeners

    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {
        queue.sync {
            self.onChange = onChange
            guard systemListener == nil else { return }
            let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
                self?.rebindDeviceListener()
                self?.onChange?()
            }
            var addr = Self.defaultOutput
            if AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, queue, block) == noErr {
                systemListener = block
            }
            rebindDeviceListener()
        }
    }

    public func stopObserving() {
        queue.sync {
            unbindDeviceListener()
            if let block = systemListener {
                var addr = Self.defaultOutput
                AudioObjectRemovePropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, queue, block)
                systemListener = nil
            }
            onChange = nil
        }
    }

    /// Device-level addresses we listen to. Must be called on `queue`.
    private static let deviceAddresses: [AudioObjectPropertyAddress] = [mainVolume, mute, channelVolume(1), channelVolume(2)]

    private func rebindDeviceListener() {
        unbindDeviceListener()
        guard let device = defaultOutputDevice() else { return }
        let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in self?.onChange?() }
        for address in Self.deviceAddresses where has(device, address) {
            var addr = address
            AudioObjectAddPropertyListenerBlock(device, &addr, queue, block)
        }
        observedDevice = device
        deviceListener = block
    }

    private func unbindDeviceListener() {
        guard let block = deviceListener, observedDevice != kAudioObjectUnknown else { return }
        for address in Self.deviceAddresses where has(observedDevice, address) {
            var addr = address
            AudioObjectRemovePropertyListenerBlock(observedDevice, &addr, queue, block)
        }
        deviceListener = nil
        observedDevice = AudioObjectID(kAudioObjectUnknown)
    }
}
