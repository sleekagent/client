import Foundation

struct Snapshot {
    static func decode(_ data: Data?) -> String? {
        guard let data, data.count<128, let text=String(data:data,encoding:.utf8) else { return nil }
        let p=text.components(separatedBy:",")
        guard p.count==5, ["udp","vless","udp2","vless2"].contains(p[0]),
              ["waiting","handshake","dialing"].contains(p[1]),
              ["none","timeout","stream","connect","tls","header"].contains(p[2]),
              let attempts=UInt32(p[3]), let changes=UInt32(p[4]) else { return nil }
        return "Transport "+(p[0].hasPrefix("udp") ? "AmneziaWG UDP" : "AmneziaWG over VLESS TLS")+(p[0].hasSuffix("2") ? " · Gateway 2" : " · Gateway 1")+"\nState "+p[1]+"\nLast issue "+p[2]+"\nFallback attempts "+String(attempts)+"\nPath changes "+String(changes)
    }
}
