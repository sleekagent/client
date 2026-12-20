import Foundation
import NetworkExtension
import WireGuardKit

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private lazy var tunnel = WireGuardAdapter(with: self) { _, _ in }
    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        let invalid = NSError(domain: "dev.sleekagent.tunnel", code: 1)
        guard let data = options?["profile"] as? Data, data.count <= 65536,
              let text = String(data: data, encoding: .utf8),
              let profile = try? TunnelConfiguration(fromWgQuickConfig: text, called: "Sleek Agent"),
              profile.peers.count == 1, let peer = profile.peers.first,
              peer.endpoint != nil, peer.excludeIPs.isEmpty,
              !profile.interface.dns.isEmpty, !profile.interface.addresses.isEmpty,
              Set(peer.allowedIPs.map { $0.stringRepresentation }) == Set(["0.0.0.0/0", "::/0"])
        else { completionHandler(invalid); return }
        tunnel.start(tunnelConfiguration: profile) { error in
            completionHandler(error == nil ? nil : invalid)
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        tunnel.stop { _ in completionHandler() }
    }
}
