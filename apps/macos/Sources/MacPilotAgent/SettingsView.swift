import AgentCore
import AppKit
import BrowserKit
import SecurityKit
import SwiftUI
import SystemKit

/// The macOS Settings window (spec 8.3, Phase 2 sections). Grouped forms with footers that
/// say what each option does; nothing here is reachable from the phone.
struct SettingsView: View {
    @EnvironmentObject var agent: AgentController

    var body: some View {
        TabView {
            GeneralSettings().tabItem { Label("General", systemImage: "gearshape") }
            RemoteAccessSettings().tabItem { Label("Remote Access", systemImage: "cup.and.saucer") }
            PermissionsSettings().tabItem { Label("Permissions", systemImage: "hand.raised") }
            ChromeSettings().tabItem { Label("Chrome", systemImage: "globe") }
            PhonesSettings().tabItem { Label("Phones", systemImage: "iphone") }
        }
        .frame(width: 520)
        .frame(minHeight: 360)
    }
}

private struct GeneralSettings: View {
    @EnvironmentObject var agent: AgentController

    var body: some View {
        Form {
            Section {
                LabeledContent("Status") {
                    HStack(spacing: 6) {
                        Circle().fill(agent.connectionState.color).frame(width: 8, height: 8)
                        Text(agent.transportStatus.label).lineLimit(1)
                    }
                }
                LabeledContent("Web app", value: agent.serverURL)
                Toggle("Start MacPilot at login", isOn: Binding(get: { agent.launchAtLogin }, set: { agent.setLaunchAtLogin($0) }))
            } footer: {
                Text("MacPilot runs in the menu bar. It makes no inbound connections; it connects out to the realtime service only while linked.")
            }
            Section("About") {
                LabeledContent("Version", value: AgentController.agentVersion)
                if !agent.keyKind.isEmpty { LabeledContent("Device key", value: agent.keyKind) }
            }
        }
        .formStyle(.grouped)
    }
}

private struct RemoteAccessSettings: View {
    @EnvironmentObject var agent: AgentController

    private var minBattery: Binding<Int> {
        Binding(get: { agent.keepAwake.minBatteryPercent ?? 0 }, set: { value in
            var s = agent.keepAwake
            s.minBatteryPercent = value == 0 ? nil : value
            agent.setKeepAwake(s)
        })
    }

    var body: some View {
        Form {
            Section {
                Toggle("Remote Access Mode", isOn: Binding(get: { agent.keepAwake.enabled }, set: { agent.setKeepAwake(enabled: $0) }))
                Toggle("Only while connected to power", isOn: Binding(get: { agent.keepAwake.onlyWhileCharging }, set: { on in
                    var s = agent.keepAwake
                    s.onlyWhileCharging = on
                    agent.setKeepAwake(s)
                }))
                Picker("Pause on battery below", selection: minBattery) {
                    Text("Never").tag(0)
                    ForEach([10, 20, 30, 50], id: \.self) { Text("\($0)%").tag($0) }
                }
                LabeledContent("Now", value: agent.keepAwakeActive ? "Keeping this Mac awake" : "Not active")
            } footer: {
                Text("Stops this Mac from sleeping when idle so your phone can reach it. The display can still sleep, and closing the lid still sleeps the Mac. It turns itself off at the time you choose and when the battery drops below the limit.")
            }
            Section {
                Toggle("Pause remote access", isOn: Binding(get: { agent.paused }, set: { agent.setPaused($0) }))
            } footer: {
                Text("While paused, phones still see this Mac's status but every command is rejected on the Mac.")
            }
        }
        .formStyle(.grouped)
    }
}

private struct PermissionsSettings: View {
    @EnvironmentObject var agent: AgentController

