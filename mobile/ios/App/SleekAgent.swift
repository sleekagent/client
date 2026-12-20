import SwiftUI
import NetworkExtension
import UniformTypeIdentifiers

@MainActor final class Session: ObservableObject {
    @Published var profile: Data?
    @Published var message = "Choose your private device profile."
    @Published var busy = false
    @Published var active = false
    private var manager: NETunnelProviderManager?
    private let bundle = "dev.sleekagent.mobile.tunnel"

    func restore() async {
        busy = true
        defer { busy = false }
        do {
            manager = try await NETunnelProviderManager.loadAllFromPreferences().first {
                ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == bundle
            }
            update()
        } catch { message = "Could not load VPN settings." }
    }

    func update() {
        guard let status = manager?.connection.status else { return }
        active = [.connecting,.connected,.reasserting,.disconnecting].contains(status)
        switch status {
        case .connected: message = "Tunnel active · internet unverified"
        case .connecting,.reasserting: message = "Connecting…"
        case .disconnecting: message = "Disconnecting…"
        default: message = "Disconnected"
        }
    }

    func load(_ url: URL) {
        guard !busy && !active else { return }
        profile = nil
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let file = try FileHandle(forReadingFrom: url)
            defer { try? file.close() }
            guard let bytes = try file.read(upToCount:65537), bytes.count <= 65536,
                  let text = String(data:bytes,encoding:.utf8),
                  text.contains("[Interface]"), text.contains("[Peer]") else { throw CocoaError(.fileReadCorruptFile) }
            profile = bytes
            message = "Ready to connect"
        } catch { message = "Choose a single AmneziaWG .conf file." }
    }

    func toggle() async {
        guard !busy else { return }
        if active { manager?.connection.stopVPNTunnel(); return }
        guard let profile else { return }
        busy = true
        defer { busy = false }
        do {
            let next = manager ?? NETunnelProviderManager()
            let settings = NETunnelProviderProtocol()
            settings.providerBundleIdentifier = bundle
            settings.serverAddress = "Sleek Agent"
            settings.includeAllNetworks = true
            next.protocolConfiguration = settings
            next.localizedDescription = "Sleek Agent"
            next.isEnabled = true
            try await next.saveToPreferences()
            try await next.loadFromPreferences()
            manager = next
            guard let tunnel = next.connection as? NETunnelProviderSession else { throw CocoaError(.fileReadUnknown) }
            try tunnel.startVPNTunnel(options:["profile":profile as NSData])
            update()
        } catch { message = "Could not start. Check VPN permission and your profile." }
    }
}

@main struct SleekAgent: App {
    @StateObject private var session = Session()
    @State private var picker = false
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section("AmneziaWG · All apps") {
                        Label(session.message, systemImage: session.active ? "lock.shield" : "network")
                        Button(session.active ? "Disconnect" : "Connect") { Task { await session.toggle() } }
                            .disabled(session.busy || (!session.active && session.profile == nil))
                    }
                    Section {
                        Button("Import device profile") { picker = true }
                        Button("Forget profile",role:.destructive) {
                            session.profile = nil
                            session.message = "Choose your private device profile."
                        }.disabled(session.profile == nil)
                    } footer: {
                        Text("Import one private .conf file with IPv4, IPv6 and DNS. The app keeps the profile in memory for this session. Remove the original from shared storage.")
                    }.disabled(session.busy || session.active)
                }.navigationTitle("Sleek Agent")
                 .task { await session.restore() }
                 .onReceive(NotificationCenter.default.publisher(for:.NEVPNStatusDidChange)) { _ in session.update() }
                 .fileImporter(isPresented:$picker,allowedContentTypes:[.data]) { result in
                    if case .success(let url) = result { session.load(url) }
                 }
            }
        }
    }
}
