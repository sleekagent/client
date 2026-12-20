#!/usr/bin/env node
import { attachXray } from './xray.mjs'
import { readGateways } from './import.mjs'
import { statSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { select, config, routing } from './config.mjs'

import {childEnv,compact,launchPlan} from './tools.mjs'
import {connect} from 'node:net'
import {once} from 'node:events'
async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'save') {
    if (args.length) throw Error('Pipe diagnostic text into sleek save.')
    const bytes=readFileSync(0)
    const text=bytes.toString('utf8')
    if (bytes.length>4194304 || !Buffer.from(text).equals(bytes)) return void process.stdout.write(bytes)
    const result=compact(text)
    process.stdout.write(result)
    console.error('Local filter saved '+(bytes.length-Buffer.byteLength(result))+' bytes.')
    return
  }
  if (command === 'launch') {
    const flags = new Set()
    while (args[0] === '--relay' || args[0] === '--redact') flags.add(args.shift())
    const relay = flags.has('--relay')
    const app = args.shift()
    const plan = launchPlan(app, relay, process.env, { redact: flags.has('--redact'), args })
    if(relay){
      const socket=connect(17890,'127.0.0.1')
      try{await once(socket,'connect')}catch{throw Error('Start the Sleek Agent manual relay first.')}finally{socket.destroy()}
    }
    const child=spawn(plan.command,plan.args,{stdio:'inherit',env:plan.env,shell:false})
    const [status,signal]=await once(child,'exit')
    process.exitCode=status??(signal==='SIGINT'?130:1)
    return
  }
  const tun = !args.includes('--relay')
  const modes=args.filter(a=>a==='--full'||a.startsWith('--domains='))
  if(modes.length>1)throw Error('Choose one routing mode.')
  const local=modes[0]==='--full'?{mode:'full'}:modes.length?{mode:'custom',domains:modes[0].slice(10).split(',')}:{mode:'agent'}
  const files = args.filter((a) => a !== '--tun' && a !== '--relay'&&!modes.includes(a))
  if (command === 'router') {
    if (tun || files.length !== 2 || args.includes('--tun'))
      throw new Error('Usage: sleek router profile.json output.yaml --relay')
  } else if (!['routes', 'check', 'start'].includes(command) || files.length > 1) {
    throw new Error('Usage: sleek routes|check|start [profile.json] [--relay]')
  }
  const profile = files.length
    ? JSON.parse(readFileSync(files[0], 'utf8'))
    : { services: ['anthropic','openai'] }
  const services = select(profile)
  const protocol = profile.protocol ?? 'amneziawg'
  if (!['amneziawg', 'auto', 'vless','reality'].includes(protocol)) throw new Error('Unknown protocol')
  for(const rule of routing(services,local)) console.log(rule.replace(/,Agent$/, ' → '+protocol))
  if (command === 'routes') return
  const secret = process.env.SLEEK_GATEWAYS
  if (!secret) throw new Error('Set SLEEK_GATEWAYS to your private gateway file.')
  const stat = statSync(secret)
  if (!stat.isFile() || stat.size > 65536 || (process.platform !== 'win32' && stat.mode & 0o077))
    throw new Error('Use a private file readable only by you (chmod 600).')
  const options = config(profile, readGateways(readFileSync(secret, 'utf8')), tun,local)
  if (command === 'router') {
    if (options.proxies.some(p => p['reality-opts'])) throw Error('Xray needs the desktop or CLI relay.')
    writeFileSync(files[1], JSON.stringify(options), {flag:'wx', mode:0o600})
    console.log('Private router config written. Keep this file secret.')
    return
  }
  const dir = mkdtempSync(join(tmpdir(), 'sleek-'))
  let bridge
  try {
    bridge = await attachXray(options)
    const path = join(dir, 'config.yaml')
    writeFileSync(path, JSON.stringify(options), { flag: 'wx', mode: 0o600 })
    const flags = ['-d', dir, '-f', path]
    if (command === 'check') flags.push('-t')
    else
      console.log(
        tun ? 'Automatic TUN requested' : 'Local proxy requested on http://127.0.0.1:17890',
      )
    const child = spawn('mihomo', flags, { stdio: 'inherit', env: childEnv() })
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => child.kill(sig))
    process.exitCode = await new Promise((resolve, reject) => {
      child.on('error', () => reject(new Error('Cannot start mihomo. Check your PATH.')))
      child.on('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)))
    })
  } finally {
    bridge?.kill()
    rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error instanceof SyntaxError ? 'Invalid JSON profile' : error.message)
  process.exitCode = 1
})
