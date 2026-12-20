import { countries, countryCode } from './country.mjs'
import { createHash, verify, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync, openSync, closeSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const cache = join(homedir(), '.config/sleekagent/rules')
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const pin = read('./provider-key.pem')
export const feedRoot = 'https://raw.githubusercontent.com/sleekagent/configs/main/rules/'
const scopes = ['api', 'chat', 'login', 'media']
export function exactHost(host) {
  return typeof host === 'string' && host.length <= 253 && host.includes('.') &&
    host.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)) &&
    /[a-z]/i.test(host.split('.').at(-1))
}

export function verified(raw, key = pin) {
  const { payload, signature } = JSON.parse(raw)
  const bytes = Buffer.from(payload, 'base64url')
  if (!verify(null, bytes, key, Buffer.from(signature, 'base64url'))) throw Error('Invalid provider signature.')
  const data = JSON.parse(bytes)
  if (!Number.isSafeInteger(data.revision) || data.revision < 1 ||
      !/^\d{4}-\d\d-\d\d$/.test(data.issued) || !(Date.parse(data.issued) <= Date.now() + 86400000))
    throw Error('Invalid provider revision.')
  for (const id of ['anthropic', 'openai']) for (const scope of scopes) {
    const list = data[id][scope]
    if (!Array.isArray(list) || !list.length || list.length > 80 || !list.every(exactHost))
      throw Error('Invalid provider hosts.')
  }
  return data
}
export const bundled = verified(read('./providers.signed.json'))
export function providerHosts(ids, expanded, data = bundled) {
  return [...new Set(ids.flatMap(id => (expanded ? scopes : ['api']).flatMap(scope => data[id][scope])))]
}
export function currentFeed(dir = cache) {
  try {
    const saved = verified(readFileSync(join(dir, 'providers.json'), 'utf8'))
    if (saved.revision > bundled.revision) return saved
  } catch {}
  return bundled
}
function replace(path, bytes) {
  const tmp = path + '.' + randomUUID()
  try {
    writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600 })
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
}
async function download(url, max, signal, send = fetch) {
  const res = await send(url, {redirect:'error', signal})
  if (!res.ok) throw Error('Rule download failed.')
  const chunks = []
  for await (const chunk of res.body) {
    if ((max -= chunk.length) < 0) throw Error('Rule file too large.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
// The optional mirror is installed locally, never supplied by a subscription.
// Only the credential-free public envelope is fetched from either origin.
function mirrorOrigin() {
  try {
    const path = join(homedir(), '.config/sleekagent/feed-mirror.json')
    const {origin} = JSON.parse(readFileSync(path, 'utf8'))
    sources(origin)
    return origin
  } catch { return undefined }
}
export function sources(origin) {
  const urls = [feedRoot + 'providers.signed.json']
  if (origin !== undefined) {
    const url = new URL(origin)
    if (url.protocol !== 'https:' || url.origin !== origin || !exactHost(url.hostname) ||
        url.hostname === new URL(feedRoot).hostname) throw Error('Invalid rule mirror.')
    urls.push(origin + '/rules/providers.signed.json')
  }
  return urls
}
export function newestFeed(candidates, last, now = Date.now()) {
  const ordered = candidates.filter(({data}) =>
    Date.parse(data.issued) + 30 * 86400000 > now && data.revision >= last.revision)
    .sort((a,b) => b.data.revision - a.data.revision)
  if (!ordered.length) throw Error('No current signed provider list.')
  const next = ordered[0]
  for (const data of [last, ...ordered.map(c => c.data)]) {
    if (data.revision === next.data.revision && JSON.stringify(data) !== JSON.stringify(next.data))
      throw Error('Conflicting provider revision.')
  }
  return next
}
export async function refreshFeed(signal, dir = cache, origin = mirrorOrigin(), send = fetch) {
  const results = await Promise.allSettled(sources(origin).map(async url => {
    const raw = await download(url, 65536, signal, send)
    return { raw, data: verified(raw) }
  }))
  const candidates = results.filter(r => r.status === 'fulfilled').map(r => r.value)
  if (!candidates.length) throw Error('Rule update unavailable.')
  mkdirSync(dir, {recursive:true, mode:0o700})
  // Another CLI or desktop process may have committed a newer revision in flight.
  const lock = join(dir, 'providers.lock')
  const fd = openSync(lock, 'wx', 0o600)
  try {
    const last = currentFeed(dir)
    const { data, raw } = newestFeed(candidates, last)
    if (data.revision > last.revision) replace(join(dir, 'providers.json'), raw)
    return data
  } finally {
    closeSync(fd)
    rmSync(lock, {force:true})
  }
}

// Immutable, format-specific snapshots. Do not grant a third party a mutable DIRECT rule.
const origin = 'https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/'
const revisions = {mrs:'13d3b149e3000c7cc9c63101414ffaf77469b8f9', srs:'0dfdb563a0a358a2aae7d899de99fd7a560c23ae'}
export const countryURL = (name, format, code) => origin + revisions[format] + '/geo/' + name + '/' + countryCode(code).toLowerCase() + '.' + format
const hashes = {
  geosite:'0b8c7c4d9773471991dd65737fdb16f3bf1baf2512c8b764d4c235318f01b7c6',
  geoip:'aa4ca144d92cb78fe57d5dec51a18968e09513cbd56e525cb994808ab272eab7',
}
async function countryFile(name, code) {
  const path = join(cache, code + '-' + name + '-' + revisions.mrs + '.mrs')
  const valid = bytes => code === 'CN'
    ? createHash('sha256').update(bytes).digest('hex') === hashes[name]
    : createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') === countries[code]
  try {
    const last = readFileSync(path)
    if (valid(last)) return last
  } catch {}
  const next = await download(countryURL(name, 'mrs', code), 4 * 1024 * 1024, AbortSignal.timeout(15000))
  if (!valid(next)) throw Error('Invalid country rule snapshot.')
  mkdirSync(cache, {recursive:true, mode:0o700})
  replace(path, next)
  return next
}

// Only validated domain lists reach the engine. The gateway is never part of an update.
export async function prepareRules(cfg, folder, services, expanded, report = () => {}) {
  const providers = cfg['rule-providers']
  const controller = new AbortController()
  if (providers?.geoip) {
    const code = countryCode(providers.geoip.url.split('/').pop().slice(0,2).toUpperCase())
    const names = providers.geosite ? ['geosite','geoip'] : ['geoip']
    const files = await Promise.all(names.map(name => countryFile(name,code)))
    for (const [i,name] of names.entries()) {
      const path = name + '.mrs'
      writeFileSync(join(folder, path), files[i], {flag:'wx',mode:0o600})
      providers[name] = { type:'file', format:'mrs', behavior:providers[name].behavior, path }
    }
  }
  if (!providers?.ai) return () => {}
  const path = join(folder, 'ai.txt')
  let revision = 0
  function apply(data, status) {
    if (controller.signal.aborted) return
    if (revision < data.revision) {
      replace(path, providerHosts(services, expanded, data).join('\n') + '\n')
      revision = data.revision
    }
    report('AI list v' + revision + ' · ' + data.issued + ' · ' + status)
  }
  apply(currentFeed(), 'checking for updates')
  const update = async () => {
    try {
      const data = await refreshFeed(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      apply(data, 'up to date')
    } catch {
      if (!controller.signal.aborted) report('AI list v' + revision + ' · update unavailable, using verified copy')
    }
  }
  void update()
  const timer = setInterval(update, 86400000)
  timer.unref()
  return () => { clearInterval(timer); controller.abort() }
}
