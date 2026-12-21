import AgentCore
import AppKit
import AudioKit
import CoreImage.CIFilterBuiltins
import SwiftUI
import SecurityKit
import SystemKit
import TransportKit

/// The menu bar window. Native controls, semantic colors, one card per concern. Motion is
/// short and only on state changes the user caused or needs to notice.
struct MenuContent: View {
    @EnvironmentObject var agent: AgentController
    @EnvironmentObject var updater: AppUpdater
    @Environment(\.openSettings) private var openSettings

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            ForEach(agent.otherCopies) { copy in
                Card { otherCopyWarning(copy) }
            }
            switch agent.link {
            case .unlinked: Card { unlinked }
            case .linking(let code, let url, let fingerprint): Card { linking(code: code, url: url, fingerprint: fingerprint) }
            case .linked: linked
            }
            if let error = agent.lastError {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.caption)
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(.opacity)
            }
            UpdateCard()
            footer
        }
        .padding(12)
        .frame(width: 340)
        .animation(.snappy(duration: 0.22), value: agent.link)
        .animation(.snappy(duration: 0.22), value: agent.pairing)
        .animation(.easeOut(duration: 0.18), value: agent.lastError)
        .animation(.snappy(duration: 0.22), value: agent.otherCopies)
        .animation(.easeOut(duration: 0.18), value: agent.accessibilityTrusted)
        .animation(.snappy(duration: 0.22), value: updater.phase.manifest)
        .onAppear { updater.checkIfStale() }
    }

    // MARK: - Another copy running

    private func otherCopyWarning(_ copy: OtherCopy) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Another copy of MacPilot is running", systemImage: "exclamationmark.triangle.fill")
                .font(.callout.weight(.semibold))
                .foregroundStyle(.orange)
            Text("It may be an old version that still starts at login: \(copy.displayPath()). Quit it, then move that copy to the Trash and remove it from Login Items.")
                .font(.caption)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Quit It") { agent.quitOtherCopy(copy) }.controlSize(.small)
                Button("Show in Finder") { agent.showOtherCopy(copy) }.controlSize(.small)
            }
        }
    }

    // MARK: - Header

    private var header: some View {
        HStack(spacing: 10) {
            StatusGlyph(state: connectionState)
            VStack(alignment: .leading, spacing: 1) {
                Text(Host.current().localizedName ?? "This Mac").font(.headline).lineLimit(1)
                Text(statusText)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                    .contentTransition(.opacity)
            }
            Spacer(minLength: 0)
            if case .linked = agent.link, let battery = agent.battery {
                BatteryBadge(battery: battery)
            }
        }
        .padding(.horizontal, 4)
    }

    private var connectionState: ConnectionState { agent.connectionState }

    private var statusText: String {
        if agent.emergencyStopped { return "Disconnected by emergency stop" }
        guard case .linked = agent.link else { return "Not linked to an account" }
        if agent.paused { return "Remote access paused" }
        return agent.transportStatus.label
    }

    // MARK: - Unlinked

    private var unlinked: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Link this Mac").font(.subheadline.weight(.semibold))
            Text("Enter your MacPilot web app address, then confirm the code on your phone.")
                .font(.caption).foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            TextField("https://your-app.vercel.app", text: $agent.serverURL)
                .textFieldStyle(.roundedBorder)
                .onSubmit { agent.startLinking() }
            Button { agent.startLinking() } label: {
                Text("Link to my account").frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
        }
    }

    private func linking(code: String, url: String, fingerprint: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("On your phone, scan the code or open the link, sign in, and enter:")
                .font(.callout).fixedSize(horizontal: false, vertical: true)
            CodeBlock(code: code)
            HStack(alignment: .bottom) {
                QRCodeView(text: url).frame(width: 120, height: 120)
                Spacer()
                VStack(alignment: .trailing, spacing: 6) {
                    Text("Mac key").font(.caption2).foregroundStyle(.secondary)
                    Text(fingerprint).font(.caption.monospaced())
                    Button("Cancel") { agent.cancelLinking() }
                }
            }
        }
    }

    // MARK: - Linked

    @ViewBuilder private var linked: some View {
        if !agent.accessibilityTrusted {
            AccessibilityBanner(request: agent.requestAccessibility, open: agent.openAccessibilitySettings)
                .transition(.move(edge: .top).combined(with: .opacity))
        }
        let waiting = agent.scheduleRows.filter { $0.needsApproval && $0.enabled }.count
        if waiting > 0 {
            Button {
                NSApp.activate(ignoringOtherApps: true)
                openSettings()
            } label: {
                Label(waiting == 1 ? "1 schedule needs your approval" : "\(waiting) schedules need your approval",
                      systemImage: "checkmark.shield")
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.borderless)
            .padding(.horizontal, 4)
            .transition(.opacity)
        }
        Card { audioRow }
        Card { remoteAccessMode }
        pairingCard
        Card { safety }
        if let action = agent.lastAction {
            RecentActionRow(action: action)
                .padding(.horizontal, 4)
                .transition(.opacity)
        }
    }

    private var audioRow: some View {
        HStack(spacing: 10) {
            Image(systemName: speakerSymbol)
                .font(.body)
                .frame(width: 22)
                .foregroundStyle(agent.audio.muted == true ? .secondary : .primary)
                .contentTransition(.symbolEffect(.replace))
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(agent.audio.deviceName ?? "No output device").font(.callout).lineLimit(1)
                    Spacer()
                    Text(agent.audio.muted == true ? "Muted" : agent.audio.volume.map { "\($0)%" } ?? "–")
                        .font(.callout.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .contentTransition(.numericText())
                }
                ProgressView(value: Double(agent.audio.volume ?? 0), total: 100)
                    .progressViewStyle(.linear)
                    .tint(agent.audio.muted == true ? .gray : .accentColor)
                    .animation(.easeOut(duration: 0.15), value: agent.audio.volume)
            }
        }
    }

    private var speakerSymbol: String {
        guard agent.audio.muted != true, let v = agent.audio.volume else { return "speaker.slash.fill" }
        switch v {
        case 0: return "speaker.fill"
        case ..<34: return "speaker.wave.1.fill"
        case ..<67: return "speaker.wave.2.fill"
        default: return "speaker.wave.3.fill"
        }
    }

    private var remoteAccessMode: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Image(systemName: agent.keepAwakeActive ? "cup.and.saucer.fill" : "cup.and.saucer")
                    .frame(width: 22)
                    .foregroundStyle(agent.keepAwakeActive ? Color.accentColor : .secondary)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Remote Access Mode").font(.callout)
                    Text(keepAwakeDetail).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
                Spacer()
                Toggle("", isOn: Binding(get: { agent.keepAwake.enabled }, set: { agent.setKeepAwake(enabled: $0) }))
                    .toggleStyle(.switch).controlSize(.small).labelsHidden()
            }
            if agent.keepAwake.enabled {
                HStack(spacing: 6) {
                    Spacer().frame(width: 32)
                    ForEach(KeepAwakeDuration.all) { item in
                        Button(item.label) { agent.setKeepAwake(enabled: true, minutes: item.minutes) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                    }
                }
                .transition(.opacity)
            }
        }
        .animation(.snappy(duration: 0.2), value: agent.keepAwake.enabled)
    }

    private var keepAwakeDetail: String {
        let s = agent.keepAwake
        guard s.enabled else { return "Mac may sleep when idle" }
        if !agent.keepAwakeActive {
            if s.onlyWhileCharging, agent.battery?.pluggedIn == false { return "Waiting for power adapter" }
            if let min = s.minBatteryPercent, let b = agent.battery, !b.pluggedIn, b.percent < min {
                return "Paused: battery below \(min)%"
            }
            if agent.paused { return "Off while remote access is paused" }
            return "Not active"
        }
        if let until = s.until {
            let date = Date(timeIntervalSince1970: TimeInterval(until) / 1000)
            return "Staying awake until \(date.formatted(date: .omitted, time: .shortened))"
        }
        return "Staying awake until turned off"
    }

    @ViewBuilder private var pairingCard: some View {
        switch agent.pairing {
        case .idle:
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Phones").font(.subheadline.weight(.semibold))
                        Spacer()
                        Button("Pair a phone…") { agent.startPairing() }.controlSize(.small)
                    }
                    if agent.trusted.isEmpty {
                        Text("No phones paired yet.").font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(agent.trusted) { c in
                        HStack(spacing: 10) {
                            Image(systemName: "iphone").frame(width: 22).foregroundStyle(.secondary)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(c.name).font(.callout).lineLimit(1)
                                Text(c.fingerprint).font(.caption2.monospaced()).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button("Remove", role: .destructive) { agent.revoke(c) }.controlSize(.small)
                        }
                    }
                }
            }
        case .waiting(let code, let url):
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Pair a phone").font(.subheadline.weight(.semibold))
                    Text("Scan with your phone, or enter the code on the Pair page:")
                        .font(.caption).foregroundStyle(.secondary)
                    CodeBlock(code: code)
                    HStack(alignment: .bottom) {
                        QRCodeView(text: url).frame(width: 120, height: 120)
                        Spacer()
                        Button("Cancel") { agent.cancelPairing() }
                    }
                }
            }
            .transition(.opacity)
        case .claimed(_, let name, let fingerprint):
            Card(highlight: true) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Allow “\(name)” to control this Mac?").font(.callout.weight(.semibold))
                    Text("Check that your phone shows the same code:").font(.caption).foregroundStyle(.secondary)
                    CodeBlock(code: fingerprint)
                    HStack {
                        Button("Reject") { agent.resolvePairing(approve: false) }
                        Spacer()
                        Button("Approve") { agent.resolvePairing(approve: true) }
                            .buttonStyle(.borderedProminent)
                            .keyboardShortcut(.defaultAction)
                    }
                }
            }
            .transition(.opacity)
        }
    }

    private var safety: some View {
        VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: Binding(get: { agent.paused }, set: { agent.setPaused($0) })) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Pause remote access").font(.callout)
                    Text("Phones can see this Mac but not control it.").font(.caption).foregroundStyle(.secondary)
                }
            }
            .toggleStyle(.switch)
            .controlSize(.small)
            if agent.emergencyStopped {
                Button { agent.reconnect() } label: {
                    Label("Reconnect", systemImage: "arrow.clockwise").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
            } else {
                Button(role: .destructive) { agent.emergencyDisconnect() } label: {
                    Label("Emergency disconnect", systemImage: "bolt.horizontal.circle").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .tint(.red)
            }
        }
    }

    // MARK: - Footer

    private var footer: some View {
        HStack(spacing: 4) {
            Button("Dashboard") { agent.openDashboard() }
            Button("Settings…") {
                NSApp.activate(ignoringOtherApps: true)
                openSettings()
            }
            .keyboardShortcut(",")
            Spacer()
            Button("Quit") { NSApp.terminate(nil) }.keyboardShortcut("q")
        }
        .buttonStyle(.borderless)
        .font(.callout)
        .padding(.horizontal, 4)
        .padding(.top, 2)
    }
}

