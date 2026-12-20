import Foundation
import Security
import CryptoKit

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
enum Managed {
    private static let pin = "MIIBigKCAYEA4FFrRy1he9rc09Vkx4M9f0HXH2hJtbbM2Oixc3DOP6KJTVEO49G2tlqN1CXZT91jB4NQDQLMzbDNSIh7WqSBNM/jKZqsrTWygTJju7q4nZyxCmCPyLrCBowalstv2tbEGcQt0DfakpR/WTtU3zH82WBzvMbdSnUHMw4MsVK0pXLX3Tg5UpTNVBnghXUC6TsF63t/O5hyRxal8YwFDESdrJtZAx0V6OaGckHzIVG3f/E3WyagDjbHh6+h4EEiZwxx0YwjeDgtiybNVSfvx0LX/vinYmAsXrah47ta4uTkU+1JnPKJ/oBmioWkfOrAL1p7RcsDf4fdBZ8bfVBdQEdQqOV/4aIb4VpOO1wqMg5714IazgN/753sncojqL/G4+0EeOIFP1JFXCmk3oAyBOJv+IU4Y2j6xtk1kW8eRN2DHRWntnmdgpFByu3okJAEAVsaJQxazSKNY5JO1Lt29Wqp4UFCXpwnB/wBQB6Ii8zYWL4Jw6pZsYdxTA2/1jQOMY4JAgMBAAE="
    private static let base = "https://sleekagent-preview.savage-apps.workers.dev/mobile/"
    private static var query:[String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"dev.sleekagent.mobile.v1",kSecAttrAccount as String:"device"]
    }
    enum Failure: Error { case rejected, unavailable, pending }
    struct Identity:Codable {
        let token,device,pubkey,secret:String
        var cached:Envelope?
        var revision:Int64?
        var exit,region:String?
    }
    struct Envelope:Codable { let body,signature:Data }
    struct BundleData:Decodable {
        let kind,device,pubkey,config,exit,region:String
        let issued,expires,revision:Int64
    }
    struct Reply:Decodable { let device:String?;let id:String? }
    static var paired:Bool { SecItemCopyMatching(query as CFDictionary,nil)==errSecSuccess }
    static func clear() throws {
        let result=SecItemDelete(query as CFDictionary)
        guard result==errSecSuccess || result==errSecItemNotFound else { throw Failure.rejected }
    }
    private static func save(_ data:Identity)throws {
        var values:[String:Any]=[kSecValueData as String:try JSONEncoder().encode(data),kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let code=SecItemUpdate(query as CFDictionary,values as CFDictionary)
        if code==errSecSuccess { return }
        guard code==errSecItemNotFound else { throw Failure.rejected }
        values.merge(query){a,_ in a}
        guard SecItemAdd(values as CFDictionary,nil)==errSecSuccess else { throw Failure.rejected }
    }
    private static func load()throws -> Identity {
        var q=query
        q[kSecReturnData as String]=true
        var result:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let bytes=result as? Data else { throw Failure.rejected }
        return try JSONDecoder().decode(Identity.self,from:bytes)
    }
    private static func post(_ route:String,_ body:[String:Any]) async throws -> Data {
        let config=URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies=false
        config.httpCookieStorage=nil
        config.timeoutIntervalForResource=10
        let session=URLSession(configuration:config,delegate:NoRedirect(),delegateQueue:nil)
        defer { session.invalidateAndCancel() }
        var request=URLRequest(url:URL(string:base+route)!,timeoutInterval:6)
        request.httpMethod="POST"
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        request.httpBody=try JSONSerialization.data(withJSONObject:body)
        do {
            let (stream,response)=try await session.bytes(for:request)
            guard let http=response as? HTTPURLResponse else { throw Failure.rejected }
            if http.statusCode==403 && route=="feed" { try clear() }
            if http.statusCode==202 {throw Failure.pending}
            if http.statusCode>=500 {throw Failure.unavailable}
            guard http.statusCode==200 else {throw Failure.rejected}
            var data=Data()
            for try await byte in stream {
                guard data.count<16384 else { throw Failure.rejected }
                data.append(byte)
            }
            return data
        } catch let e as URLError where [.timedOut,.notConnectedToInternet,.cannotFindHost,.cannotConnectToHost,.networkConnectionLost].contains(e.code) {
            throw Failure.unavailable
        }
    }
    static func pair(_ code:String) async throws {
        guard code.range(of:"^[a-f0-9]{32}$",options:.regularExpression) != nil else {throw Failure.rejected}
        let key=Curve25519.KeyAgreement.PrivateKey()
        let pub=key.publicKey.rawRepresentation.base64EncodedString()
        let token=SymmetricKey(size:.bits256).withUnsafeBytes{ $0.map{String(format:"%02x",$0)}.joined() }
        let result=try await post("pair",["token":token,"pubkey":pub,"code":code])
        guard let device=try JSONDecoder().decode(Reply.self,from:result).device else { throw Failure.rejected }
        try save(Identity(token:token,device:device,pubkey:pub,secret:key.rawRepresentation.base64EncodedString()))
    }
    static func submit(_ summary:String) async throws -> String {
        let result=try await post("report",["token":try load().token,"consent":true,"platform":"ios","summary":summary])
        guard let id=try JSONDecoder().decode(Reply.self,from:result).id else {throw Failure.rejected}
        return id
    }
    static func refresh() async throws -> Data {
        var identity=try load()
        let env:Envelope
        do {
            let result=try await post("feed",["token":identity.token])
            env=try JSONDecoder().decode(Envelope.self,from:result)
        } catch Failure.unavailable {
            guard let cached=identity.cached else { throw Failure.unavailable }
            env=cached
        }
        let attrs=[kSecAttrKeyType:kSecAttrKeyTypeRSA,kSecAttrKeyClass:kSecAttrKeyClassPublic] as CFDictionary
        guard let der=Data(base64Encoded:pin),let key=SecKeyCreateWithData(der as CFData,attrs,nil),
              SecKeyVerifySignature(key,.rsaSignatureMessagePKCS1v15SHA256,env.body as CFData,env.signature as CFData,nil) else { throw Failure.rejected }
        let p=try JSONDecoder().decode(BundleData.self,from:env.body)
        let now=Int64(Date().timeIntervalSince1970*1000)
        guard p.kind=="mobile-v1",p.device==identity.device,p.pubkey==identity.pubkey,
              p.revision>0,p.revision>=(identity.revision ?? 0),
              p.revision != identity.revision || env.body==identity.cached?.body,
              p.issued>0,p.issued<=now+60000,p.expires>now,p.expires>p.issued,p.expires-p.issued<=86400000,
              identity.exit==nil || identity.exit==p.exit,identity.region==nil || identity.region==p.region else { throw Failure.rejected }
        identity.cached=env;identity.revision=p.revision;identity.exit=p.exit;identity.region=p.region
        try save(identity)
        return Data(p.config.replacingOccurrences(of:"@DEVICE@",with:identity.secret).utf8)
    }
}
