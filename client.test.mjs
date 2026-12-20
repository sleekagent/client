import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { config, select } from './config.mjs'
const key = () => randomBytes(32).toString('base64')
const amneziawg = {
  server: 'vpn.example.test',
  port: 8888,
  ip: '10.0.0.2',
  'public-key': key(),
  'private-key': key(),
  'amnezia-wg-option': { version: 3, s1: 20, s2: 22, s3: 24, s4: 26 },
}
const vless = { server: 'alt.example.test', port: 443, uuid: randomUUID() }
const sample = { amneziawg, vless, healthURL: 'https://test.example.test/health' }
test('automatic health checks cannot repeatedly probe known model, chat or login services', () => {
  const profile = { protocol: 'auto', services: ['openai'] }
  for (const host of ['api.anthropic.com', 'CHATGPT.com.', 'auth.openai.com', 'cdn.oaistatic.com',
    'claude.ai', 'generativelanguage.googleapis.com', 'api.githubcopilot.com']) {
    const healthURL = 'https://' + host + '/status'
    assert.throws(() => config(profile, { ...sample, healthURL }), /operator-controlled/)
  }
  const healthURL = 'https://gateway.example.test/health'
  assert.equal(config(profile, { ...sample, healthURL })['proxy-groups'][0].url, healthURL)
})
test('defaults to AmneziaWG, selected exact domains only', () => {
  const c = config({ services: ['anthropic'] }, sample)
  assert.deepEqual(c.rules, ['DOMAIN,api.anthropic.com,Agent', 'MATCH,DIRECT'])
  assert.equal(c['allow-lan'], false)
  assert.equal(c.tun.enable, true)
  assert.equal(c.proxies[0].type, 'wireguard')
  assert.equal(c.proxies[0]['amnezia-wg-option'].version, 3)
  assert.equal(c.proxies.length, 1)
})
test('requires a provisioned gateway and prevents TLS downgrade', () => {
  const input = { services: ['openai'], protocol: 'vless' }
  const c = config(input, { vless }, true)
  assert.equal(c.tun.enable, true)
  assert.equal(c.proxies[0].tls, true)
  assert.equal(c.proxies[0]['skip-cert-verify'], false)
  assert.throws(() => config(input, { vless: { ...vless, 'skip-cert-verify': true } }))
  assert.throws(() => config(input, { amneziawg }))
  assert.throws(() => config({ ...input, protocol: 'unknown' }, sample))
  assert.throws(() =>
    config({ services: ['openai'] }, { amneziawg: { ...amneziawg, 'amnezia-wg-option': {} } }),
  )
})
test('failover is opt-in and never includes direct', () => {
  const input = { services: ['openai'], protocol: 'auto' }
  assert.throws(() => config(input, { amneziawg, vless }))
  const c = config(input, sample)
  assert.deepEqual(c['proxy-groups'][0].proxies, ['AmneziaWG', 'VLESS'])
  assert.equal(c['proxy-groups'][0].type, 'fallback')
  assert.equal(c['proxy-groups'][0].url, sample.healthURL)
})
test('route files cannot add hosts, specify upstream credentials or enable TUN', () => {
  assert.deepEqual(select({ services: ['openai'], tun: true, gateway: 'unknown' }), ['openai'])
  for (const services of [[], [''], ['__proto__'], ['anthropic', 'other'], ['MATCH,DIRECT'], 'openai'])
    assert.throws(() => select({ services }))
})
test('imports a single AmneziaWG peer without running native config hooks', async () => {
  const { readGateways } = await import('./import.mjs')
  const data =
    '[Interface]\nPrivateKey = ' +
    key() +
    '\nAddress = 10.0.0.8/32\nJc = 3\nS1 = 20\nS2 = 22\nS3 = 24\nS4 = 26\nHeaderProtectionKey = ' +
    key() +
    '\n[Peer]\nPublicKey = ' +
    key() +
    '\nAllowedIPs = 0.0.0.0/0\nEndpoint = example.test:1888'
  const imported = readGateways(data)
  const c = config({ services: ['openai'] }, imported)
  assert.equal(c.proxies[0].ip, '10.0.0.8')
  assert.equal(c.proxies[0].port, 1888)
  assert.equal(c.proxies[0]['amnezia-wg-option'].version, 3)
  assert.throws(() => readGateways(data + '\n[Peer]'))
  assert.throws(() => readGateways(data + '\nPostUp = ignored'))
  assert.throws(() => readGateways(data.replace('0.0.0.0/0', '10.1.0.0/16')))
})
test('automatic routes have no proxy listener and manual has no tun',()=>{
 const p={services:['openai']}
 assert.equal(config(p,sample).tun.enable,true)
 assert.equal(config(p,sample)['mixed-port'],undefined)
 assert.equal(config(p,sample,false)['mixed-port'],17890)
})
test('REALITY requires an explicit gateway identity and never downgrades to plain TLS',()=>{
 const reality={...vless,servername:'edge.example.test',publicKey:randomBytes(32).toString('base64url'),shortId:'0123abcd'}
 const build=(r)=>config({services:['openai'],protocol:'reality'},{reality:r})
 for(const invalid of [{shortId:''},{shortId:'f'},{publicKey:'bad'},{servername:'*'},{servername:undefined},{'skip-cert-verify':true}])assert.throws(()=>build({...reality,...invalid}))
 const p=build(reality).proxies[0]
 assert.equal(p.flow,'xtls-rprx-vision')
 assert.equal(p['reality-opts']['public-key'],reality.publicKey)
 assert.equal(p['skip-cert-verify'],false)
 const c=config({services:['openai'],protocol:'auto'},{...sample,reality})
 assert.deepEqual(c['proxy-groups'][0].proxies,['REALITY','AmneziaWG'])
 assert.throws(()=>config({protocol:'auto',services:['openai']},{...sample,reality,healthURL:'http://localhost/'}))
})
test('Xray requires relay mode and a working executable',async()=>{
 const {attachXray}=await import('./xray.mjs')
 const reality={...vless,servername:'edge.example.test',publicKey:randomBytes(32).toString('base64url'),shortId:'abcd'}
 const make=tun=>config({services:['openai'],protocol:'reality'},{reality},tun)
 await assert.rejects(attachXray(make(true),'/missing-xray'),/relay/)
 await assert.rejects(attachXray(make(false),'/missing-xray'),/could not start/)
 assert.equal(await attachXray({proxies:[]}),undefined)
})
