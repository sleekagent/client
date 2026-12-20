// A successful local bind says nothing about the path beyond it. Ask only the
// enrolled HTTPS endpoint, through the configured relay. Never follow redirects.
import { request } from 'node:http'
import { connect } from 'node:tls'
export function verifyRelay(address, port) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    return Promise.resolve(false)
  return new Promise((resolve) => {
    let socket,
      secure,
      done = false
    const timeout = setTimeout(() => finish(false), 6500)
    const req = request({
      hostname: '127.0.0.1',
      port,
      method: 'CONNECT',
      path: url.hostname + ':' + (url.port || 443),
      headers: { Host: url.host },
      agent: false,
    })
    function finish(ok) {
      if (done) return
      done = true
      clearTimeout(timeout)
      secure?.destroy()
      socket?.destroy()
      req.destroy()
      resolve(ok)
    }
    req.once('error', () => finish(false))
    req.once('connect', (res, stream, head) => {
      socket = stream
      socket.on('error', () => finish(false))
      if (done || res.statusCode !== 200 || head.length) {
        socket.destroy()
        finish(false)
        return
      }
      secure = connect({
        socket,
        servername: url.hostname,
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
        ALPNProtocols: ['http/1.1'],
      })
      secure.once('secureConnect', () =>
        secure.write(
          'HEAD ' + url.pathname + ' HTTP/1.1\r\nHost: ' + url.host + '\r\nConnection: close\r\n\r\n',
        ),
      )
      let header = ''
      secure.on('data', (chunk) => {
        header += chunk.toString('latin1')
        if (header.length > 8192) return finish(false)
        if (header.includes('\r\n\r\n')) finish(/^HTTP\/1\.[01] 204[ \r]/.test(header))
      })
      secure.once('error', () => finish(false))
      secure.once('close', () => finish(false))
    })
    req.end()
  })
}
