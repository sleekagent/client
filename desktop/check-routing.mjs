// Headless renderer test. No gateway, system VPN, external lookup or clipboard access.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {countries} from '../country.mjs'

const browser=await chromium.launch({headless:true})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(codes=>{
    window.starts=[]
    window.lookups=0
    window.sleek={status(){},feed(){},async run(op,input) {
      if(op==='routing-options') return {mac:true,countries:codes}
      if(op==='clients') return {agents:{},guides:{}}
      if(op==='share') return {qr:'',help:''}
      if(op==='choose') return {name:'test',automatic:true}
      if(op==='locate') {window.lookups++;return window.code}
      if(op==='start') window.starts.push(input)
    }}
  },Object.keys(countries))
  await page.goto(new URL('./index.html',import.meta.url).href)
  const results=await page.evaluate(async()=>{
    const byId=id=>document.getElementById(id)
    const click=id=>document.onclick({target:byId(id)})
    await click('choose')
    if(byId('protocol').value!=='auto' || byId('name').textContent!=='test') throw Error('Dual profile not selected')
    let prompts=0
    window.confirm=()=>{prompts++;return window.accept}
    for(const [country,detected,accept] of [['ask','CN',true],['ask','US',false],['ask',null,false],['','US',true],['CN','US',false]]) {
      byId('localCountry').value=country
      window.code=detected
      window.accept=accept
      await click('start')
    }
    byId('mode').value='smart'
    document.onchange({target:byId('mode')})
    return {prompts,lookups:window.lookups,starts:window.starts.map(s=>[s.country,s.countryDomains]),
      smart:!byId('byApp').hidden && !byId('services').hidden && byId('relay').disabled && byId('start').disabled}
  })
  assert.deepEqual(results,{prompts:2,lookups:3,starts:[['CN',false],['',false],['',false],['',false],['CN',true]],smart:true})
  assert.deepEqual(errors,[])
  console.log('Country prompts, overrides and smart mode passed')
} finally {await browser.close()}

