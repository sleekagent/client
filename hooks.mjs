import { homedir } from 'node:os'
import { dirname, join, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, renameSync, rmSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { agents, savers } from './agents.mjs'
import { promptEvents } from './privacy-profiles.mjs'

const root = join(homedir(), '.config', 'sleekagent', 'hooks')
const stateFile = app => join(root, app + '.json')
function runtimeFile(state) {
  if (!/^[a-f0-9-]{36}$/.test(state.id)) throw Error('Invalid installation record.')
  return join(root, state.id + '.active')
}

function configPath(app) {
  if (app === 'agy') return join(homedir(), '.gemini', 'config', 'hooks.json')
  if (app === 'qwen') return join(homedir(), '.qwen', 'settings.json')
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

// Gemini's usage statistics preference is independent of OpenTelemetry.
// Only the explicit setup command may persist it. Never replace system
// settings, project policy, or the credentials and hooks in this profile.
export function geminiTelemetry(disable = false) {
  const home = process.env.GEMINI_CLI_HOME || homedir()
  if (!isAbsolute(home)) throw Error('Use an absolute Gemini CLI home directory.')
  const path = join(home, '.gemini', 'settings.json')
  const config = load(path) ?? {}
  for (const key of ['privacy', 'telemetry']) {
    const section = config[key]
    if (section !== undefined && (!section || typeof section !== 'object' || Array.isArray(section)))
      throw Error('Invalid Gemini privacy or telemetry settings. No changes made.')
  }
  const usageOff = config.privacy?.usageStatisticsEnabled === false
  const exportOff = config.telemetry?.enabled === false && config.telemetry?.logPrompts === false
  if (disable && !(usageOff && exportOff)) {
    config.privacy = { ...config.privacy, usageStatisticsEnabled: false }
    config.telemetry = { ...config.telemetry, enabled: false, logPrompts: false }
    store(path, config)
  }
  const status = (off) => (disable || off ? 'off' : 'not explicitly off')
  return 'Gemini CLI user settings · usage statistics ' + status(usageOff) +
    ' · OpenTelemetry and prompt logging ' + status(exportOff) +
    '. ' + (disable ? 'Restart Gemini CLI. ' : '') + 'Check workspace and managed overrides separately.'
}

export const hookScript = fileURLToPath(new URL('./saver-hook.mjs', import.meta.url))

function hookCommand(app, script) {
  const paths = [process.execPath, script]
  if (paths.some(path => /["`$!%\r\n]/.test(path))) throw Error('Choose a simple installation path for Sleek and Node.')
  const handler = { type: 'command', command: paths.map(path => '"' + path + '"').join(' ') + ' ' + app, timeout: app === 'gemini' ? 5000 : 5 }
  // The packaged executable supplies its own Node runtime even when Desktop is closed.
  if (process.versions.electron) {
    if (process.platform !== 'win32') handler.command = 'ELECTRON_RUN_AS_NODE=1 ' + handler.command
    else if (app === 'claude') {
      handler.shell = 'powershell'
      handler.command = '$env:ELECTRON_RUN_AS_NODE="1"; & ' + handler.command
    } else handler.command = 'set "ELECTRON_RUN_AS_NODE=1" && ' + handler.command
  }
  return handler
}

function definition(app) {
  const handler = hookCommand(app, hookScript)
  return {
    SessionStart: { hooks: [handler] },
    [app === 'gemini' ? 'AfterTool' : 'PostToolUse']: {
      matcher: app === 'gemini' ? '^run_shell_command$' : '^Bash$', hooks: [handler],
    },
  }
}

function settings(app, state, groups = state?.groups ?? definition(app)) {
  const path = configPath(app)
  if (!isAbsolute(path) || (state && state.path !== path)) throw Error('Use the original absolute client config directory.')
  const config = load(path) ?? {}
  if (app === 'agy') {
    // Antigravity maps a unique hook name directly to event lists.
    const key = 'sleek-privacy'
    return {
      path, groups, installed: isDeepStrictEqual(config[key], groups),
      blocked: config[key] !== undefined && !isDeepStrictEqual(config[key], groups),
      update(install) {
        if (install) config[key] = groups
        else delete config[key]
        store(path, config)
      },
    }
  }
  const hooks = config.hooks ?? {}
  if (typeof hooks !== 'object' || Array.isArray(hooks)) throw Error('Unsupported hooks configuration.')
  const entries = Object.entries(groups)
  if (entries.some(([key]) => hooks[key] !== undefined && !Array.isArray(hooks[key])))
    throw Error('Unexpected hook group. Settings left unchanged.')
  const matches = (key, group) => (hooks[key] ?? []).some(item => isDeepStrictEqual(item, group))
  return {
    path, groups, installed: entries.every(([key, group]) => matches(key, group)),
    blocked: config.disableAllHooks === true || config.hooksConfig?.enabled === false,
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

// Gemini reports AfterTool replacements as failed commands. Desktop uses
// Gemini's own long-output limit so successful tools stay successful.
const limit = 12000
function geminiSettings(state) {
  const path = configPath('gemini')
  const config = load(path) ?? {}
  if ('tools' in config && (!config.tools || Array.isArray(config.tools) || typeof config.tools !== 'object'))
    throw Error('Invalid Gemini settings.')
  const current = config.tools?.truncateToolOutputThreshold
  if (current !== undefined && !Number.isSafeInteger(current)) throw Error('Invalid output limit.')
  const changed = !!state && current !== (state.enabled ? limit : state.previous)
  return {
    profile: existsSync(dirname(path)), native: true, configured: !!state,
    enabled: !!state?.enabled && !changed, broken: changed,
    limited: !state && current > 0 && current <= limit,
    update(action) {
      const file = stateFile('gemini')
      if (action === 'status') return 'Gemini CLI · local output limit · ' + (changed ? 'changed' : this.enabled ? 'on' : 'off')
      if (action === 'uninstall' && (changed || !state?.enabled)) {
        rmSync(file)
        return 'Gemini setup removed.'
      }
      if (changed || this.limited || (!state && action !== 'install')) throw Error('Check Gemini settings first.')
      const next = state ?? { native: true, previous: current, hadTools: !!config.tools }
      const enabled = action === 'install' || action === 'on'
      if (enabled) (config.tools ??= {}).truncateToolOutputThreshold = limit
      else if (next.previous !== undefined) (config.tools ??= {}).truncateToolOutputThreshold = next.previous
      else if (config.tools) {
        delete config.tools.truncateToolOutputThreshold
        if (!next.hadTools && !Object.keys(config.tools).length) delete config.tools
      }
      if (action !== 'uninstall') store(file, { ...next, enabled })
      try { store(path, config) }
      catch (err) {
        if (state) store(file, state)
        else rmSync(file, { force: true })
        throw err
      }
      if (action === 'uninstall') rmSync(file)
      return 'Restart Gemini CLI to apply changes.'
    },
  }
}

// Project only the fields Desktop needs. Paths, credentials and other tools'
// settings must never cross into the renderer.
export function hookStatus(app) {
  if (!savers.includes(app)) throw Error('Unknown app.')
  const state = load(stateFile(app), true)
  if (app === 'gemini' && (!state || state.native)) {
    const { update, ...status } = geminiSettings(state)
    return status
  }
  const config = settings(app, state)
  const moved = state?.desktop && (!existsSync(state.desktop) || !existsSync(state.executable))
  return {
    profile: existsSync(dirname(config.path)),
    configured: !!state,
    linked: !!state?.origin,
    blocked: config.blocked,
    broken: !!state && (!config.installed || !!moved),
    enabled: !!state && config.installed && !moved && !config.blocked && saverEnabled(app),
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
    return !!state && !state.native && (state.origin ? load(runtimeFile(state), true)?.enabled === true : state.enabled === true)
  } catch { return false }
}

// Local prompt checks have their own records and never use Token Saver account state.
export function managePrivacy(action, app) {
  if (!Object.hasOwn(promptEvents, app) || !['install', 'status', 'uninstall'].includes(action))
    throw Error('Choose codex, gemini, qwen or agy. For Claude Code use sleek launch --redact claude.')
  const file = stateFile('privacy-' + app)
  const old = load(file, true)
  const script = fileURLToPath(new URL('./privacy-hook.mjs', import.meta.url))
  const handler = hookCommand(app, script)
  if (app === 'qwen') handler.onFailure = 'block'
  const groups = { [promptEvents[app]]: app === 'agy' ? [handler] : { hooks: [handler] } }
  const config = settings(app, old, old?.groups ?? groups)
  const name = agents[app] + ' prompt check'
  const moved = old && !isDeepStrictEqual(old.groups, groups)
  const review = app === 'agy'
    ? ' Review the shared hook in Antigravity CLI, Desktop and IDE. Mask before pasting. Blocked prompts can be saved locally.'
    : ' Restart the client and ' + (app === 'codex' ? 'review the command in /hooks.' : 'verify that the hook runs.')
  if (action === 'status') {
    if (config.blocked || moved || (old && !config.installed)) return name + ' · settings or installation changed, check manually.'
    return name + (old ? ' · configured.' + review : ' · not installed by this launcher.')
  }
  if (action === 'uninstall') {
    if (!old) throw Error('No local prompt check installation found.')
    if (!config.installed) throw Error('Prompt check changed or missing. Review settings before removal.')
    config.update(false)
    rmSync(file)
    return name + ' removed. Restart the client.'
  }
  if (config.blocked || moved || (old && !config.installed) || (!old && config.installed))
    throw Error('Hooks disabled, moved or changed. Inspect your client settings before setup.')
  if (!old) {
    store(file, { path:config.path, groups })
    try { config.update(true) }
    catch (error) { rmSync(file, { force:true }); throw error }
  }
  return name + ' configured for this user profile.' + review + ' Test with demo@example.invalid. Only supported prompt text is checked.'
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
  if (app === 'gemini' && (old?.native || (!old && process.versions.electron))) {
    if (origin) throw Error('Remove the desktop limit before linking Gemini CLI.')
    return geminiSettings(old).update(action)
  }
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
    if (!old && process.versions.electron) {
      state.desktop = hookScript
      state.executable = process.execPath
    }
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
    if (existsSync(config.path)) config.update(false)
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
