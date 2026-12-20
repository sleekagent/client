import { appBundle, authorize } from '../config.mjs'
import { locate, countries, countryCode } from '../country.mjs'
import { prepareRules } from '../providers.mjs'
const chosenApps = new Set()
import { prepareHealth } from '../path-health.mjs'
import { verifyRelay } from './health.mjs'
import { attachXray } from '../xray.mjs'
import { pair, pilotConfig, probe } from './pilot.mjs'
let pilot = false
let starting = false,
  quitting = false
import { agents, guides } from '../agents.mjs'
import { savingsDashboard, updateSavings } from './savings.mjs'
import { measure } from '../savings.mjs'
import { compact, launchPlan } from '../tools.mjs'
import { privacyHint } from '../privacy-profiles.mjs'
import { app, BrowserWindow, dialog, ipcMain, clipboard } from 'electron'
import { spawn } from 'node:child_process'
import { join, basename } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import QR from 'qrcode'
import { config, select } from '../config.mjs'
import { loadGateway, managedInstall, trustedEngine, engineEnv } from '../managed.mjs'
import { target } from './targets.mjs'
const dir = fileURLToPath(new URL('.', import.meta.url))
let win,
  privateData,
  lease,
  child,
  stopping = false
const exe = join(
  homedir(),
  '.config/sleekagent/bin',
  process.platform === 'win32' ? 'mihomo.exe' : 'mihomo',
)
const report = (msg) => {
  if (win && !win.isDestroyed()) win.webContents.send('status', { running: !!child, msg })
}
function stop() {
  if (!child || stopping) return
  stopping = true
  const proc = child
  proc.kill()
  setTimeout(() => {
    if (child === proc) proc.kill('SIGKILL')
  }, 3000).unref()
}
async function handle(e, op, input) {
  if (e.senderFrame !== win.webContents.mainFrame) throw Error('Invalid sender')
  if (op === 'clients') {
    const hints = Object.fromEntries(Object.keys({ ...agents, ...guides }).map(id => [id, privacyHint(id)]))
    return { hints, agents, guides }
  }
  if (op === 'savings') return savingsDashboard()
  if (op === 'change-savings') return updateSavings(input)
  if (op === 'command') {
    const redact = input.redact === true
    const plan = launchPlan(input.app, input.relay, {}, { redact })
    const flags = (input.relay ? '--relay ' : '') + (input.privacy === true ? '--privacy ' : '') + (redact ? '--redact ' : '')
    return clipboard.writeText('sleek launch ' + flags + plan.command)
  }
  if (op === 'filter' || op === 'copy-log') {
    if (typeof input !== 'string' || input.length > 150000)
      throw Error('Paste up to 150,000 characters.')
    if (op === 'copy-log') return clipboard.writeText(input)
    const text = compact(input)
    const counts = measure(input, text)
    return counts ? { text, ...counts } : { saved: 0 }
  }
  if (op === 'stop') return stop()
  if (op === 'share') {
    const t = target(input.device, input.services, input.expanded === true)
    if (input.copy) clipboard.writeText(t.url)
    return { ...t, qr: await QR.toDataURL(t.url, { width: 208, margin: 3 }) }
  }
  if (op === 'copy') return clipboard.writeText('http://127.0.0.1:17890')
  if (child || starting) throw Error('Stop the current session first.')
  if (op === 'routing-options') return { mac:process.platform === 'darwin', countries:Object.keys(countries) }
  if (op === 'locate' && !pilot) return locate()
  if (op === 'pick-apps' && !pilot && process.platform === 'darwin') {
    const {filePaths} = await dialog.showOpenDialog(win, {defaultPath:'/Applications',
      properties:['openFile','multiSelections'], filters:[{name:'Applications',extensions:['app']}]})
    const paths = filePaths.map(appBundle)
    for (const path of paths) chosenApps.add(path)
    return paths
  }
  if (op === 'pair') {
    if (managedInstall()) throw Error('Use the signed gateway file on a managed device.')
    const profile = await pair(input)
    if (child || starting) throw Error('Stop the current session first.')
    lease = undefined
    privateData = profile
    pilot = true
    return profile.reality ? 'auto' : 'amneziawg'
  }
  if (op === 'choose' || op === 'routes') {
    const { filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Profile', extensions: op === 'choose' ? ['json', 'conf'] : ['json'] }],
    })
    if (child || starting) throw Error('Stop the current session first.')
    if (!filePaths.length) return
    const file = filePaths[0],
      st = statSync(file)
    if (!st.isFile() || st.size > 65536) throw Error('Choose a small profile file.')
    if (op === 'choose' && process.platform !== 'win32' && st.mode & 0o077)
      throw Error('Restrict the gateway file to your user first (chmod 600).')
    try {
      if (op === 'choose') {
        const loaded = loadGateway(file)
        const g = loaded.profile
        if (!g.amneziawg && !g.vless && !g.reality) throw Error()
        pilot = false
        lease = loaded
        privateData = g
        return {name:basename(file), automatic:Boolean(loaded.expires && g.backupHealthURL && process.platform !== 'win32')}
      }
      const p = JSON.parse(readFileSync(file, 'utf8'))
      if (!['amneziawg', 'auto', 'vless', 'reality'].includes(p.protocol || 'amneziawg')) throw Error()
      return { services: select(p), protocol: p.protocol || 'amneziawg' }
    } catch {
      throw Error('Invalid profile. Check the file type and supported fields.')
    }
  }
  if (op !== 'start' || !privateData) throw Error('Import your private gateway first.')
  if (!existsSync(exe)) throw Error('Install Mihomo in ~/.config/sleekagent/bin first.')
  let cfg
  if (!pilot) authorize(lease,input.mode)
  const local = { mode: input.mode, domains: input.domains, live:true,
    expanded: input.expanded === true, countryDomains: input.countryDomains === true, country:!pilot && input.country ? countryCode(input.country) : undefined,
    apps: (input.apps || []).filter(path=>chosenApps.has(path)) }
  if (!pilot && ['apps','smart'].includes(local.mode) && local.apps.length !== input.apps.length) throw Error('Choose apps again.')
  try {
    cfg = pilot
      ? pilotConfig(privateData)
      : config(
          ['agent','smart'].includes(local.mode) ? input : { ...input, services: ['openai'] },
          privateData,
          input.relay !== true,
          local,
        )
  } catch (err) { throw Error(err.message) }
  if (pilot) {
    if (
      managedInstall() ||
      !input.relay ||
      input.protocol !== (privateData.reality ? 'auto' : 'amneziawg')
    )
      throw Error('The local pilot needs manual relay mode.')
  }
  lease?.check()
  const folder = mkdtempSync(join(tmpdir(), 'sleek-desktop-'))
  const file = join(folder, 'config.yaml')
  let bridge, closeRules, checks
  starting = true
  try {
    if (!pilot) closeRules = await prepareRules(cfg,folder,input.services,local.expanded,
      msg=>{if (!win.isDestroyed()) win.webContents.send('feed',msg)})
    trustedEngine(lease, 'mihomo')
    bridge = await attachXray(
      cfg,
      cfg.proxies.some((p) => p['reality-opts']) ? trustedEngine(lease, 'xray') : undefined,
    )
    lease?.check()
    checks = prepareHealth(cfg, folder, lease, report)
    const health = !checks && lease?.expires && input.relay ? privateData.healthURL : null
    if (health) {
      const rule = 'DOMAIN,' + new URL(health).hostname
      cfg.rules.unshift(rule + ',Agent', rule + ',REJECT')
    }
    if (quitting || !win || win.isDestroyed()) throw Error()
    writeFileSync(file, JSON.stringify({ ...cfg, 'log-level': 'info' }), { mode: 0o600, flag: 'wx' })
    stopping = false
    const proc = (child = spawn(exe, ['-d', folder, '-f', file], {
      env: engineEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }))
    report('Starting local engine…')
    let ready = false,
      failed = false
    const watchdog = setInterval(() => {
      try {
        lease?.check()
      } catch {
        failed = true
        stop()
      }
    }, 1000)
    bridge?.once('exit', () => {
      if (child === proc && !stopping) {
        failed = true
        stop()
      }
    })
    let heartbeat
    let initialAttempts = bridge ? 14 : 3
    const verify = async () => {
      const valid = await probe(privateData.amneziawg.ip, 17890, privateData.probeToken)
      if (proc !== child || stopping) return
      if (!valid && --initialAttempts > 0) {
        heartbeat = setTimeout(verify, bridge ? 800 : 300)
        return
      }
      if (!valid) {
        failed = true
        stop()
        return
      }
      initialAttempts = bridge ? 14 : 0
      report(bridge ? 'Verified · local gateway' : 'Verified · local AmneziaWG tunnel')
      heartbeat = setTimeout(verify, 5000)
    }
    const monitor = async () => {
      let ok = false
      try {
        ok = await verifyRelay(health, cfg['mixed-port'])
      } catch {}
      if (proc !== child || stopping) return
      report(ok ? 'Verified · gateway reachable' : 'Relay listening · gateway check failed')
      heartbeat = setTimeout(monitor, ok ? 30000 : 10000)
    }
    const log = (data) => {
      const line = data.toString()
      if (/level=(error|fatal)|failed to start|address already in use/i.test(line)) {
        failed = true
        stop()
        return
      }
      if (!ready && (input.relay ? /mixed.*listening/i : /tun.*listening/i).test(line)) {
        ready = true
        if (pilot) {
          verify()
          return
        }
        if (checks) {
          report('Checking both gateways…')
          checks.start()
          return
        }
        if (health) {
          report('Checking gateway…')
          monitor()
          return
        }
        report(
          input.relay
            ? 'Relay listening · gateway unverified'
            : 'Automatic routing active · gateway unverified',
        )
      }
    }
    proc.stdout.on('data', log)
    proc.stderr.on('data', log)
    proc.on('error', () => {
      failed = true
    })
    const timer = setTimeout(() => {
      if (!ready && proc === child) {
        failed = true
        stop()
      }
    }, 10000)
    proc.once('close', () => {
      checks?.stop()
      closeRules?.()
      clearTimeout(heartbeat)
      clearTimeout(timer)
      bridge?.kill()
      clearInterval(watchdog)
      child = null
      rmSync(folder, { recursive: true, force: true })
      report(
        stopping && !failed
          ? 'Disconnected'
          : pilot
            ? 'Local gateway unavailable. Check access, quota and pairing.'
            : 'Engine stopped. Check permissions, port and gateway settings.',
      )
      if (!win || win.isDestroyed()) app.quit()
    })
  } catch {
    checks?.stop()
    closeRules?.()
    bridge?.kill()
    rmSync(folder, { recursive: true, force: true })
    throw Error('Could not start. Check local rule downloads, gateway and required engines.')
  } finally {
    starting = false
    if (quitting && !child) app.quit()
  }
}
app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 390,
    height: 518,
    minWidth: 340,
    minHeight: 440,
    backgroundColor: '#f4f6fc',
    webPreferences: {
      preload: join(dir, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.session.setPermissionRequestHandler((_, __, cb) => cb(false))
  ipcMain.handle('control', handle)
  win.on('closed', () => {
    if (child) stop()
    else app.quit()
  })
  app.on('before-quit', (e) => {
    if (starting) {
      quitting = true
      e.preventDefault()
      return
    }
    if (child) {
      e.preventDefault()
      win.destroy()
      stop()
    }
  })
  await win.loadFile(join(dir, 'index.html'))
})
