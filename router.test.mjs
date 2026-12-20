import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,statSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
test('router export requires explicit relay, writes a private file once',()=>{
 const root=mkdtempSync(join(tmpdir(),'sleek-export-'))
 try{
 const key=join(root,'gateway'),profile=join(root,'profile'),out=join(root,'config.yaml')
 writeFileSync(key,JSON.stringify({vless:{server:'example.org',port:443,uuid:'12345678-1234-4321-8123-123456789abc'}}),{mode:0o600})
 writeFileSync(profile,JSON.stringify({protocol:'vless',services:['openai']}))
 const run=(...args)=>spawnSync(process.execPath,['sleek.mjs','router',profile,out,...args],{env:{...process.env,SLEEK_GATEWAYS:key}})
 assert.notEqual(run().status,0)
 assert.equal(run('--relay').status,0)
 assert.notEqual(run('--relay').status,0)
 const data=JSON.parse(readFileSync(out))
 assert.equal(data.tun.enable,false)
 assert.equal(data['allow-lan'],false)
 assert.equal(data['mixed-port'],17890)
 if(process.platform!=='win32')assert.equal(statSync(out).mode&0o077,0)
 }finally{rmSync(root,{recursive:true,force:true})}
})
