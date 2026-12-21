import AgentCore
import Foundation

/// Plain descriptions of schedules and steps for the Settings window (approval shows the real
/// steps a schedule will run).
enum AutomationText {
    static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    static func trigger(_ t: ScheduleTrigger) -> String {
        switch t.kind {
        case .time:
            let at = t.at ?? "?"
            if let date = t.date { return "On \(date) at \(at)" }
            let days = (t.days ?? []).sorted()
            if days.isEmpty || days.count == 7 { return "Every day at \(at)" }
            if days == [1, 2, 3, 4, 5] { return "Weekdays at \(at)" }
            if days == [0, 6] { return "Weekends at \(at)" }
            return days.map { weekdays[$0] }.joined(separator: ", ") + " at \(at)"
        case .battery: return "When battery drops below \(t.batteryBelow ?? 0)%"
        case .charging: return t.charging == true ? "When charging starts" : "When unplugged"
        case .appLaunched: return "When \(t.bundleId ?? "an app") opens"
        case .appQuit: return "When \(t.bundleId ?? "an app") quits"
        case .wake: return "When the Mac wakes"
        }
    }

    static func step(_ s: SceneStep) -> String {
        let p = s.payload
        func int(_ k: String) -> Int { Int(p[k]?.safeIntegerValue ?? 0) }
        switch s.type {
        case "audio.output.setVolume": return "Set volume to \(int("volume"))%"
        case "audio.output.mute": return "Mute sound"
        case "audio.output.unmute": return "Unmute sound"
        case "audio.output.selectDevice": return "Switch sound output"
        case "audio.output.saveVolume": return "Remember the volume"
        case "audio.output.restoreVolume": return "Restore the remembered volume"
        case "system.setAppearance": return p["mode"]?.stringValue == "dark" ? "Turn on Dark Mode" : "Turn on Light Mode"
        case "audio.input.setVolume": return "Set microphone to \(int("volume"))%"
        case "audio.input.mute": return "Mute microphone"
        case "audio.input.unmute": return "Unmute microphone"
        case "audio.input.selectDevice": return "Switch microphone"
        case "media.play": return "Play music"
        case "media.pause": return "Pause music"
        case "media.toggle": return "Play or pause music"
        case "media.next": return "Next track"
        case "media.previous": return "Previous track"
        case "media.openPlayer": return "Open YouTube Music"
        case "display.adjustBrightness": return p["direction"]?.stringValue == "up" ? "Brightness up" : "Brightness down"
        case "display.sleep": return "Turn the display off"
        case "display.wake": return "Turn the screen on"
        case "system.lock": return "Lock the screen"
        case "system.keepAwake": return p["enabled"]?.boolValue == true ? "Turn on Remote Access Mode" : "Turn off Remote Access Mode"
        case "system.sleep": return "Put the Mac to sleep"
        case "system.openURL": return "Open \(URL(string: p["url"]?.stringValue ?? "")?.host ?? "a link")"
        case "apps.launch": return "Open \(p["bundleId"]?.stringValue ?? "an app")"
        case "apps.activate": return "Switch to \(p["bundleId"]?.stringValue ?? "an app")"
        case "apps.quit": return "Quit \(p["bundleId"]?.stringValue ?? "an app")"
        case "automation.wait": return "Wait \(int("seconds")) s"
        default: return s.type
        }
    }
}
