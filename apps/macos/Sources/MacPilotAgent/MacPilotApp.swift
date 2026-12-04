import AppKit
import SwiftUI

@main
struct MacPilotApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        MenuBarExtra {
            MenuContent().environmentObject(appDelegate.agent)
        } label: {
            MenuLabel(agent: appDelegate.agent)
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsView().environmentObject(appDelegate.agent)
        }
    }
}

struct MenuLabel: View {
    @ObservedObject var agent: AgentController

    var body: some View {
        Image(systemName: agent.connectionState.menuBarSymbol)
            .accessibilityLabel("MacPilot")
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let agent = AgentController()

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Menu bar only, also when run as a bare binary during development.
        NSApp.setActivationPolicy(.accessory)
        agent.start()
    }
}
