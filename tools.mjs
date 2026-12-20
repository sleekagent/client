import { fileURLToPath } from 'node:url'
import { postMatcher } from './privacy.mjs'
import { agents } from './agents.mjs'
import { profiles } from './privacy-profiles.mjs'

export function childEnv(parent = process.env) {
  return Object.fromEntries(Object.entries(parent).filter(([key]) => !/^SLEEK_/i.test(key)))
}

// Some clients start a separate exporter simply because a destination
// exists. Limit these changes to the child and explicit privacy launches.
function privateDiagnostics(command, env) {
  if (!['claude', 'copilot', 'goose', 'kilo', 'opencode', 'openclaw'].includes(command)) return
  for (const key of Object.keys(env)) {
    if (
      /^OTEL_EXPORTER_OTLP_(?:(?:TRACES|METRICS|LOGS)_)?(?:ENDPOINT|HEADERS)$/i.test(key) ||
      (command === 'copilot' && /^COPILOT_OTEL_FILE_EXPORTER_PATH$/i.test(key))
    )
      delete env[key]
  }
  env.OTEL_SDK_DISABLED = 'true'
}

function conflicts(command, args, privacy) {
  return args.some((arg) => {
    if (command === 'gemini' || command === 'qwen')
      return /^--(?:telemetry(?:-log-prompts|LogPrompts)?|openai-logging|openaiLogging)(?:=(?!false$)|$)/.test(
        arg,
      )
    if (command === 'aider') return /^--analytics(?:=|$)/.test(arg)
    if (command === 'copilot') return /^--disable-client-telemetry=(?!true$)/.test(arg)
    if (command !== 'codex') return false
    const override = arg.replace(/^(?:-c=?|--config=)/, '')
    if (!override.includes('=')) return false
    const key = override.split('=', 1)[0].replace(/["'\s]/g, '')
    const [section, field] = key.split('.')
    if (section === 'analytics') return !field || field === 'enabled'
    if (!privacy) return false
    if (section === 'feedback') return !field || field === 'enabled'
    if (section === 'history') return !field || field === 'persistence'
    return (
      section === 'otel' &&
      (!field || ['log_user_prompt', 'exporter', 'trace_exporter', 'metrics_exporter'].includes(field))
    )
  })
}

export function launchPlan(
  command,
  relay,
  parent = process.env,
  { redact = false, privacy = false, args = [], socket } = {},
) {
  if (typeof command !== 'string' || !Object.hasOwn(agents, command))
    throw Error('Choose an app listed by sleek clients.')
  const env = childEnv(parent)
  const profile = profiles[command]
  if (conflicts(command, args, privacy))
    throw Error('Conflicting settings. Remove the telemetry or privacy override before launching.')
  const defaults = profile.telemetry?.args ?? []
  Object.assign(env, profile.telemetry?.env)
  if (privacy || redact) {
    privateDiagnostics(command, env)
    Object.assign(env, profile.env)
    if (profile.args) args = [...profile.args, ...args]
  }
  if (defaults.length && !(defaults.length === 1 && args[0] === defaults[0])) args = [...defaults, ...args]
  if (redact) {
    if (command !== 'claude') throw Error('--redact requires Claude Code.')
    const disabled = [env.CLAUDE_CODE_SIMPLE, env.CLAUDE_CODE_SAFE_MODE].some(
      (value) => value && !/^(0|false|no|off)$/i.test(value),
    )
    if (disabled || args.some((arg) => /^--(settings|bare|safe-mode)(=|$)/.test(arg)))
      throw Error('Use --redact without bare mode, safe mode or a second --settings flag.')
    const hook = {
      type: 'command',
      command: process.execPath,
      args: [fileURLToPath(new URL('./redact.mjs', import.meta.url)), ...(socket ? [socket] : [])],
      timeout: 5,
    }
    const hooks = {
      UserPromptSubmit: [{ hooks: [{ ...hook, onFailure: 'block' }] }],
      PreToolUse: [{ hooks: [{ ...hook, onFailure: 'block' }] }],
      PostToolUse: [{ matcher: postMatcher, hooks: [hook] }],
      MessageDisplay: [{ hooks: [hook] }],
    }
    args = ['--settings', JSON.stringify({ hooks }), ...args]
    env.SLEEK_COMBINED_HOOK = '1'
  }
  if (relay) {
    const proxy = 'http://127.0.0.1:17890'
    const bypass = ['localhost', '127.0.0.1', '::1', parent.no_proxy, parent.NO_PROXY]
      .filter(Boolean)
      .join(',')
    if (bypass.split(/[,\s]+/).includes('*'))
      throw Error('NO_PROXY=* disables the relay. Review your proxy settings first.')
    Object.assign(env, {
      HTTP_PROXY: proxy,
      HTTPS_PROXY: proxy,
      http_proxy: proxy,
      https_proxy: proxy,
      NO_PROXY: bypass,
      no_proxy: bypass,
    })
  }
  return { command, env, args }
}

// Opt-in for diagnostic text only. Never rewrite files, tool arguments or JSON.
export function compact(text) {
  if (text.includes('\0')) return text
  const lines = text.replace(/\x1b\[[0-9;]*m/g, '').split('\n')
  const output = []
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    let j = i + 1
    while (j < lines.length && lines[j] === line) j++
    const count = j - i
    const summary = line + ' [repeated ' + count + ' times]'
    if (
      count >= 3 &&
      line.trim() &&
      summary.length < count * line.length &&
      !/^\s*[\[{"<]/.test(line) &&
      !/error|exception|fail|warn|panic|fatal|traceback|assert|exit|denied|timeout/i.test(line)
    ) {
      output.push(summary)
    } else for (let k = i; k < j; k++) output.push(line)
    i = j
  }
  return output.join('\n')
}
