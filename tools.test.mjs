import {test} from 'node:test'
import assert from 'node:assert/strict'
import {launchPlan,compact} from './tools.mjs'
test('explicit proxy only in child process, no arbitrary launch targets',()=>{
 const env={https_proxy:'http://old',PATH:'bin',NO_PROXY:'internal.local'}
 for(const app of ['claude','codex','agy']){
  const child=launchPlan(app,true,env)
  assert.equal(child.env.https_proxy,'http://127.0.0.1:17890')
  assert.equal(child.env.HTTPS_PROXY,child.env.https_proxy)
  assert.equal(child.env.NO_PROXY,'localhost,127.0.0.1,::1,internal.local')
  assert.equal(child.command,app)
  const direct=launchPlan(app,false,env).env
  assert.equal(direct.https_proxy,env.https_proxy)
  assert.equal(direct.HTTPS_PROXY,undefined)
  assert.equal(direct.NO_PROXY,env.NO_PROXY)
 }
 assert.equal(env.NO_PROXY,'internal.local')
 assert.throws(()=>launchPlan('agy',true,{NO_PROXY:'*'}))
 assert.throws(()=>launchPlan('sh',true,env))
})
test('local filter shortens repeated output and preserves error context',()=>{
 const repeated='waiting for build results\n'.repeat(30)
 const errors='ERROR 123\n'.repeat(5)
 const raw=repeated+errors+'\x1b[32mfinished\x1b[0m\n'
 const out=compact(raw)
 assert.ok(out.includes('30')&&out.includes(errors)&&out.endsWith('finished\n'))
 assert.ok(out.length<raw.length)
 assert.equal(compact('line\nline\n'),'line\nline\n')
 assert.equal(compact('abc\x00xyz'),'abc\x00xyz')
})
