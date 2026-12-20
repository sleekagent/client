import { homedir } from 'node:os'
import { dirname, join, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync, lstatSync, renameSync, rmSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { agents, savers } from './agents.mjs'

const root = join(homedir(), '.config', 'sleekagent', 'hooks')
const stateFile = app => join(root, app + '.json')
function runtimeFile(state) {
  if (!/^[a-f0-9-]{36}$/.test(state.id)) throw Error('Invalid installation record.')
  return join(root, state.id + '.active')
}

function configPath(app) {
  if (app === 'codex') return join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'hooks.json')
  if (app === 'claude') return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json')
  return join(homedir(), '.gemini', 'settings.json')
}

function load(path, secret = false) {
  try {
    const st = lstatSync(path)
    if (!st.isFile() || st.size > 4194304 || (process.platform !== 'win32' &&
        (st.uid !== process.getuid() || (secret && (st.mode & 0o077))))) throw Error()
    const obj = JSON.parse(readFileSync(path, 'utf8'))
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error()
    return obj
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw Error('Expected a regular, owned JSON file. Check permissions and syntax before continuing.')
  }
}

function store(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

function definition(app) {
  const script = fileURLToPath(new URL('./saver-hook.mjs', import.meta.url))
  const paths = [process.execPath, script]
  if (paths.some(path => /["`$!%\r\n]/.test(path))) throw Error('Choose a simple installation path for Sleek and Node.')
  const handler = { type: 'command', command: paths.map(path => '"' + path + '"').join(' ') + ' ' + app, timeout: app === 'gemini' ? 5000 : 5 }
  return {
    SessionStart: { hooks: [handler] },
    [app === 'gemini' ? 'AfterTool' : 'PostToolUse']: {
      matcher: app === 'gemini' ? '^run_shell_command$' : '^Bash$', hooks: [handler],
    },
  }
}

function settings(app, state) {
  const path = configPath(app)
  if (!isAbsolute(path) || (state && state.path !== path)) throw Error('Use the original absolute client config directory.')
  const config = load(path) ?? {}
  const hooks = config.hooks ?? {}
  if (typeof hooks !== 'object' || Array.isArray(hooks)) throw Error('Unsupported hooks configuration.')
  const groups = state?.groups ?? definition(app)
  const entries = Object.entries(groups)
  if (entries.some(([key]) => hooks[key] !== undefined && !Array.isArray(hooks[key])))
    throw Error('Unexpected hook group. Settings left unchanged.')
  const matches = (key, group) => (hooks[key] ?? []).some(item => isDeepStrictEqual(item, group))
  return {
    path, groups, installed: entries.every(([key, group]) => matches(key, group)),
    update(install) {
      for (const [key, group] of entries) {
        if (install) {
          if (!matches(key, group)) (hooks[key] ??= []).push(group)
        } else if (matches(key, group)) {
          hooks[key] = hooks[key].filter(item => !isDeepStrictEqual(item, group))
          if (!hooks[key].length) delete hooks[key]
        }
      }
      if (Object.keys(hooks).length) config.hooks = hooks
      else delete config.hooks
      store(path, config)
    },
  }
}

function originOf(value) {
  const url = new URL(value)
  if (url.origin !== value || !(url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
    throw Error('Use the HTTPS origin shown in your account, or the local pilot.')
  return url.origin
}

async function account(origin, path, body) {
  const res = await fetch(originOf(origin) + '/api/' + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2500),
    headers: { 'content-type':'application/json', origin }, body: JSON.stringify(body),
  })
  if (!res.ok) throw Error('Check the account link or generate a new setup code.')
  return res.json()
}

// Only the session-start hook contacts Sleek. No hook input accompanies the device token.
export async function syncSaver(app) {
  const state = load(stateFile(app), true)
  if (!state?.origin) return
  const path = runtimeFile(state)
  rmSync(path, { force: true })
  const { enabled } = await account(state.origin, 'hook-sync', { token: state.token })
  if (enabled === true) store(path, { enabled: true })
}
export function saverEnabled(app) {
  try {
    const state = load(stateFile(app), true)
    return !!state && (state.origin ? load(runtimeFile(state), true)?.enabled === true : state.enabled === true)
  } catch { return false }
}

async function readCode() {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false })
  try {
    const code = (await rl.question('Paste the one-time Token Saver code from your account: ')).trim()
    if (!/^[0-9a-f]{32}$/i.test(code)) throw Error('Expected a 32-character setup code.')
    return code.toLowerCase()
  } finally { rl.close() }
}

export async function manageHooks([action, app, flag, origin, ...rest]) {
  if (!savers.includes(app) || !['install','status','on','off','uninstall'].includes(action) ||
      rest.length || (flag !== undefined && (action !== 'install' || flag !== '--account' || !origin)))
    throw Error('Usage: sleek hooks install|status|on|off|uninstall claude|codex|gemini [--account https://your-account-site]')
  const file = stateFile(app)
  if (origin) originOf(origin)
  // Wait for the person at the terminal before reading or merging client settings.
  const code = origin ? await readCode() : null
  const old = load(file, true)
  const config = settings(app, old)
  const name = agents[app] + ' Token Saver'
  if (action === 'status') {
    if (!old || !config.installed) return name + ' · not installed'
    if (old.origin) return name + ' · installed · account ' + old.id.slice(0, 8) + ' · ' + (saverEnabled(app) ? 'on at last sync' : 'off or awaiting sync')
    return name + ' · installed · ' + (old.enabled ? 'on' : 'off')
  }
  if (action === 'install') {
    if (old?.origin && origin) throw Error('Uninstall before changing linked accounts.')
    const state = old ? { ...old } : { id:randomUUID(), enabled:true, path:config.path, groups:config.groups }
    const before = load(config.path)
    if (!config.installed) config.update(true)
    const installed = load(config.path)
    try {
      if (origin) {
        state.origin = origin
        state.token = randomBytes(32).toString('hex')
        state.enabled = false
      }
      store(file, state)
      if (origin) {
        const linked = await account(origin, 'hook-link', { code, client:app, id:state.id, token:state.token })
        if (linked.ok !== true) throw Error('Could not confirm account link.')
      }
    } catch (e) {
      if (isDeepStrictEqual(load(file, true), state)) {
        if (old) store(file, old)
        else rmSync(file, {force:true})
      }
      // Another program may have saved new settings during the account request.
      if (!config.installed && isDeepStrictEqual(load(config.path), installed)) {
        if (before) store(config.path, before)
        else rmSync(config.path, {force:true})
      }
      throw e
    }
    return name + ' · installed · ' + state.id.slice(0,8) + '. Restart the client.' +
      (app === 'codex' ? ' Review both commands in /hooks before use.' : '')
  }
  if (!old) throw Error('Token Saver is not installed for this client.')
  if (action === 'uninstall') {
    config.update(false)
    rmSync(file)
    rmSync(runtimeFile(old), { force:true })
    if (old.origin) {
      try { await account(old.origin, 'hook-remove', {token:old.token}) }
      catch { return name + ' removed locally. Remove its link in your account.' }
    }
    return name + ' removed.'
  }
  if (!config.installed) throw Error('Reinstall missing hooks first.')
  if (old.origin) throw Error('Use the on/off switch in your linked account.')
  store(file, { ...old, enabled:action === 'on' })
  return name + ' · ' + action
}
