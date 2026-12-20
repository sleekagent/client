import { isIP } from 'node:net'
import { providerHosts, currentFeed } from './providers.mjs'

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
const providerDomains = [
  'anthropic.com', 'claude.ai', 'claude.com', 'openai.com', 'chatgpt.com',
  'generativelanguage.googleapis.com', 'gemini.google.com', 'githubcopilot.com',
]

function providerDestination(hostname) {
  const target = hostname.replace(/\.+$/, '')
  const ids = ['anthropic', 'openai']
  const known = [...providerHosts(ids, true), ...providerHosts(ids, true, currentFeed())]
  return known.some((host) => target === host.toLowerCase()) ||
    providerDomains.some(domain => target === domain || target.endsWith('.' + domain))
}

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
    udp: true,
    uuid: p.uuid,
    network: 'tcp',
    tls: true,
    servername: p.servername || p.server,
    'skip-cert-verify': false,
  }
}
function reality(p, name) {
  checkKeys(p, 'server port uuid servername publicKey shortId')
  requireValue(
    typeof p.servername === 'string' &&
      p.servername.length < 254 &&
      p.servername.includes('.') &&
      !isIP(p.servername) &&
      p.servername.split('.').every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x)),
  )
  requireValue(
    typeof p.publicKey === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(p.publicKey) &&
      Buffer.from(p.publicKey, 'base64url').toString('base64url') === p.publicKey,
  )
  requireValue(typeof p.shortId === 'string' && /^(?:[a-f0-9]{2}){1,8}$/i.test(p.shortId))
  const { publicKey, shortId, ...base } = p
  return {
    ...vless(base, name),
    flow: 'xtls-rprx-vision',
    udp: false,
    'client-fingerprint': 'chrome',
    'reality-opts': { 'public-key': publicKey, 'short-id': shortId },
  }
}
export function upstream(protocol = 'amneziawg', privateProfile) {
  requireValue(privateProfile, 'A private gateway file is required.')
  const { amneziawg, vless: alt, healthURL } = privateProfile
  if (protocol === 'amneziawg') return { proxies: [awg(amneziawg, 'Agent')] }
  if (protocol === 'vless') return { proxies: [vless(alt, 'Agent')] }
  if (protocol === 'reality') return { proxies: [reality(privateProfile.reality, 'Agent')] }
  requireValue(protocol === 'auto', 'Select amneziawg, reality, vless or auto.')
  const preferred = Object.hasOwn(privateProfile, 'reality')
  const health = URL.canParse(healthURL) ? new URL(healthURL) : null
  requireValue(
    health?.protocol === 'https:' &&
      !health.username &&
      !health.password &&
      !health.search &&
      !health.hash,
    'Auto mode requires an approved HTTPS healthURL.',
  )
  // The fallback group polls repeatedly, even when the agent is idle.
  // A provider API, chat or sign-in page is never a gateway health target.
  requireValue(
    !providerDestination(health.hostname),
    'Use an operator-controlled health endpoint. Do not probe an AI service.',
  )
  const wg = awg(amneziawg, 'AmneziaWG')
  const proxies = preferred
    ? [reality(privateProfile.reality, 'REALITY'), wg]
    : [wg, vless(alt, 'VLESS')]
  return {
    proxies,
    'proxy-groups': [
      {
        name: 'Agent',
        type: 'fallback',
        proxies: proxies.map((p) => p.name),
        url: health.href,
        interval: preferred ? 30 : 120,
        timeout: 6000,
        'expected-status': '204',
        lazy: false,
      },
    ],
  }
}
