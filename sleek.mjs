#!/usr/bin/env node
import { providerStatus } from './diagnose.mjs'
import { prepareHealth } from './path-health.mjs'
import { attachXray, xrayPair } from './xray.mjs'
import { loadGateway, trustedEngine, engineEnv } from './managed.mjs'
import { phoneProfile } from './phone.mjs'
import { prepareRules } from './providers.mjs'
import { countryCode, locate } from './country.mjs'
import { authorize } from './config.mjs'
import { mobileLink } from './mobile.mjs'
import { mkdirSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { select, config, routing } from './config.mjs'

import { compact, launchPlan } from './tools.mjs'
import { connect } from 'node:net'
import { clientList } from './agents.mjs'
import { preflight, privacyCommand } from './privacy-check.mjs'
import { geminiTelemetry, manageHooks, saverEnabled } from './hooks.mjs'
import { privacyHint } from './privacy-profiles.mjs'
import { compactBash } from './saver.mjs'
import { recordSavings } from './savings.mjs'
import { openPrivacy } from './privacy-server.mjs'
import { once } from 'node:events'
async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'diagnose') {
    if (args.length !== 1) throw Error('Usage: sleek diagnose HTTP_STATUS')
    return console.log(providerStatus(args[0]))
  }
  if (command === 'privacy') return console.log(privacyCommand(args))
  if (command === 'clients') return console.log(clientList())
  if (command === 'hooks') return console.log(await manageHooks(args))
  if (command === 'save') {
    if (args.length) throw Error('Pipe diagnostic text into sleek save.')
    const bytes = readFileSync(0)
    const text = bytes.toString('utf8')
    if (bytes.length > 4194304 || !Buffer.from(text).equals(bytes))
      return void process.stdout.write(bytes)
    const result = compact(text)
    process.stdout.write(result)
    console.error('Local filter saved ' + (bytes.length - Buffer.byteLength(result)) + ' bytes.')
    return
  }
  if (command === 'launch') {
    const flags = new Set()
    while (['--relay', '--privacy', '--redact', '--restore-output'].includes(args[0])) flags.add(args.shift())
    const relay = flags.has('--relay')
    const app = args.shift()
    const redact = flags.has('--redact')
    const check = flags.has('--privacy')
    if (check) console.error(preflight(app, args))
    if (flags.has('--restore-output') && !redact) throw Error('Use --restore-output with --redact.')
    if (relay) {
      const socket = connect(17890, '127.0.0.1')
      try {
        await once(socket, 'connect')
      } catch {
        throw Error('Start the Sleek Agent manual relay first.')
      } finally {
        socket.destroy()
      }
    }
    const privacy = redact ? await openPrivacy({
      display: process.stdout.isTTY || flags.has('--restore-output'),
      compactBash: data => saverEnabled('claude') && compactBash(data, (before, after) => recordSavings('claude', before, after)),
    }) : null
    try {
      const plan = launchPlan(app, relay, process.env, { redact, privacy: check, args, socket: privacy?.path })
      if (check || redact) console.error(privacyHint(app))
      if (app === 'gemini' && check) {
        try { console.error(geminiTelemetry()) }
        catch { console.error('Could not confirm Gemini usage statistics. Review your user profile.') }
      } else if (app === 'gemini') {
        console.error('Gemini usage statistics are separate. Check them with sleek privacy telemetry-status gemini.')
      }
      if (relay) {
        console.error('Relay mode sets HTTP and HTTPS proxies for this launch. Verify the listener and any existing network policy. Sign-in and API traffic can take different routes.')
      }
      const child = spawn(plan.command, plan.args, { stdio: 'inherit', env: plan.env, shell: false })
      const forward = signal => child.kill(signal)
      const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
      for (const sig of signals) process.on(sig, forward)
      try {
        const [status, signal] = await once(child, 'exit')
        process.exitCode = status ?? (signal === 'SIGINT' ? 130 : 1)
      } finally {
        for (const sig of signals) process.off(sig, forward)
      }
    } finally {
      privacy?.close()
    }
    return
  }
  const tun = !args.includes('--relay')
  const flags = args.filter(a=>a.startsWith('--'))
  const files = args.filter(a=>!a.startsWith('--'))
  const values = key=>flags.filter(a=>a.startsWith('--'+key+'=')).map(a=>a.slice(key.length+3))
  const apps = values('app')
  const modes = flags.filter(a=>['--full','--apps','--smart'].includes(a)||a.startsWith('--domains='))
  const platform = values('platform')[0]
  const mode = modes[0]?.startsWith('--domains=') ? 'custom' : modes[0]?.slice(2) || 'agent'
  if (modes.length>1 || flags.some(a=>!['--relay','--tun','--expanded',...modes].includes(a) &&
      !/^--(platform|app|direct-country)=.+$/.test(a)) ||
      (platform && command!=='mobile') || values('platform').length>1 || values('direct-country').length>1 ||
      (apps.length && !['apps','smart'].includes(mode))) throw Error('Check routing flags.')
  const code = values('direct-country')[0]
  const local = {mode, apps, expanded:flags.includes('--expanded'), domains:values('domains')[0]?.split(','),
    country:code && countryCode(code.toUpperCase())}
  if (command==='country') {
    const detected = await locate()
    console.log(detected ? 'Optional bypass for this network: --direct-country='+detected : 'Country unavailable. No bypass selected.')
    return
  }
  if (command === 'mobile') {
    if (files.length !== 2 || (!platform && flags.length) || flags.includes('--relay') || flags.includes('--tun'))
      throw Error('Usage: sleek mobile profile.json output.txt [--platform=android|ios]')
  } else if (command === 'router') {
    if (tun || files.length !== 2 || args.includes('--tun'))
      throw new Error('Usage: sleek router profile.json output.yaml --relay')
  } else if (!['routes', 'check', 'start'].includes(command) || files.length > 1) {
    throw new Error('Usage: sleek routes|check|start [profile.json] [--relay]')
  }
  const profile = files.length
    ? JSON.parse(readFileSync(files[0], 'utf8'))
    : { services: ['anthropic', 'openai'] }
  const services = select(profile)
  if (!['amneziawg', 'auto', 'vless', 'reality'].includes(profile.protocol ?? 'amneziawg'))
    throw new Error('Unknown protocol')
  const secret = process.env.SLEEK_GATEWAYS
  const lease = command !== 'routes' && secret ? loadGateway(secret) : undefined
  if (lease?.expires && lease.profile.backupHealthURL && process.platform !== 'win32')
    profile.protocol ??= 'auto'
  const protocol = profile.protocol ?? 'amneziawg'
  if (command !== 'mobile') for (const rule of routing(services, local)) console.log(rule.replace(/,Agent$/, ' → ' + protocol))
  if (command === 'routes') return
  if (!lease) throw new Error('Set SLEEK_GATEWAYS to your private gateway file.')
  lease.check()
  authorize(lease,mode)
  if (lease.expires && ['mobile', 'router'].includes(command))
    throw Error('Managed profiles cannot be exported. Enroll the destination device separately.')
  if (command === 'mobile') {
    if (protocol !== 'reality') throw Error('Select reality for a single mobile connection.')
    const content = platform ? JSON.stringify(phoneProfile(profile,lease.profile,{...local,platform}),null,2) : mobileLink(lease.profile)
    writeFileSync(files[1], content, { flag: 'wx', mode: 0o600 })
    console.log('Private connection written. Import on one device, then remove the file.')
    return
  }
  local.live = command !== 'router'
  const options = config(profile, lease.profile, tun, local)
  if (command === 'router') {
    const i = options.proxies.findIndex((p) => p['reality-opts'])
    if (i !== -1) {
      const { spec, proxy } = xrayPair(options.proxies[i], 17891)
      options.proxies[i] = proxy
      mkdirSync(files[1], { mode: 0o700 })
      try {
        for (const [name, data] of [
          ['xray.json', spec],
          ['mihomo.yaml', options],
        ])
          writeFileSync(join(files[1], name), JSON.stringify(data), { flag: 'wx', mode: 0o600 })
      } catch (error) {
        throw Error('Router export incomplete. Remove the new private directory before retrying.')
      }
      console.log('Private router directory created. Start Xray before Mihomo. Both bind to loopback.')
      return
    }
    writeFileSync(files[1], JSON.stringify(options), { flag: 'wx', mode: 0o600 })
    console.log('Private router config written. Keep this file secret.')
    return
  }
  const dir = mkdtempSync(join(tmpdir(), 'sleek-'))
  let bridge, watchdog, closeRules, checks
  try {
    closeRules = await prepareRules(options,dir,services,local.expanded,console.error)
    const core = lease.expires ? trustedEngine(lease, 'mihomo') : 'mihomo'
    bridge = await attachXray(
      options,
      options.proxies.some((p) => p['reality-opts']) ? trustedEngine(lease, 'xray') : undefined,
    )
    lease.check()
    checks = prepareHealth(options, dir, lease, console.error)
    const path = join(dir, 'config.yaml')
    writeFileSync(path, JSON.stringify(options), { flag: 'wx', mode: 0o600 })
    const flags = ['-d', dir, '-f', path]
    if (command === 'check') flags.push('-t')
    else console.log(tun ? 'Automatic TUN requested' : 'Local proxy requested on http://127.0.0.1:17890')
    const child = spawn(core, flags, { stdio: lease.expires ? 'ignore' : 'inherit', env: engineEnv() })
    if (command === 'start') checks?.start()
    watchdog = setInterval(() => {
      try {
        lease.check()
      } catch {
        child.kill('SIGKILL')
        bridge?.kill()
      }
    }, 1000)
    bridge?.once('exit', () => child.kill())
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => child.kill(sig))
    process.exitCode = await new Promise((resolve, reject) => {
      child.on('error', () => reject(new Error('Cannot start mihomo. Check your PATH.')))
      child.on('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)))
    })
  } finally {
    checks?.stop()
    closeRules?.()
    clearInterval(watchdog)
    bridge?.kill()
    rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error instanceof SyntaxError ? 'Invalid JSON profile' : error.message)
  process.exitCode = 1
})
