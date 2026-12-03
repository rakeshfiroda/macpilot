import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

struct MenuContent: View {
    @EnvironmentObject var agent: AgentController

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            Divider()
            switch agent.link {
            case .unlinked: unlinked
            case .linking(let code, let url, let fingerprint): linking(code: code, url: url, fingerprint: fingerprint)
            case .linked: linked
            }
            if let error = agent.lastError {
                Text(error).font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
            }
            Divider()
            footer
        }
        .padding(14)
        .frame(width: 320)
    }

    private var header: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text("MacPilot").font(.headline)
                Text(statusText).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Circle().fill(statusColor).frame(width: 9, height: 9)
        }
    }

    private var statusText: String {
        if agent.emergencyStopped { return "Disconnected (emergency stop)" }
        if case .linked = agent.link {
            return agent.paused ? "Paused · \(agent.transportStatus.label)" : agent.transportStatus.label
        }
        return "Not linked to an account"
    }

    private var statusColor: Color {
        if agent.emergencyStopped || agent.paused { return .orange }
        return agent.transportStatus == .connected ? .green : .gray
    }

    // MARK: - Unlinked

    private var unlinked: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("MacPilot web app address").font(.caption).foregroundStyle(.secondary)
            TextField("https://your-app.vercel.app", text: $agent.serverURL)
                .textFieldStyle(.roundedBorder)
            Button("Link this Mac to my account") { agent.startLinking() }
                .buttonStyle(.borderedProminent)
        }
    }

    private func linking(code: String, url: String, fingerprint: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("On your phone, open the link below or scan the code, sign in, and enter:").font(.callout)
            Text(code).font(.system(.title2, design: .monospaced)).textSelection(.enabled)
            QRCodeView(text: url).frame(width: 140, height: 140)
            Text("Mac key: \(fingerprint)").font(.caption.monospaced()).foregroundStyle(.secondary)
            Button("Cancel") { agent.cancelLinking() }
        }
    }

    // MARK: - Linked

    private var linked: some View {
        VStack(alignment: .leading, spacing: 10) {
            audioRow
            pairingSection
            if !agent.trusted.isEmpty {
                Text("Paired phones").font(.caption).foregroundStyle(.secondary)
                ForEach(agent.trusted) { c in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(c.name)
                            Text(c.fingerprint).font(.caption.monospaced()).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Remove") { agent.revoke(c) }.controlSize(.small)
                    }
                }
            }
            Toggle("Pause remote access", isOn: Binding(get: { agent.paused }, set: { agent.setPaused($0) }))
            if agent.emergencyStopped {
                Button("Reconnect") { agent.reconnect() }
            } else {
                Button("Emergency disconnect", role: .destructive) { agent.emergencyDisconnect() }
            }
        }
    }

    private var audioRow: some View {
        HStack {
            Image(systemName: agent.audio.muted == true ? "speaker.slash.fill" : "speaker.wave.2.fill")
            Text(agent.audio.deviceName ?? "No output device").lineLimit(1)
            Spacer()
            Text(agent.audio.volume.map { "\($0)%" } ?? "–").monospacedDigit()
        }
        .font(.callout)
    }

    @ViewBuilder private var pairingSection: some View {
        switch agent.pairing {
        case .idle:
            Button("Pair a phone…") { agent.startPairing() }
        case .waiting(let code, let url):
            VStack(alignment: .leading, spacing: 6) {
                Text("Scan with your phone, or enter the code on the Pair page:").font(.callout)
                Text(code).font(.system(.title3, design: .monospaced)).textSelection(.enabled)
                QRCodeView(text: url).frame(width: 140, height: 140)
                Button("Cancel") { agent.cancelPairing() }
            }
        case .claimed(_, let name, let fingerprint):
            VStack(alignment: .leading, spacing: 6) {
                Text("Allow “\(name)” to control this Mac?").font(.callout.bold())
                Text("Check that your phone shows the same code:").font(.caption)
                Text(fingerprint).font(.system(.title3, design: .monospaced))
                HStack {
                    Button("Reject") { agent.resolvePairing(approve: false) }
                    Button("Approve") { agent.resolvePairing(approve: true) }.buttonStyle(.borderedProminent)
                }
            }
        }
    }

    // MARK: - Footer

    private var footer: some View {
        VStack(alignment: .leading, spacing: 6) {
            if case .linked = agent.link {
                Toggle("Start at login", isOn: Binding(get: { agent.launchAtLogin }, set: { agent.setLaunchAtLogin($0) }))
            }
            HStack {
                Button("Open dashboard") { agent.openDashboard() }
                if case .linked = agent.link {
                    Button("Unlink") { agent.unlink() }
                }
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }
            }
            if !agent.keyKind.isEmpty {
                Text("Device key: \(agent.keyKind) · v\(AgentController.agentVersion)").font(.caption2).foregroundStyle(.secondary)
            }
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
