import Foundation
import NetworkExtension
import WireGuardKit

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private lazy var tunnel = WireGuardAdapter(with: self) { _, _ in }
    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        let invalid = NSError(domain: "dev.sleekagent.tunnel", code: 1)
        guard let data = options?["profile"] as? Data, data.count <= 65536,
              let text = String(data: data, encoding: .utf8),
              var profile = try? TunnelConfiguration(fromWgQuickConfig: text, called: "Sleek Agent"),
              profile.peers.count == 1, let peer = profile.peers.first,
              peer.endpoint != nil, peer.excludeIPs.isEmpty,
              !profile.interface.dns.isEmpty, !profile.interface.addresses.isEmpty,
              Set(peer.allowedIPs.map { $0.stringRepresentation }) == Set(["0.0.0.0/0", "::/0"])
        else { completionHandler(invalid); return }
        let codes = text.components(separatedBy:.newlines).filter { $0.hasPrefix("# SleekFallback=") }
        guard codes.count <= 1 else { completionHandler(invalid); return }
        tunnel.carrierPrefix = ""
        if options?["automatic"] as? Bool == true, let code = codes.first {
            let value = String(code.dropFirst("# SleekFallback=".count))
            guard value.utf8.count <= 1024, !value.isEmpty, value.allSatisfy({ $0.isASCII && !$0.isWhitespace && $0 != "\0" }) else {
                completionHandler(invalid); return
            }
            tunnel.carrierPrefix = "sleek=" + value + (options?["backup"] as? Bool == true ? ";backup" : "") + "\n"
        }
        if let ranges = options?["exclusions"] as? Data {
            guard ranges.count <= 5242880, let raw = String(data:ranges,encoding:.utf8) else { completionHandler(invalid); return }
            let lines = raw.split(whereSeparator: { $0.isNewline })
            let parsed = lines.compactMap { IPAddressRange(from:String($0)) }
            guard !lines.isEmpty, parsed.count == lines.count, parsed.allSatisfy({ $0.networkPrefixLength >= 4 }) else {
                completionHandler(invalid); return
            }
            profile.peers[0].excludeIPs = parsed
        }
        tunnel.start(tunnelConfiguration: profile) { error in
            completionHandler(error == nil ? nil : invalid)
        }
    }

    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)? = nil) {
        guard messageData == Data("status".utf8) else { completionHandler?(nil); return }
        tunnel.getRuntimeConfiguration { config in
            let status = config?.split(separator:"\n").first { $0.hasPrefix("sleek_status=") }
            completionHandler?(status.map { Data($0.dropFirst(13).utf8) })
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        tunnel.stop { _ in completionHandler() }
    }
}