// MARK: - Building blocks

extension AgentController {
    var connectionState: ConnectionState {
        if emergencyStopped { return .stopped }
        guard case .linked = link else { return .unlinked }
        if paused { return .paused }
        switch transportStatus {
        case .connected: return .connected
        case .connecting, .disconnected: return .connecting
        case .offline, .failed: return .offline
        }
    }

}

struct KeepAwakeDuration: Identifiable {
    let minutes: Int?
    let label: String
    var id: String { label }
    static let all = [KeepAwakeDuration(minutes: 60, label: "1 h"), KeepAwakeDuration(minutes: 240, label: "4 h"),
                      KeepAwakeDuration(minutes: nil, label: "Until off")]
}

enum ConnectionState: Equatable {
    case unlinked, connecting, connected, paused, offline, stopped

    var color: Color {
        switch self {
        case .connected: return .green
        case .connecting: return .yellow
        case .paused, .stopped: return .orange
        case .offline: return .red
        case .unlinked: return .gray
        }
    }

    /// Menu bar symbol: disconnected / connected / paused / emergency stopped.
    var menuBarSymbol: String {
        switch self {
        case .connected: return "dot.radiowaves.left.and.right"
        case .connecting: return "antenna.radiowaves.left.and.right"
        case .paused: return "pause.circle"
        case .stopped: return "bolt.horizontal.circle"
        case .offline, .unlinked: return "antenna.radiowaves.left.and.right.slash"
        }
    }
}

