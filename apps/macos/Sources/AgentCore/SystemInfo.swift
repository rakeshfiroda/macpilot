import Foundation

public struct SystemInfo: Sendable, Equatable {
    public var name: String
    public var model: String
    public var osVersion: String
    public var architecture: String
    public var agentVersion: String

    public init(name: String, model: String, osVersion: String, architecture: String, agentVersion: String) {
        self.name = name
        self.model = model
        self.osVersion = osVersion
        self.architecture = architecture
        self.agentVersion = agentVersion
    }

    public static func current(agentVersion: String) -> SystemInfo {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        let os = v.patchVersion == 0 ? "\(v.majorVersion).\(v.minorVersion)" : "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
        #if arch(arm64)
        let arch = "arm64"
        #else
        let arch = "x86_64"
        #endif
        let name = Host.current().localizedName ?? ProcessInfo.processInfo.hostName
        return SystemInfo(name: String(name.prefix(128)), model: String(sysctlString("hw.model").prefix(64)),
                          osVersion: String(os.prefix(32)), architecture: arch, agentVersion: String(agentVersion.prefix(32)))
    }

    private static func sysctlString(_ key: String) -> String {
        var size = 0
        guard sysctlbyname(key, nil, &size, nil, 0) == 0, size > 0 else { return "Mac" }
        var buf = [CChar](repeating: 0, count: size)
        guard sysctlbyname(key, &buf, &size, nil, 0) == 0 else { return "Mac" }
        return String(cString: buf)
    }
}
