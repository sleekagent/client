import SwiftUI
import NetworkExtension
import UniformTypeIdentifiers

@MainActor final class Session: ObservableObject {
    @Published var profile: Data?
    @Published var paired = Managed.paired
    @Published var summary: String?
    @Published var ticket: String?
    func sync(code:String? = nil) async {
        guard !active && !busy else { return }
        busy=true
        defer { busy=false; paired=Managed.paired }
        resetSnapshot()
        profile=nil
        do {
            if let code {
                try await Managed.pair(code)
                message="Paired. Refresh after gateway approval."
            } else {
                profile=try await Managed.refresh()
                message="Gateways updated"
            }
        } catch Managed.Failure.pending {message="Waiting for gateway approval."}
        catch {message="Could not update. Check connectivity or pair again."}
    }
    func forget() {
        do { try Managed.clear();paired=false;backup=false;automatic=true;profile=nil;resetSnapshot();message="Choose your private device profile." }
        catch {message="Could not remove credentials."}
    }
    func send(_ value:String) async {
        do { ticket="Support reference " + (try await Managed.submit(value)) }
        catch { ticket="Report could not be sent." }
    }
    @Published var message = "Choose your private device profile."
    @Published var busy = false
    @Published var active = false
    private var directCountry: String?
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
        case .connected: message = "Tunnel active · internet unverified" + (directCountry.map { " · Direct IPs in " + $0 } ?? "")
        case .connecting,.reasserting: message = "Connecting…"
        case .disconnecting: message = "Disconnecting…"
        default: message = "Disconnected"
        }
    }

    func load(_ url: URL) {
        guard !busy && !active else { return }
        profile = nil
        resetSnapshot()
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
        } catch { last = "Profile rejected"; message = "Choose a single AmneziaWG .conf file." }
    }

    @Published var suggest = false
    @Published var automatic = true
    @Published var backup = false
    @Published var report: String?
    @Published var path = ""
    private var pending = false
    private var generation = 0
    private var last = ""
    func resetSnapshot() {
        generation += 1
        last = ""
        path = ""
        pending = false
        report = nil
        ticket=nil;summary=nil
    }
    var hasBackup: Bool {
        guard let profile else { return false }
        return String(decoding:profile,as:UTF8.self).components(separatedBy:.newlines).contains { $0.hasPrefix("# SleekFallback=") }
    }
    func snapshot(review: Bool) {
        let base = "Sleek Agent iOS · 0.1 · OS " + String(ProcessInfo.processInfo.operatingSystemVersion.majorVersion)
        guard let session = manager?.connection as? NETunnelProviderSession, session.status == .connected else {
            path = ""
            if review { report = base + "\nDisconnected\n" + (last.isEmpty ? "No session details" : last) }
            return
        }
        if pending && !review { return }
        pending = true
        let current = generation
        do {
            try session.sendProviderMessage(Data("status".utf8)) { [weak self] data in
                Task { @MainActor in
                    guard let self, current == self.generation else { return }
                    self.pending = false
                    guard session.status == .connected else { self.path = ""; return }
                    let detail = Snapshot.decode(data) ?? "Status unavailable"
                    self.last = detail
                    self.summary = Snapshot.decode(data)==nil ? nil : data.flatMap {String(data:$0,encoding:.utf8)}
                    if let raw=self.summary, raw.contains(",handshake,") { self.backup=raw.contains("2,handshake,") }
                    self.path = detail.components(separatedBy:"\n").prefix(2).joined(separator:" · ")
                    if review { self.report = base + "\n" + detail }
                }
            }
        } catch { pending = false; if review { report = base + "\nStatus unavailable" } }
    }
    @Published var suggested: String?
    func toggle(check: Bool = true, direct: String? = nil) async {
        guard !busy else { return }
        if active { manager?.connection.stopVPNTunnel(); return }
        guard paired || profile != nil else { return }
        busy = true
        defer { busy = false }
        do {
            if check && suggest, let code = await LocalRoutes.detect() {
                suggested = code
                return
            }
            resetSnapshot()
            if paired {
                profile=nil
                defer { paired=Managed.paired }
                profile=try await Managed.refresh()
            }
            guard let profile else { return }
            var options: [String:NSObject] = ["profile":profile as NSData,"automatic":NSNumber(value:automatic),"backup":NSNumber(value:paired && backup)]
            if let direct {
                options["exclusions"] = try await LocalRoutes.ranges(direct) as NSData
            }
            let next = manager ?? NETunnelProviderManager()
            let settings = NETunnelProviderProtocol()
            settings.providerBundleIdentifier = bundle
            settings.serverAddress = "Sleek Agent"
            settings.includeAllNetworks = direct == nil
            next.protocolConfiguration = settings
            next.localizedDescription = "Sleek Agent"
            next.isEnabled = true
            try await next.saveToPreferences()
            try await next.loadFromPreferences()
            manager = next
            guard let tunnel = next.connection as? NETunnelProviderSession else { throw CocoaError(.fileReadUnknown) }
            directCountry = direct
            try tunnel.startVPNTunnel(options:options)
            update()
        } catch Managed.Failure.pending {message="Waiting for gateway approval."}
        catch { last = "Start failed"; message = direct != nil ? "Could not start with local routes. Reconnect and choose Keep in VPN." : "Could not start. Check VPN permission and your profile." }
    }
}

