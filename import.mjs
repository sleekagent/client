import { isIP } from 'node:net'

// A network profile is data. Never shell out to a native configuration script.
function requireField(ok) {
  if (!ok)
    throw Error('Unsupported AmneziaWG profile. Use one complete, full-range peer without OS hooks.')
}
function integer(s) {
  requireField(/^\d+$/.test(s))
  return Number(s)
}
const newer = [
  'header-protection-key',
  'content-padding-addition',
  'rekey-after-time',
  'rekey-timeout',
  'reject-after-time',
  'keepalive-timeout',
  'max-handshake-attempts',
  'random-trailers',
]
const standard = [
  'jc',
  'jmin',
  'jmax',
  's1',
  's2',
  's3',
  's4',
  'h1',
  'h2',
  'h3',
  'h4',
  'i1',
  'i2',
  'i3',
  'i4',
  'i5',
]
export function readGateways(text) {
  if (text.trimStart().startsWith('{')) return JSON.parse(text)
  let section
  const sections = { interface: new Map(), peer: new Map() }
  const seen = new Set()
  for (const line of text.split(/\r?\n/)) {
    const part = line.trim()
    if (!part || part.startsWith('#') || part.startsWith(';')) continue
    const tag = part.match(/^\[(Interface|Peer)\]$/i)
    if (tag) {
      section = tag[1].toLowerCase()
      requireField(!seen.has(section))
      seen.add(section)
      continue
    }
    const match = part.match(/^([A-Za-z0-9]+)\s*=\s*(.+)$/)
    requireField(match && section)
    const name = match[1].toLowerCase()
    requireField(!sections[section].has(name))
    sections[section].set(name, match[2].trim())
  }
  const iface = sections.interface,
    peer = sections.peer
  requireField(
    [...peer.keys()].every((k) =>
      ['publickey', 'presharedkey', 'allowedips', 'endpoint', 'persistentkeepalive'].includes(k),
    ),
  )
  const ranges = peer
    .get('allowedips')
    ?.split(',')
    .map((x) => x.trim())
  requireField(ranges?.includes('0.0.0.0/0') && ranges.every((s) => ['0.0.0.0/0', '::/0'].includes(s)))
  const ep = peer.get('endpoint')?.match(/^(?:\[([:\da-f]+)\]|([a-z0-9.-]+)):(\d+)$/i)
  requireField(ep)
  const out = {
    server: ep[1] || ep[2],
    port: integer(ep[3]),
    'private-key': iface.get('privatekey'),
    'public-key': peer.get('publickey'),
  }
  for (const ip of (iface.get('address') || '').split(',')) {
    const addr = ip.trim().split('/')[0]
    const family = isIP(addr)
    const key = family === 4 ? 'ip' : 'ipv6'
    requireField(family && !out[key])
    out[key] = addr
  }
  if (peer.has('presharedkey')) out['pre-shared-key'] = peer.get('presharedkey')
  if (peer.has('persistentkeepalive'))
    out['persistent-keepalive'] = integer(peer.get('persistentkeepalive'))
  if (iface.has('mtu')) out.mtu = integer(iface.get('mtu'))
  const opts = { version: 2 }
  const keys = [...standard, ...newer]
  for (const [key, value] of iface) {
    if (['address', 'dns', 'mtu', 'privatekey'].includes(key)) continue
    const canonical = keys.find((s) => s.replaceAll('-', '') === key)
    requireField(canonical)
    if (newer.includes(canonical)) opts.version = 3
    if (canonical === 'random-trailers') {
      requireField(/^(true|false|0|1)$/i.test(value))
      opts[canonical] = /^(true|1)$/i.test(value)
    } else opts[canonical] = /^(jc|jmin|jmax|s[1-4])$/.test(key) ? integer(value) : value
  }
  requireField(Object.keys(opts).length > 1)
  out['amnezia-wg-option'] = opts
  return { amneziawg: out }
}
