import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { locate, countryCode } from './country.mjs'
import { phoneProfile } from './phone.mjs'
import { routing, authorize, config } from './config.mjs'
import { verified, providerHosts } from './providers.mjs'

const gateway = {reality:{server:'8.8.8.8',port:443,servername:'gateway.example.com',
  uuid:'11111111-1111-4111-8111-111111111111',shortId:'ab12',publicKey:'A'.repeat(43)}}
const choice = {services:['openai'],protocol:'reality'}

test('suggestions require a supported country and fail safely',async()=>{
  assert.equal(await locate(async()=>new Response('ip=192.0.2.1\nloc=JP\n')), 'JP')
  for (const value of ['XX','T1','UK','cn','JP,DIRECT','../US','']) {
    assert.equal(await locate(async()=>new Response('loc='+value)),null)
    assert.throws(()=>countryCode(value))
  }
  assert.equal(await locate(async()=>{ throw Error() }),null)
})
test('country exception is local, precedes scope and never expands a route from a file',()=>{
  const imported = {...choice,country:'CN',mode:'full',expanded:true,apps:['bad']}
  const base=config(imported,gateway)
  assert.deepEqual(base.rules,['DOMAIN,api.openai.com,Agent','DOMAIN,api.openai.com,REJECT','MATCH,DIRECT'])
  assert.equal(base['rule-providers'],undefined)
  for (const country of ['CN','HK','US']) {
    const c=config(choice,gateway,true,{mode:'full',country})
    assert.equal(c.rules.includes('RULE-SET,geosite,DIRECT'),country==='CN')
    assert.deepEqual(c.rules.slice(-3),['RULE-SET,geoip,DIRECT,no-resolve','MATCH,Agent','MATCH,REJECT'])
    assert.ok(c['rule-providers'].geoip.url.endsWith('/'+country.toLowerCase()+'.mrs'))
  }
  const detected=config(choice,gateway,true,{country:'CN',countryDomains:false})
  assert.equal(detected['rule-providers'].geosite,undefined)
  assert.equal(detected.rules[0],'RULE-SET,geoip,DIRECT,no-resolve')
  assert.throws(()=>config(choice,gateway,true,{country:'../cn'}))
})
test('signed host lists stay scoped and tampering is rejected',()=>{
  const data=JSON.parse(readFileSync(new URL('./providers.signed.json',import.meta.url)))
  assert.ok(verified(JSON.stringify(data)).revision)
  assert.throws(()=>verified(JSON.stringify({...data,payload:'e30'})))
  assert.deepEqual(providerHosts(['anthropic'],false),['api.anthropic.com'])
  assert.ok(providerHosts(['anthropic'],true).includes('claude.ai'))
  assert.ok(!providerHosts(['anthropic'],true).includes('chatgpt.com'))
})
test('smart routing matches only the chosen bundle and adds provider destinations',()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'app-test-')))
  try {
    const app=join(dir,'Test (QA)+.app')
    mkdirSync(app+'/Contents/MacOS',{recursive:true})
    const rules=routing(['openai'],{mode:'smart',apps:[app],live:true})
    const regex=new RegExp(rules[0].split(',')[1])
    assert.ok(regex.test(app+'/Contents/Frameworks/Helper'))
    assert.ok(!regex.test(app+'.copy/Contents/Helper'))
    assert.deepEqual(rules.slice(1),['RULE-SET,ai,Agent','MATCH,DIRECT'])
    assert.throws(()=>routing(['openai'],{mode:'apps',apps:[]}))
    assert.throws(()=>config(choice,gateway,false,{mode:'apps',apps:[app]}))
  } finally {rmSync(dir,{recursive:true,force:true})}
})
test('managed app and custom routing require general access',()=>{
  for (const mode of ['full','apps','smart','custom']) {
    for(const plan of [undefined,'agent','other']) assert.throws(()=>authorize({expires:1,plan},mode))
    for(const plan of ['full','pro']) authorize({expires:1,plan},mode)
  }
})
test('Android apps alone use OS selection, smart routing includes other apps and iOS refuses app rules',()=>{
  const args={platform:'android',apps:['org.example.app'],country:'JP'}
  const apps=phoneProfile(choice,gateway,{...args,mode:'apps'})
  assert.deepEqual(apps.inbounds[0].include_package,args.apps)
  assert.equal(apps.route.final,'agent')
  const smart=phoneProfile(choice,gateway,{...args,mode:'smart'})
  assert.equal(smart.inbounds[0].include_package,undefined)
  assert.equal(smart.route.rules[2].outbound,'direct')
  assert.deepEqual(smart.route.rules[3].package_name,args.apps)
  assert.equal(smart.route.final,'direct')
  assert.throws(()=>phoneProfile(choice,gateway,{...args,platform:'ios',mode:'smart'}))
  assert.throws(()=>phoneProfile(choice,gateway,{...args,apps:[],mode:'apps'}))
  assert.equal(phoneProfile(choice,gateway,{platform:'ios',mode:'full'}).route.final,'agent')
})
