import AudioToolbox
import CoreAudio
import Foundation

/// Default output and input devices through public Core Audio APIs only.
///
/// Volume uses the virtual main volume (kAudioHardwareServiceDeviceProperty_VirtualMainVolume),
/// which is what the menu bar volume control uses; if a device does not expose it, the main
/// element or per-channel volume scalars are used instead. Input "volume" is the device's input
/// gain; input mute is the device's own mute control where it has one. Neither is presented as a
/// guaranteed privacy mute, and no audio is ever captured.
public final class CoreAudioSystem: AudioSystem, @unchecked Sendable {
    private let queue = DispatchQueue(label: "dev.macpilot.audio")
    private var onChange: (@Sendable () -> Void)?
    private var systemListener: AudioObjectPropertyListenerBlock?
    /// Device listeners per scope: (device, block).
    private var deviceListeners: [AudioScope: (AudioObjectID, AudioObjectPropertyListenerBlock)] = [:]

    public init() {}

    // MARK: - Addresses

    private static func address(_ selector: AudioObjectPropertySelector,
                                scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal,
                                element: AudioObjectPropertyElement = kAudioObjectPropertyElementMain) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: element)
    }

    private static func caScope(_ scope: AudioScope) -> AudioObjectPropertyScope {
        scope == .output ? kAudioDevicePropertyScopeOutput : kAudioDevicePropertyScopeInput
    }

    private static func defaultDeviceAddress(_ scope: AudioScope) -> AudioObjectPropertyAddress {
        address(scope == .output ? kAudioHardwarePropertyDefaultOutputDevice : kAudioHardwarePropertyDefaultInputDevice)
    }

    private static let deviceList = address(kAudioHardwarePropertyDevices)
    private static let name = address(kAudioObjectPropertyName)
    private static let uid = address(kAudioDevicePropertyDeviceUID)
    private static let hidden = address(kAudioDevicePropertyIsHidden)
    private static func mainVolume(_ s: AudioScope) -> AudioObjectPropertyAddress {
        address(kAudioHardwareServiceDeviceProperty_VirtualMainVolume, scope: caScope(s))
    }
    private static func mute(_ s: AudioScope) -> AudioObjectPropertyAddress { address(kAudioDevicePropertyMute, scope: caScope(s)) }
    private static func streams(_ s: AudioScope) -> AudioObjectPropertyAddress { address(kAudioDevicePropertyStreams, scope: caScope(s)) }
    /// Element 0 is the device's main volume control; 1 and 2 are the first two channels.
    private static func scalarVolume(_ s: AudioScope, _ element: UInt32) -> AudioObjectPropertyAddress {
        address(kAudioDevicePropertyVolumeScalar, scope: caScope(s), element: element)
    }

    // MARK: - Low-level reads

    private func has(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Bool {
        var addr = address
        return AudioObjectHasProperty(object, &addr)
    }

    private func settable(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress) -> Bool {
        var addr = address
        var isSettable: DarwinBoolean = false
        guard AudioObjectHasProperty(object, &addr),
              AudioObjectIsPropertySettable(object, &addr, &isSettable) == noErr else { return false }
        return isSettable.boolValue
    }

    private func read<T>(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress, _ initial: T) -> T? {
        guard has(object, address) else { return nil }
        var addr = address
        var value = initial
        var size = UInt32(MemoryLayout<T>.size)
        guard AudioObjectGetPropertyData(object, &addr, 0, nil, &size, &value) == noErr else { return nil }
        return value
    }

    private func readString(_ object: AudioObjectID, _ address: AudioObjectPropertyAddress) -> String? {
        guard has(object, address) else { return nil }
        var addr = address
        var value: Unmanaged<CFString>?
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let status = withUnsafeMutablePointer(to: &value) { ptr in
            AudioObjectGetPropertyData(object, &addr, 0, nil, &size, ptr)
        }
        guard status == noErr, let s = value?.takeRetainedValue() else { return nil }
        return s as String
    }

    private func defaultDevice(_ scope: AudioScope) -> AudioObjectID? {
        guard let id = read(AudioObjectID(kAudioObjectSystemObject), Self.defaultDeviceAddress(scope), AudioObjectID(kAudioObjectUnknown)),
              id != kAudioObjectUnknown else { return nil }
        return id
    }

    private func allDevices() -> [AudioObjectID] {
        var addr = Self.deviceList
        var size: UInt32 = 0
        let system = AudioObjectID(kAudioObjectSystemObject)
        guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr else { return [] }
        return ids
    }

    private func hasStreams(_ device: AudioObjectID, _ scope: AudioScope) -> Bool {
        var addr = Self.streams(scope)
        var size: UInt32 = 0
        return AudioObjectGetPropertyDataSize(device, &addr, 0, nil, &size) == noErr && size > 0
    }

    /// Readable volume addresses in order of preference.
    private func volumeAddresses(_ device: AudioObjectID, _ scope: AudioScope) -> [AudioObjectPropertyAddress] {
        if has(device, Self.mainVolume(scope)) { return [Self.mainVolume(scope)] }
        if has(device, Self.scalarVolume(scope, 0)) { return [Self.scalarVolume(scope, 0)] }
        return [1, 2].map { Self.scalarVolume(scope, $0) }.filter { has(device, $0) }
    }

    private static func percent(_ scalar: Float32) -> Int {
        max(0, min(100, Int((scalar * 100).rounded())))
    }

    private static func clean(_ name: String?) -> String? { name.map { String($0.prefix(128)) } }

    // MARK: - AudioSystem reads

    public func status(_ scope: AudioScope) -> AudioEndpointStatus {
        guard let device = defaultDevice(scope) else { return .noDevice }
        let addresses = volumeAddresses(device, scope)
        let values = addresses.compactMap { read(device, $0, Float32(0)) }
        let volume = values.isEmpty ? nil : Self.percent(values.reduce(0, +) / Float32(values.count))
        return AudioEndpointStatus(
            deviceId: readString(device, Self.uid).map { String($0.prefix(256)) },
            deviceName: Self.clean(readString(device, Self.name)),
            volume: volume,
            muted: read(device, Self.mute(scope), UInt32(0)).map { $0 != 0 },
            volumeSettable: addresses.contains { settable(device, $0) },
            muteSettable: settable(device, Self.mute(scope)))
    }

    public func devices(_ scope: AudioScope) -> [AudioDevice] {
        allDevices().compactMap { id in
            guard hasStreams(id, scope), read(id, Self.hidden, UInt32(0)) != 1,
                  let uid = readString(id, Self.uid), let name = readString(id, Self.name) else { return nil }
            return AudioDevice(id: String(uid.prefix(256)), name: String(name.prefix(128)))
        }
        .prefix(32)
        .map { $0 }
    }

    // MARK: - Writes

    public func setVolume(_ percent: Int, scope: AudioScope) throws {
        guard let device = defaultDevice(scope) else { throw scope == .output ? AudioError.noOutputDevice : AudioError.noInputDevice }
        var value = Float32(max(0, min(100, percent))) / 100
        let targets = volumeAddresses(device, scope).filter { settable(device, $0) }
        guard !targets.isEmpty else { throw AudioError.volumeNotSettable }
        for target in targets {
            var addr = target
            let status = AudioObjectSetPropertyData(device, &addr, 0, nil, UInt32(MemoryLayout<Float32>.size), &value)
            guard status == noErr else { throw AudioError.coreAudio(status) }
        }
    }

    public func setMuted(_ muted: Bool, scope: AudioScope) throws {
        guard let device = defaultDevice(scope) else { throw scope == .output ? AudioError.noOutputDevice : AudioError.noInputDevice }
        guard settable(device, Self.mute(scope)) else { throw AudioError.muteNotSettable }
        var addr = Self.mute(scope)
        var value: UInt32 = muted ? 1 : 0
        let status = AudioObjectSetPropertyData(device, &addr, 0, nil, UInt32(MemoryLayout<UInt32>.size), &value)
        guard status == noErr else { throw AudioError.coreAudio(status) }
    }

    public func setDefaultDevice(_ uid: String, scope: AudioScope) throws {
        guard var target = allDevices().first(where: { hasStreams($0, scope) && readString($0, Self.uid) == uid }) else {
            throw AudioError.unknownDevice
        }
        var addr = Self.defaultDeviceAddress(scope)
        let status = AudioObjectSetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil,
                                                UInt32(MemoryLayout<AudioObjectID>.size), &target)
        guard status == noErr else { throw AudioError.coreAudio(status) }
    }

    // MARK: - Listeners

    private static let systemAddresses = [defaultDeviceAddress(.output), defaultDeviceAddress(.input), deviceList]

    public func startObserving(_ onChange: @escaping @Sendable () -> Void) {
        queue.sync {
            self.onChange = onChange
            guard systemListener == nil else { return }
            let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
                self?.rebindDeviceListeners()
                self?.onChange?()
            }
            let system = AudioObjectID(kAudioObjectSystemObject)
            for address in Self.systemAddresses {
                var addr = address
                AudioObjectAddPropertyListenerBlock(system, &addr, queue, block)
            }
            systemListener = block
            rebindDeviceListeners()
        }
    }

    public func stopObserving() {
        queue.sync {
            for scope in AudioScope.allCases { unbind(scope) }
            if let block = systemListener {
                let system = AudioObjectID(kAudioObjectSystemObject)
                for address in Self.systemAddresses {
                    var addr = address
                    AudioObjectRemovePropertyListenerBlock(system, &addr, queue, block)
                }
                systemListener = nil
            }
            onChange = nil
        }
    }

    private func deviceAddresses(_ scope: AudioScope) -> [AudioObjectPropertyAddress] {
        [Self.mainVolume(scope), Self.mute(scope)] + [0, 1, 2].map { Self.scalarVolume(scope, $0) }
    }

    /// Must be called on `queue`.
    private func rebindDeviceListeners() {
        for scope in AudioScope.allCases {
            unbind(scope)
            guard let device = defaultDevice(scope) else { continue }
            let block: AudioObjectPropertyListenerBlock = { [weak self] _, _ in self?.onChange?() }
            for address in deviceAddresses(scope) where has(device, address) {
                var addr = address
                AudioObjectAddPropertyListenerBlock(device, &addr, queue, block)
            }
            deviceListeners[scope] = (device, block)
        }
    }

    private func unbind(_ scope: AudioScope) {
        guard let (device, block) = deviceListeners[scope] else { return }
        for address in deviceAddresses(scope) where has(device, address) {
            var addr = address
            AudioObjectRemovePropertyListenerBlock(device, &addr, queue, block)
        }
        deviceListeners[scope] = nil
    }
}
