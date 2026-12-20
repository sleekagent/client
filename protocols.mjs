import { isIP } from 'node:net'

function requireValue(value, message = 'Check the gateway profile format.') {
  if (!value) throw new Error(message)
}
function checkKeys(input, allowed) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input))
  requireValue(
    Object.keys(input).every((k) => allowed.split(' ').includes(k)),
    'Unsupported private profile option.',
  )
}
const server = (s) => typeof s === 'string' && s.length < 254 && (isIP(s) || /^[a-zA-Z0-9.-]+$/.test(s))
function endpoint(p) {
  requireValue(p && server(p.server) && Number.isInteger(p.port) && p.port > 0 && p.port <= 65535)
  return { server: p.server, port: p.port }
}
function awg(p, name) {
  const address = endpoint(p)
  checkKeys(
    p,
    'server port ip ipv6 private-key public-key pre-shared-key mtu persistent-keepalive amnezia-wg-option',
  )
  requireValue(isIP(p.ip) === 4 && (!p.ipv6 || isIP(p.ipv6) === 6))
  for (const field of [
    'private-key',
    'public-key',
    ...('pre-shared-key' in p ? ['pre-shared-key'] : []),
  ]) {
    requireValue(typeof p[field] === 'string' && /^[a-zA-Z0-9+/]{43}=$/.test(p[field]))
  }
  const options = p['amnezia-wg-option']
  checkKeys(
    options,
    'version jc jmin jmax s1 s2 s3 s4 h1 h2 h3 h4 i1 i2 i3 i4 i5 header-protection-key content-padding-addition rekey-after-time rekey-timeout reject-after-time keepalive-timeout max-handshake-attempts random-trailers',
  )
  requireValue(
    [2, 3].includes(options.version) && Object.keys(options).length > 1,
    'Use the AmneziaWG version and options issued with your gateway.',
  )
  requireValue(Object.values(options).every((v) => ['number', 'string', 'boolean'].includes(typeof v)))
  return { ...p, ...address, name, type: 'wireguard', udp: true }
}
function vless(p, name) {
  const address = endpoint(p)
  checkKeys(p, 'server port uuid servername')
  requireValue(
    typeof p.uuid === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(p.uuid),
  )
  if (p.servername) requireValue(server(p.servername))
  return {
    ...address,
    name,
    type: 'vless',
    uuid: p.uuid,
    network: 'tcp',
    tls: true,
    servername: p.servername || p.server,
    'skip-cert-verify': false,
  }
}
export function upstream(protocol = 'amneziawg', privateProfile) {
  requireValue(privateProfile, 'A private gateway file is required.')
  const { amneziawg, vless: alt, healthURL } = privateProfile
  if (protocol === 'amneziawg') return { proxies: [awg(amneziawg, 'Agent')] }
  if (protocol === 'vless') return { proxies: [vless(alt, 'Agent')] }
  requireValue(protocol === 'auto', 'Select amneziawg, vless or auto.')
  const health = URL.canParse(healthURL) ? new URL(healthURL) : null
  requireValue(
    health?.protocol === 'https:' &&
      !health.username &&
      !health.password &&
      !health.search &&
      !health.hash,
    'Auto mode requires an approved HTTPS healthURL.',
  )
  return {
    proxies: [awg(amneziawg, 'AmneziaWG'), vless(alt, 'VLESS')],
    'proxy-groups': [
      {
        name: 'Agent',
        type: 'fallback',
        proxies: ['AmneziaWG', 'VLESS'],
        url: health.href,
        interval: 120,
        timeout: 6000,
        'expected-status': '204',
        lazy: false,
      },
    ],
  }
}
