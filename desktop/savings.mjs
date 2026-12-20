import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { agents, savers } from '../agents.mjs'
import { hookScript, hookStatus, manageHooks } from '../hooks.mjs'
import { readSavings, resetSavings } from '../savings.mjs'

function detected(app) {
  // Finder launches don't normally inherit the user's shell PATH. Look for files
  // in common install locations without running the tools or sourcing a shell.
  const home = homedir()
  const dirs = [
    ...(process.env.PATH || '').split(delimiter),
    join(home, '.local', 'bin'), join(home, '.npm-global', 'bin'), join(home, '.bun', 'bin'),
  ]
  if (process.platform === 'win32') {
    if (process.env.APPDATA) dirs.push(join(process.env.APPDATA, 'npm'))
  } else dirs.push('/opt/homebrew/bin', '/usr/local/bin')
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  return dirs.filter(isAbsolute).some(dir => extensions.some(ext => {
    try {
      const path = join(dir, app + ext)
      accessSync(path, constants.X_OK)
      return statSync(path).isFile()
    } catch { return false }
  }))
}

export function savingsDashboard() {
  const apps = savers.map(id => {
    const app = { id, name: agents[id] }
    try {
      return { ...app, detected: detected(id), ...hookStatus(id) }
    } catch {
      return { ...app, unavailable: true }
    }
  })
  try {
    return { apps, totals: readSavings() }
  } catch {
    return { apps, totals: null }
  }
}

async function checkRuntime() {
  // Test our own bundled helper before editing settings. Never execute a
  // command supplied by a profile or the renderer.
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [hookScript, '--check'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      timeout: 5000, windowsHide: true,
    })
    if (stdout === 'ready') return
  } catch {}
  throw Error('Sleek couldn’t start token saving. Reopen Sleek in its permanent location and try again.')
}

let busy = false
export async function updateSavings({ action, id } = {}) {
  if (busy) throw Error('Wait for the current change to finish.')
  busy = true
  try {
    if (action === 'reset') {
      resetSavings()
      return 'Savings totals cleared on this computer.'
    }
    if (!savers.includes(id) || !['install', 'on', 'off', 'uninstall'].includes(action))
      throw Error('Choose a supported app and action.')
    if (action === 'install' && id !== 'gemini') await checkRuntime()
    const status = hookStatus(id)
    if (action === 'install' && (status.configured || !(status.profile || detected(id))))
      throw Error('Open the app once, then check again.')
    if (status.blocked && action !== 'uninstall') throw Error('Your app settings prevent automatic savings.')
    const result = await manageHooks([action, id])
    if (status.native) return 'Restart Gemini CLI to apply changes.'
    const name = agents[id]
    if (action === 'uninstall') return result.includes('removed locally')
      ? name + ' removed locally. Remove the remaining link in your account.'
      : 'Removed from ' + name + '. Restart the app to finish.'
    if (action === 'install') return 'Restart ' + name + '. ' + (id === 'codex'
      ? 'Open /hooks in Codex and review both Sleek commands.'
      : 'Approve Sleek if prompted.')
    return 'Automatic savings turned ' + action + ' for ' + name + '.'
  } finally { busy = false }
}
