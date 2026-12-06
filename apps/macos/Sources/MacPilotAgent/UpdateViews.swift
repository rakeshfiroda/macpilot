import SwiftUI
import UpdateKit

/// Menu card shown only when there is something to do: a newer build, an update in progress, or
/// an update that failed (with the reason and a retry).
struct UpdateCard: View {
    @EnvironmentObject var updater: AppUpdater

    var body: some View {
        if let manifest = updater.phase.manifest {
            Card(highlight: true) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: "arrow.down.circle.fill")
                            .foregroundStyle(.tint)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("MacPilot update").font(.headline)
                            Text("Build \(manifest.build) · \(manifest.shortCommit)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                        Spacer(minLength: 0)
                    }
                    UpdateAction()
                }
            }
            .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
        }
    }
}

/// The button, or the step in progress, or the error with a retry. Shared by the menu and Settings.
struct UpdateAction: View {
    @EnvironmentObject var updater: AppUpdater

    var body: some View {
        Group {
            switch updater.phase {
            case .available:
                VStack(alignment: .leading, spacing: 6) {
                    Button {
                        updater.install()
                    } label: {
                        Label("Update and Restart", systemImage: "arrow.triangle.2.circlepath")
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    if updater.nextUpdateResetsPermissions {
                        Text("This first update switches MacPilot to your certificate: macOS asks for Keychain and Accessibility access once more.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            case .downloading: progress("Downloading…")
            case .verifying: progress("Checking the download…")
            case .signing: progress("Signing with “\(updater.signingIdentity)”…")
            case .restarting: progress("Restarting MacPilot…")
            case .failed(let message, let manifest):
                VStack(alignment: .leading, spacing: 6) {
                    Label(message, systemImage: "exclamationmark.triangle.fill")
                        .font(.caption)
                        .foregroundStyle(.red)
                        .fixedSize(horizontal: false, vertical: true)
                    Button(manifest == nil ? "Check Again" : "Try Again") {
                        if manifest == nil { Task { await updater.check() } } else { updater.install() }
                    }
                    .controlSize(.small)
                }
            default:
                EmptyView()
            }
        }
        .animation(.easeOut(duration: 0.18), value: updater.phase)
    }

    private func progress(_ text: String) -> some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(text).font(.callout).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
        .transition(.opacity)
    }
}

/// Settings › General › Updates.
struct UpdateSettingsSection: View {
    @EnvironmentObject var updater: AppUpdater

    var body: some View {
        Section {
            LabeledContent("Installed", value: updater.installedLabel)
            LabeledContent("Latest") {
                HStack(spacing: 8) {
                    status
                    Button("Check Now") { Task { await updater.check() } }
                        .controlSize(.small)
                        .disabled(updater.phase.isBusy || !updater.isConfigured)
                }
            }
            if updater.phase.manifest != nil || updater.phase.isFailed {
                UpdateAction()
            }
            Toggle("Check for updates automatically", isOn: $updater.autoCheck)
            TextField("Signing certificate", text: $updater.signingIdentity)
                .disabled(updater.phase.isBusy)
        } header: {
            Text("Updates")
        } footer: {
            Text("Updates come from the newest MacPilot build that passed all checks on GitHub. MacPilot checks the download's SHA-256, signs it with your own certificate (from your login keychain) so macOS keeps its permissions, then restarts. The previous version goes to the Trash. Phones reconnect within a few seconds.")
        }
    }

    @ViewBuilder private var status: some View {
        switch updater.phase {
        case .checking:
            HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Checking…") }
                .foregroundStyle(.secondary)
        case .upToDate:
            Text(checkedText("Up to date")).foregroundStyle(.secondary)
        case .available(let m), .downloading(let m), .verifying(let m), .signing(let m):
            Text("Build \(m.build) · \(m.shortCommit)").foregroundStyle(.tint).monospacedDigit()
        case .failed(_, let m?):
            Text("Build \(m.build) · \(m.shortCommit)").monospacedDigit()
        case .failed(_, nil):
            Text("Couldn't check").foregroundStyle(.secondary)
        case .restarting:
            Text("Installing…").foregroundStyle(.secondary)
        case .idle:
            Text(updater.isConfigured ? "Not checked yet" : "Not available for this build").foregroundStyle(.secondary)
        }
    }

    private func checkedText(_ prefix: String) -> String {
        guard let date = updater.lastChecked else { return prefix }
        let f = RelativeDateTimeFormatter()
        f.unitsStyle = .short
        return "\(prefix) · checked \(f.localizedString(for: date, relativeTo: Date()))"
    }
}
