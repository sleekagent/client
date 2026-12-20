import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { bundled, currentFeed, newestFeed, refreshFeed, sources } from './providers.mjs'
import { validateProfile } from './managed.mjs'
import { checkPaths, prepareHealth } from './path-health.mjs'
import { upstream } from './protocols.mjs'

test('only independent HTTPS sites qualify for a pinned second probe', () => {
  const profile = {
    amneziawg: {
      server: '1.1.1.1',
      port: 21200,
      ip: '10.90.0.2',
      'private-key': Buffer.alloc(32).toString('base64'),
      'public-key': Buffer.alloc(32, 1).toString('base64'),
      'amnezia-wg-option': { version: 2, jc: 2 },
    },
    reality: {
      server: '8.8.8.8',
      port: 443,
      uuid: '11111111-1111-4111-8111-111111111111',
      servername: 'gateway.example.test',
      shortId: 'ab12',
      publicKey: 'A'.repeat(43),
    },
    healthURL: 'https://a.test/ready',
    backupHealthURL: 'https://b.test/ready',
  }
  validateProfile(profile)
  for (const backupHealthURL of [
    'http://b.test/',
    'https://a.test/other',
    'https://a.test./',
    'https://api.openai.com',
    'https://1.1.1.1',
    'https://a:b@b.test',
    'https://b.test/?id=1',
    'https://b..test/',
    'https://b.test/#',
  ])
    assert.throws(() => validateProfile({ ...profile, backupHealthURL }))
  const cfg = { ...upstream('auto', profile), 'mixed-port': 17890, rules: ['MATCH,DIRECT'] }
  if (process.platform === 'win32') {
    assert.throws(() => prepareHealth(cfg, 'unused', { profile, expires: 1 }, () => {}))
    return
  }
  prepareHealth(cfg, '/tmp/private', { profile, expires: 1 }, () => {})
  assert.deepEqual(cfg['proxy-groups'], [
    { name: 'Agent', type: 'select', proxies: ['REALITY', 'AmneziaWG'] },
  ])
  assert.equal(cfg['external-controller'], undefined)
  assert.deepEqual(cfg.rules, [
    'DOMAIN,b.test,Agent',
    'DOMAIN,b.test,REJECT',
    'DOMAIN,a.test,Agent',
    'DOMAIN,a.test,REJECT',
    'MATCH,DIRECT',
  ])
})
test(
  'a failed delay cannot reuse a stale verdict and recovery keeps the working route',
  { skip: process.platform === 'win32' },
  async (t) => {
    const routes = ['REALITY', 'AmneziaWG']
    const sites = ['https://one.test/ready', 'https://two.test/ready']
    const dir = mkdtempSync(join(tmpdir(), 'hc-'))
    const socket = join(dir, 'api')
    const offline = new Set([routes[0]])
    const selections = []
    let active = routes[0]
    const api = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost')
      const [, , route, method] = url.pathname.split('/')
      if (route === 'Agent') {
        if (req.method === 'GET') return res.end(JSON.stringify({ now: active }))
        let body = ''
        for await (const chunk of req) body += chunk
        active = JSON.parse(body).name
        selections.push(active)
        return res.writeHead(204).end()
      }
      if (method === 'delay') {
        assert.equal(url.searchParams.get('expected'), '204')
        if (offline.has(route)) return res.writeHead(504).end()
        return res.end(JSON.stringify({ delay: 5 }))
      }
      res.end(JSON.stringify({ extra: { [sites[0]]: { alive: false }, [sites[1]]: { alive: true } } }))
    })
    api.listen(socket)
    t.after(() => {
      api.close()
      rmSync(dir, { force: true, recursive: true })
    })
    await once(api, 'listening')
    const check = () => checkPaths(socket, routes, sites, AbortSignal.timeout(3000))
    assert.match(await check(), /Switched to AmneziaWG/)
    offline.clear()
    assert.match(await check(), /Verified · AmneziaWG/)
    routes.forEach((r) => offline.add(r))
    assert.match(await check(), /No verified gateway/)
    active = 'DIRECT'
    await assert.rejects(check(), /Unrecognized route/)
    assert.deepEqual(selections, [routes[1]])
  },
)
test('signed feed mirrors tolerate outage and tampering without replacing a verified copy', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'feed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  t.mock.method(Date, 'now', () => Date.parse(bundled.issued) + 10000)
  const original = readFileSync(new URL('./providers.signed.json', import.meta.url))
  const mirror = 'https://mirror.test'
  const [primary, secondary] = sources(mirror)
  const refresh = (send) => refreshFeed(AbortSignal.timeout(500), dir, mirror, send)
  for (const invalid of [
    'https://user:pass@mirror.test',
    'http://bad.test',
    'https://mirror.test/path',
    'https://raw.githubusercontent.com',
  ])
    assert.throws(() => sources(invalid))
  for (const failed of [primary, secondary]) {
    assert.deepEqual(
      await refresh(async (url, opts) => {
        assert.equal(opts.redirect, 'error')
        if (url === failed) return new Response('{}')
        return new Response(original)
      }),
      bundled,
    )
  }
  await assert.rejects(
    refresh(async () => {
      throw Error('offline')
    }),
  )
  writeFileSync(join(dir, 'providers.json'), '{}')
  assert.deepEqual(currentFeed(dir), bundled)
})
test('download policy rejects expiry, rollback and conflicting signed revisions', () => {
  const base = { revision: 5, issued: '2026-01-01' }
  const newer = { ...base, revision: 6 }
  const now = Date.parse('2026-01-02')
  const pick = (...items) =>
    newestFeed(
      items.map((data) => ({ data })),
      base,
      now,
    ).data
  assert.equal(pick(newer, base), newer)
  assert.throws(() => pick({ ...base, revision: 4 }))
  assert.throws(() => pick({ ...newer, issued: '2025-12-01' }))
  assert.throws(() => pick(newer, { ...newer, extra: true }))
  assert.throws(() => pick({ ...base, extra: true }))
})