struct StatusGlyph: View {
    let state: ConnectionState
    @State private var pulse = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Circle().fill(state.color.opacity(0.18)).frame(width: 30, height: 30)
                .scaleEffect(pulse && state == .connecting && !reduceMotion ? 1.15 : 1)
            Image(systemName: state.menuBarSymbol)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(state.color)
                .contentTransition(.symbolEffect(.replace))
        }
        .animation(.easeOut(duration: 0.2), value: state)
        .onAppear {
            withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { pulse = true }
        }
        .accessibilityHidden(true)
    }
}

struct Card<Content: View>: View {
    var highlight = false
    @ViewBuilder var content: Content

    var body: some View {
        content
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(highlight ? Color.accentColor.opacity(0.6) : Color.primary.opacity(0.06))
            }
    }
}

struct CodeBlock: View {
    let code: String

    var body: some View {
        Text(code)
            .font(.system(.title3, design: .monospaced).weight(.semibold))
            .textSelection(.enabled)
            .padding(.vertical, 6).padding(.horizontal, 10)
            .frame(maxWidth: .infinity)
            .background(.background.opacity(0.6), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}

struct BatteryBadge: View {
    let battery: BatteryStatus

    var body: some View {
        HStack(spacing: 4) {
            Text("\(battery.percent)%").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            Image(systemName: symbol)
                .foregroundStyle(battery.percent <= 10 && !battery.pluggedIn ? .red : .secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Battery \(battery.percent) percent\(battery.charging ? ", charging" : "")")
    }

    private var symbol: String {
        if battery.charging { return "battery.100percent.bolt" }
        switch battery.percent {
        case ..<13: return "battery.0percent"
        case ..<38: return "battery.25percent"
        case ..<63: return "battery.50percent"
        case ..<88: return "battery.75percent"
        default: return "battery.100percent"
        }
    }
}

struct AccessibilityBanner: View {
    let request: () -> Void
    let open: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Lock and brightness need Accessibility", systemImage: "hand.raised.fill")
                .font(.callout.weight(.semibold))
            Text("Allow MacPilot in System Settings › Privacy & Security › Accessibility. Everything else works without it.")
                .font(.caption).foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Allow…", action: request).buttonStyle(.borderedProminent).controlSize(.small)
                Button("Open Settings", action: open).controlSize(.small)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}

struct RecentActionRow: View {
    let action: LastAction

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: action.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                .foregroundStyle(action.ok ? .green : .red)
            Text("Last remote action: \(Self.label(action.type))").lineLimit(1)
            Spacer()
            Text(Date(timeIntervalSince1970: TimeInterval(action.at) / 1000), style: .relative)
                .foregroundStyle(.secondary)
        }
        .font(.caption)
    }

    static func label(_ type: String) -> String {
        switch type {
        case "audio.output.setVolume": return "volume"
        case "audio.output.mute", "audio.output.unmute": return "mute"
        case "audio.output.selectDevice": return "output device"
        case "audio.input.setVolume": return "mic level"
        case "audio.input.mute", "audio.input.unmute": return "mic mute"
        case "audio.input.selectDevice": return "microphone"
        case "system.sleep": return "sleep"
        case "system.lock": return "lock screen"
        case "system.keepAwake": return "Remote Access Mode"
        case "display.sleep": return "display sleep"
        case "display.wake": return "screen on"
        case "display.adjustBrightness": return "brightness"
        case "apps.launch": return "open app"
        case "apps.activate": return "switch app"
        case "apps.quit": return "quit app"
        case "apps.forceQuit": return "force quit app"
        default: return type
        }
    }
}

struct QRCodeView: View {
    let text: String

    var body: some View {
        if let image = Self.render(text) {
            Image(nsImage: image).interpolation(.none).resizable().scaledToFit()
        } else {
            Text(text).font(.caption)
        }
    }

    static func render(_ text: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)) else { return nil }
        let rep = NSCIImageRep(ciImage: output)
        let image = NSImage(size: rep.size)
        image.addRepresentation(rep)
        return image
    }
}