    var body: some View {
        Form {
            Section {
                LabeledContent {
                    if agent.accessibilityTrusted {
                        Label("Allowed", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                    } else {
                        HStack {
                            Button("Allow…") { agent.requestAccessibility() }
                            Button("Open System Settings") { agent.openAccessibilitySettings() }
                        }
                    }
                } label: {
                    Text("Accessibility")
                    Text("Lock screen and display brightness")
                }
            } footer: {
                Text("MacPilot uses Accessibility only to send the Lock Screen shortcut and the brightness keys when you ask from your phone. It does not read the screen or other apps. After allowing it, the status updates within a minute.")
            }
            Section {
                LabeledContent("Built-in display", value: agent.builtInDisplay ? "Detected" : "Not detected")
            } footer: {
                Text("Brightness control works on the built-in display only, while the lid is open.")
            }
            Section("No permission needed") {
                LabeledContent("Volume, mute, audio devices", value: "Core Audio")
                LabeledContent("Sleep, display sleep", value: "pmset")
                LabeledContent("Battery, CPU, memory", value: "System statistics")
                LabeledContent("Open, switch and quit apps", value: "NSWorkspace")
            }
        }
        .formStyle(.grouped)
    }
}

private struct PhonesSettings: View {
    @EnvironmentObject var agent: AgentController

    var body: some View {
        Form {
            Section {
                if agent.trusted.isEmpty {
                    Text("No phones paired. Use “Pair a phone…” in the menu bar.").foregroundStyle(.secondary)
                }
                ForEach(agent.trusted) { c in
                    LabeledContent {
                        Button("Remove", role: .destructive) { agent.revoke(c) }
                    } label: {
                        Text(c.name)
                        Text("\(c.fingerprint) · paired \(c.pairedAt.formatted(date: .abbreviated, time: .omitted))")
                            .font(.caption.monospaced())
                    }
                }
            } footer: {
                Text("Removing a phone takes effect on this Mac immediately, even without a network connection.")
            }
        }
        .formStyle(.grouped)
    }
}

private struct ChromeSettings: View {
    @EnvironmentObject var agent: AgentController

    private func check(_ ok: Bool, _ yes: String, _ no: String) -> some View {
        Label(ok ? yes : no, systemImage: ok ? "checkmark.circle.fill" : "circle")
            .foregroundStyle(ok ? Color.green : Color.secondary)
    }

    var body: some View {
        let b = agent.browserStatus
        Form {
            Section {
                LabeledContent("Google Chrome") {
                    check(b.chromeInstalled, b.chromeRunning ? "Running" : "Installed", "Not installed")
                }
                LabeledContent {
                    switch agent.chromeIntegration {
                    case .installed:
                        HStack {
                            check(true, "On", "")
                            Button("Turn Off") { agent.removeChromeIntegration() }
                        }
                    case .needsUpdate, .notInstalled:
                        Button("Turn On") { agent.installChromeIntegration() }
                            .disabled(!b.chromeInstalled)
                    }
                } label: {
                    Text("Chrome integration")
                    Text("Lets the MacPilot extension talk to this app")
                }
                LabeledContent("MacPilot extension") {
                    check(b.extensionConnected,
                          "Connected" + (b.extensionVersion.map { " · v\($0)" } ?? ""),
                          b.chromeRunning ? "Not connected" : "Chrome is not running")
                }
            } footer: {
                Text("Controls YouTube Music and Chrome tabs from your phone. The extension runs only on music.youtube.com, where it reads the player, search results and queue. For the phone's tab list it reads open tabs' titles and site names, never incognito tabs. It does not read other pages' content, your history or cookies. Commands from the phone are checked by this app first.")
            }
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text("1. Turn on Chrome integration above.")
                    Text("2. Open chrome://extensions and turn on Developer mode (top right).")
                    Text("3. Click Load unpacked and choose the MacPilot ChromeExtension folder.")
                    HStack {
                        Button("Show Extension Folder") { agent.revealExtensionFolder() }
                            .disabled(!agent.bundledExtensionAvailable)
                        Button("Open Chrome Extensions") { agent.openChromeExtensionsPage() }
                            .disabled(!b.chromeInstalled)
                    }
                    if !agent.bundledExtensionAvailable {
                        Text("This build does not include the extension.").font(.caption).foregroundStyle(.secondary)
                    }
                }
                .font(.callout)
            } header: {
                Text("Install the extension")
            } footer: {
                Text("After an update, click Show Extension Folder again, then the reload button on the extension in chrome://extensions.")
            }
        }
        .formStyle(.grouped)
    }
}
