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
  if (profile.reality && !/^[0-9a-f]{64}$/.test(profile.probeToken)) throw Error('Missing pilot proof.')
  pilotConfig(profile)
  return profile
}
export function probe(ip, port = 17890, proof) {
  return new Promise((resolve) => {
    const r = get(
      {
        hostname: '127.0.0.1',
        port,
        path: 'http://10.88.0.1:8080/health',
        headers: { Host: '10.88.0.1:8080', ...(proof ? { 'X-Pilot-Proof': proof } : {}) },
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

// The local health path is only available through authenticated loopback tunnels.
// Replace the production HTTPS check before starting the engine, never via an import.
export function pilotConfig(profile) {
  const dual = Object.hasOwn(profile, 'reality')
  if (profile.amneziawg?.server !== '127.0.0.1' || (dual && profile.reality?.server !== '127.0.0.1'))
    throw Error('Expected local transports')
  const cfg = config(
    { services: ['openai'], protocol: dual ? 'auto' : 'amneziawg' },
    dual ? { ...profile, healthURL: 'https://localhost.invalid/' } : profile,
    false,
  )
  if (dual)
    Object.assign(cfg['proxy-groups'][0], {
      url: 'http://10.88.0.1:8080/ready',
      interval: 5,
      timeout: 2000,
    })
  cfg.rules = ['IP-CIDR,10.88.0.1/32,Agent,no-resolve', 'MATCH,REJECT']
  return cfg
}
