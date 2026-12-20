import { get } from 'node:http'
import { config } from '../config.mjs'

export async function pair(code) {
  if (!/^[a-f0-9]{24}$/.test(code)) throw Error('Enter the single-use desktop code.')
  const origin = 'http://127.0.0.1:8787'
  const r = await fetch(origin + '/api/redeem', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  if (!r.ok) throw Error('Generate a fresh desktop code from the local dashboard.')
  const { profile } = await r.json()
  const peer = profile?.amneziawg
  if (peer?.server !== '127.0.0.1' || !/^10\.88\.0\.\d+$/.test(peer.ip))
    throw Error('Expected a local pilot gateway.')
  config({ services: ['openai'] }, profile, false)
  return profile
}
export function probe(ip, port = 17890) {
  return new Promise((resolve) => {
    const r = get(
      {
        hostname: '127.0.0.1',
        port,
        path: 'http://10.88.0.1:8080/health',
        headers: { Host: '10.88.0.1:8080' },
        agent: false,
        signal: AbortSignal.timeout(3500),
      },
      (res) => {
        let body = ''
        res.on('data', (b) => {
          body += b
          if (body.length > 64) r.destroy(Error('Invalid response'))
        })
        res.on('error', () => resolve(false))
        res.on('end', () => {
          resolve(res.statusCode === 200 && body === ip)
        })
      },
    )
    r.on('error', () => resolve(false))
  })
}