@main struct SleekAgent: App {
    @StateObject private var session = Session()
    @State private var picker = false
    @State private var code = ""
    @State private var submit = false
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section("AmneziaWG · All apps") {
                        Label(session.message, systemImage: session.active ? "lock.shield" : "network")
                        if session.active && !session.path.isEmpty { Text(session.path).font(.footnote) }
                        if session.paired || session.hasBackup {
                            Toggle("Automatic fallback",isOn:$session.automatic).disabled(session.active || session.busy)
                        }
                        if session.paired && session.automatic {
                            Toggle("Try the second gateway first",isOn:$session.backup).disabled(session.active || session.busy)
                        }
                        Toggle("Suggest local IP bypass using Cloudflare", isOn: $session.suggest)
                            .disabled(session.busy || session.active)
                        Button(session.active ? "Disconnect" : "Connect") { Task { await session.toggle() } }
                            .disabled(session.busy || (!session.active && !session.paired && session.profile == nil))
                    }
                    Section {
                        if session.paired {
                            Button("Refresh gateways") { Task { await session.sync() } }
                        } else {
                            SecureField("Code from Devices",text:$code).textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button("Pair phone") { let value=code;code=""; Task { await session.sync(code:value) } }.disabled(code.count != 32)
                            Button("Import device profile") { picker = true }
                        }
                        Button("Forget profile",role:.destructive) { session.forget() }.disabled(!session.paired && session.profile==nil)
                    } footer: {
                        Text("Pair for automatic updates. Paired credentials stay in Keychain. Manual files stay in memory.")
                    }.disabled(session.busy || session.active)
                    Section("Support") {
                        Button("Review diagnostics") { session.snapshot(review:true) }
                    }
                }.sheet(isPresented:Binding(get:{session.report != nil},set:{if !$0 {session.report=nil}})) {
                    NavigationStack {
                        List {
                            Text(session.report ?? "").font(.system(.body,design:.monospaced))
                            Text("Only these details will be shared. No addresses, keys or activity history.")
                            ShareLink(item:session.report ?? "") { Label("Share report", systemImage:"square.and.arrow.up") }
                            if session.paired, let value=session.summary {
                                if let ticket=session.ticket { Text(ticket) }
                                else {
                                    Button("Send to support") { submit=true }
                                    .alert("Send iOS and this summary linked to your device for seven days?",isPresented:$submit) {
                                        Button("Send"){ Task { await session.send(value) } }
                                        Button("Cancel",role:.cancel){}
                                    } message: {Text(Snapshot.decode(Data(value.utf8)) ?? "")}
                                }
                            }
                            Button("Close") { session.report=nil }
                        }.navigationTitle("Diagnostics")
                    }
                }.navigationTitle("Sleek Agent")
                 .alert("Route local IPs directly?", isPresented: Binding(get: {session.suggested != nil}, set: {if !$0 { session.suggested = nil }}), presenting:session.suggested) { code in
                    Button("Route directly") { Task { await session.toggle(check:false, direct:code) } }
                    Button("Keep in VPN") { Task { await session.toggle(check:false) } }
                    Button("Cancel", role:.cancel) {}
                 } message: { code in
                    Text("Addresses in \(Locale.current.localizedString(forRegionCode: code) ?? code) will bypass the VPN this session. The country estimate may be wrong.")
                 }
                 .task {
                    await session.restore()
                    while !Task.isCancelled {
                        if session.report==nil { session.snapshot(review:false) }
                        do { try await Task.sleep(for:.seconds(4)) } catch { break }
                    }
                 }
                 .onReceive(NotificationCenter.default.publisher(for:.NEVPNStatusDidChange)) { _ in session.update() }
                 .fileImporter(isPresented:$picker,allowedContentTypes:[.data]) { result in
                    if case .success(let url) = result { session.load(url) }
                 }
            }
        }
    }
}
