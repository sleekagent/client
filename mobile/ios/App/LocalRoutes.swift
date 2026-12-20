import Foundation

enum LocalRoutes {
    private static func fetch(_ address: String, limit: Int) async throws -> Data {
        guard let url = URL(string:address) else { throw URLError(.badURL) }
        let session = URLSession(configuration:.ephemeral)
        defer { session.invalidateAndCancel() }
        let (data,response) = try await session.data(for:URLRequest(url:url,timeoutInterval:6))
        guard response.url == url, (response as? HTTPURLResponse)?.statusCode == 200,
              !data.isEmpty, data.count <= limit else { throw URLError(.badServerResponse) }
        return data
    }

    static func detect() async -> String? {
        guard let data = try? await fetch("https://www.cloudflare.com/cdn-cgi/trace",limit:8192),
              let line = String(decoding:data,as:UTF8.self).split(whereSeparator:{$0.isNewline}).first(where:{$0.hasPrefix("loc=")})
        else { return nil }
        let code = String(line.dropFirst(4))
        return Locale.Region.isoRegions.contains(Locale.Region(code)) && code.count == 2 ? code : nil
    }

    static func ranges(_ code: String) async throws -> Data {
        guard code.range(of:"^[A-Z]{2}$",options:.regularExpression) != nil else { throw URLError(.badURL) }
        return try await fetch("https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/13d3b149e3000c7cc9c63101414ffaf77469b8f9/geo/geoip/\(code.lowercased()).list",limit:5242880)
    }
}
