import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {config,select} from './config.mjs'
const key=()=>randomBytes(32).toString('base64')
const amneziawg={server:'vpn.example.test',port:8888,ip:'10.0.0.2','public-key':key(),'private-key':key(),'amnezia-wg-option':{version:3,s1:20,s2:22,s3:24,s4:26}}
const vless={server:'alt.example.test',port:443,uuid:randomUUID()}
const sample={amneziawg,vless,healthURL:'https://test.example.test/health'}
test('defaults to AmneziaWG, selected exact domains only',()=>{
 const c=config({services:['anthropic']},sample)
 assert.deepEqual(c.rules,['DOMAIN,api.anthropic.com,Agent','MATCH,DIRECT'])
 assert.equal(c['allow-lan'],false)
 assert.equal(c.tun.enable,false)
 assert.equal(c.proxies[0].type,'wireguard')
 assert.equal(c.proxies[0]['amnezia-wg-option'].version,3)
 assert.equal(c.proxies.length,1)
})
test('requires a provisioned gateway and prevents TLS downgrade',()=>{
 const input={services:['openai'],protocol:'vless'}
 const c=config(input,{vless},true)
 assert.equal(c.tun.enable,true)
 assert.equal(c.proxies[0].tls,true)
 assert.equal(c.proxies[0]['skip-cert-verify'],false)
 assert.throws(()=>config(input,{vless:{...vless,'skip-cert-verify':true}}))
 assert.throws(()=>config(input,{amneziawg}))
 assert.throws(()=>config({...input,protocol:'unknown'},sample))
 assert.throws(()=>config({services:['openai']},{amneziawg:{...amneziawg,'amnezia-wg-option':{}}}))
})
test('failover is opt-in and never includes direct',()=>{
 const input={services:['openai'],protocol:'auto'}
 assert.throws(()=>config(input,{amneziawg,vless}))
 const c=config(input,sample)
 assert.deepEqual(c['proxy-groups'][0].proxies,['AmneziaWG','VLESS'])
 assert.equal(c['proxy-groups'][0].type,'fallback')
 assert.equal(c['proxy-groups'][0].url,sample.healthURL)
})
test('route files cannot add hosts, specify upstream credentials or enable TUN',()=>{
 assert.deepEqual(select({services:['openai'],tun:true,gateway:'unknown'}),['openai'])
 for(const services of [[],[''],['__proto__'],['anthropic','other'],['MATCH,DIRECT'],'openai']) assert.throws(()=>select({services}))
})
