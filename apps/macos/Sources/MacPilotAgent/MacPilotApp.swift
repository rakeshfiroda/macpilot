import AppKit
import SwiftUI

@main
struct MacPilotApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        MenuBarExtra {
            MenuContent().environmentObject(appDelegate.agent).environmentObject(appDelegate.updater)
        } label: {
            MenuLabel(agent: appDelegate.agent)
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsView().environmentObject(appDelegate.agent).environmentObject(appDelegate.updater)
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
    let updater = AppUpdater()

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Menu bar only, also when run as a bare binary during development.
        NSApp.setActivationPolicy(.accessory)
        agent.start()
        updater.start()
    }

    /// Quitting: release Remote Access Mode and leave presence first, so phones show the Mac as
    /// offline at once instead of after the connection times out. Waits at most a second.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard agent.prepareToQuit() else { return .terminateNow }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
}
