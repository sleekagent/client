// One independent trust anchor and monotonic revision per managed installation.
import { createPublicKey, verify, createHash } from 'node:crypto'
import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  lstatSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isIPv4 } from 'node:net'
import { upstream } from './protocols.mjs'
import { exactHost } from './providers.mjs'
import { readGateways } from './import.mjs'
const root = join(homedir(), '.config/sleekagent')
const pin = join(root, 'operator.json'),
  state = join(root, 'revision.json')
function requireValid(ok) {
  if (!ok) throw Error('Untrusted, expired or stale managed profile.')
}
function optional(file) {
  try {
    lstatSync(file)
    return true
  } catch (e) {
    if (e.code === 'ENOENT') return false
    throw e
  }
}
export function privateFile(file) {
  const fd = openSync(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0),
  )
  try {
    const st = fstatSync(fd)
    requireValid(
      st.isFile() &&
        st.size <= 65536 &&
        (process.platform === 'win32' || (!(st.mode & 0o077) && st.uid === process.getuid())),
    )
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}
export function publicEndpoint(host) {
  if (!isIPv4(host)) return false
  const [a, b, c] = host.split('.').map(Number)
  return (
    a > 0 &&
    a < 224 &&
    ![10, 127].includes(a) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113)
  )
}
export function managedInstall() {
  return optional(pin) || optional(state)
}
export function edgeIdentity(profile) {
  const a = profile.amneziawg,
    r = profile.reality
  return [a.server, a.port, a['public-key'], r.server, r.port, r.servername, r.publicKey]
}
// Both health destinations are covered by the signed envelope and the
// independently installed trust pin. Legacy single-target profiles still load.
export function validateProfile(profile) {
  const keys = Object.keys(profile).sort().join()
  requireValid(['amneziawg,healthURL,reality', 'amneziawg,backupHealthURL,healthURL,reality'].includes(keys))
  const urls = [profile.healthURL]
  if (Object.hasOwn(profile, 'backupHealthURL')) urls.push(profile.backupHealthURL)
  const names = new Set()
  for (const healthURL of urls) {
    upstream('auto', { ...profile, healthURL })
    const url = new URL(healthURL)
    const name = url.hostname
    requireValid(typeof healthURL === 'string' && healthURL.length <= 2048 && !/[?#\s]/.test(healthURL) &&
      exactHost(name) && !names.has(name))
    names.add(name)
  }
}
export function loadGateway(file) {
  const raw = privateFile(file)
  if (!managedInstall()) {
    const profile = readGateways(raw)
    requireValid(!profile.payload && !profile.signature)
    return {
      profile,
      check() {
        requireValid(!managedInstall())
      },
    }
  }
  const trust = JSON.parse(privateFile(pin))
  const { payload, signature } = JSON.parse(raw)
  requireValid(typeof payload === 'string' && typeof signature === 'string')
  const bytes = Buffer.from(payload, 'base64url'),
    key = createPublicKey(trust.publicKey)
  requireValid(
    key.asymmetricKeyType === 'ed25519' && verify(null, bytes, key, Buffer.from(signature, 'base64url')),
  )
  const { kind, device, revision, plan, issued, expires, profile, region, exit } = JSON.parse(bytes)
  requireValid(
    kind === 'sleek-gateway-v1' &&
      typeof device === 'string' &&
      device.length > 0 &&
      device === trust.device &&
      region === trust.region &&
      exit === trust.exit &&
      typeof region === 'string' &&
      typeof exit === 'string' &&
      region &&
      exit,
  )
  requireValid(
    Number.isSafeInteger(revision) &&
      revision > 0 &&
      Number.isSafeInteger(issued) &&
      Number.isSafeInteger(expires) &&
      issued <= Date.now() &&
      expires > Date.now() &&
      expires - issued <= 86400000,
  )
  validateProfile(profile)
  requireValid(
    profile.healthURL === trust.healthURL &&
      profile.backupHealthURL === trust.backupHealthURL &&
      publicEndpoint(profile.reality.server) &&
      publicEndpoint(profile.amneziawg.server) &&
      profile.amneziawg.server !== profile.reality.server,
  )
  requireValid(JSON.stringify(edgeIdentity(profile)) === JSON.stringify(trust.endpoints))
  const digest = createHash('sha256').update(bytes).digest('hex')
  const lock = state + '.lock'
  let committed = false
  const fd = openSync(lock, 'wx', 0o600)
  try {
    const previous = optional(state) ? JSON.parse(privateFile(state)) : null
    requireValid(
      !previous ||
        revision > previous.revision ||
        (revision === previous.revision && digest === previous.digest),
    )
    writeFileSync(fd, JSON.stringify({ revision, digest }))
    renameSync(lock, state)
    committed = true
  } finally {
    closeSync(fd)
    if (!committed)
      try {
        unlinkSync(lock)
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
  }
  const anchor = JSON.stringify(trust)
  return {
    profile,
    expires,
    plan: plan ?? 'agent',
    engines: trust.engines,
    check() {
      requireValid(
        Date.now() >= issued &&
          Date.now() < expires &&
          JSON.stringify(JSON.parse(privateFile(pin))) === anchor &&
          JSON.parse(privateFile(state)).digest === digest,
      )
    },
  }
}

export function trustedEngine(lease, name) {
  const path = join(root, 'bin', name + (process.platform === 'win32' ? '.exe' : ''))
  if (lease?.expires) {
    lease.check()
    const st = lstatSync(path)
    requireValid(st.isFile() && (process.platform === 'win32' || !(st.mode & 0o022)))
    const hash = createHash('sha256').update(readFileSync(path)).digest('hex')
    requireValid(hash === lease.engines[name])
  }
  return path
}

// Tunnel subprocesses do not need user tokens, proxy credentials or loader overrides.
export function engineEnv() {
  return Object.fromEntries(
    ['SystemRoot', 'WINDIR', 'TMPDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'PATH']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  )
}
