import { attachXray } from '../xray.mjs'
import { pair, pilotConfig, probe } from './pilot.mjs'
let pilot = false
let starting = false, quitting = false
import { childEnv, compact, launchPlan } from '../tools.mjs'
import { app, BrowserWindow, dialog, ipcMain, clipboard } from 'electron'
import { spawn } from 'node:child_process'
import { join, basename } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import QR from 'qrcode'
import { config, select } from '../config.mjs'
import { readGateways } from '../import.mjs'
import { target } from './targets.mjs'
const dir = fileURLToPath(new URL('.', import.meta.url))
let win,
  privateData,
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
  if (!child) return
  stopping = true
  const proc = child
  proc.kill()
  setTimeout(() => {
    if (child === proc) proc.kill('SIGKILL')
  }, 3000).unref()
}
async function handle(e, op, input) {
  if (e.senderFrame !== win.webContents.mainFrame) throw Error('Invalid sender')
  if (op === 'command') {
    const redact = input.redact === true
    const plan = launchPlan(input.app, input.relay, {}, { redact })
    const flags = (input.relay ? '--relay ' : '') + (redact ? '--redact ' : '')
    return clipboard.writeText('sleek launch ' + flags + plan.command)
  }
  if (op === 'filter' || op === 'copy-log') {
    if (typeof input !== 'string' || input.length > 150000)
      throw Error('Paste up to 150,000 characters.')
    if (op === 'copy-log') return clipboard.writeText(input)
    const text = compact(input)
    return { text, saved: Buffer.byteLength(input) - Buffer.byteLength(text) }
  }
  if (op === 'stop') return stop()
  if (op === 'share') {
    const t = target(input.device, input.services)
    if (input.copy) clipboard.writeText(t.url)
    return { ...t, qr: await QR.toDataURL(t.url, { width: 208, margin: 3 }) }
  }
  if (op === 'copy') return clipboard.writeText('http://127.0.0.1:17890')
  if (child || starting) throw Error('Stop the current session first.')
  if (op === 'pair') {
    const profile = await pair(input)
    if (child || starting) throw Error('Stop the current session first.')
    privateData = profile
    pilot = true
    return true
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
      const raw = readFileSync(file, 'utf8')
      if (op === 'choose') {
        const g = readGateways(raw)
        if (!g.amneziawg && !g.vless && !g.reality) throw Error()
        pilot = false
        privateData = g
        return basename(file)
      }
      const p = JSON.parse(raw)
      if (!['amneziawg', 'auto', 'vless','reality'].includes(p.protocol || 'amneziawg')) throw Error()
      return { services: select(p), protocol: p.protocol || 'amneziawg' }
    } catch {
      throw Error('Invalid profile. Check the file type and supported fields.')
    }
  }
  if (op !== 'start' || !privateData) throw Error('Import your private gateway first.')
  if (!existsSync(exe)) throw Error('Install Mihomo in ~/.config/sleekagent/bin first.')
  let cfg
  try {
    const local = { mode: input.mode, domains: input.domains }
    cfg = pilot ? pilotConfig(privateData) : config(
      local.mode === 'agent' ? input : { ...input, services: ['openai'] },
      privateData,
      input.relay !== true,
      local,
    )
  } catch {
    throw Error('Profile does not support the selected protocol.')
  }
  if (pilot) {
    if (!input.relay || input.protocol !== 'amneziawg')
      throw Error('The local pilot needs manual relay mode.')
  }
  if (cfg.tun.enable && cfg.proxies.some(p => p['reality-opts']))
    throw Error('Enable manual relay mode for Xray.')
  const folder = mkdtempSync(join(tmpdir(), 'sleek-desktop-'))
  const file = join(folder, 'config.yaml')
  let bridge
  starting = true
  try {
    bridge = await attachXray(cfg)
    if (quitting || !win || win.isDestroyed()) throw Error()
    writeFileSync(file, JSON.stringify({ ...cfg, 'log-level': 'info' }), { mode: 0o600, flag: 'wx' })
    stopping = false
    const proc = (child = spawn(exe, ['-d', folder, '-f', file], {
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }))
    report('Starting local engine…')
    let ready = false,
      failed = false
    let heartbeat
    let initialAttempts = 3
    const verify = async () => {
      const valid = await probe(privateData.amneziawg.ip)
      if (proc !== child || stopping) return
      if (!valid && --initialAttempts > 0) {
        heartbeat = setTimeout(verify, 300)
        return
      }
      if (!valid) {
        failed = true
        stop()
        return
      }
      initialAttempts = 0
      report(bridge ? 'Verified · local gateway' : 'Verified · local AmneziaWG tunnel')
      heartbeat = setTimeout(verify, 5000)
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
      clearTimeout(heartbeat)
      clearTimeout(timer)
      bridge?.kill()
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
    bridge?.kill()
    rmSync(folder, { recursive: true, force: true })
    throw Error('Engine startup failed. Check the required binaries in ~/.config/sleekagent/bin.')
  } finally {
    starting = false
    if (quitting && !child) app.quit()
  }
}
app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 960,
    height: 740,
    minWidth: 760,
    minHeight: 660,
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
