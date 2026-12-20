import test from 'node:test'
import assert from 'node:assert/strict'
import { config } from './config.mjs'
const gateway = {
  vless: { server: 'test.example', port: 443, uuid: '22222222-2222-2222-2222-222222222222' },
}
const profile = { protocol: 'vless', services: ['openai'] }
test('only an explicit local selection enables full routing', () => {
  assert.equal(config({ ...profile, mode: 'full' }, gateway).rules.at(-1), 'MATCH,DIRECT')
  assert.deepEqual(config(profile, gateway, true, { mode: 'full' }).rules, ['MATCH,Agent'])
  assert.deepEqual(config(profile, gateway, false, { mode: 'custom', domains: ['Example.org'] }).rules, [
    'DOMAIN,example.org,Agent',
    'MATCH,DIRECT',
  ])
  assert.throws(() => config(profile, gateway, true, { mode: 'custom', domains: ['x,DIRECT'] }))
})
