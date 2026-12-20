// Settings are shared by local clients. Never start a provider CLI, query an
// account or print configuration values to determine the saved preferences.
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { parseTOML } from 'toml-eslint-parser'
import { claudeDiagnostics, codexDiagnostics, profiles } from './privacy-profiles.mjs'

function claudeProfile(text, disable) {
  const data = text === null ? {} : JSON.parse(text)
  const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
  if (!object(data) || (data.env !== undefined && !object(data.env))) throw Error()
  const env = data.env ?? {}
  const product = profiles.claude.telemetry.env
  const off = (controls) => Object.entries(controls).every(([k, value]) => env[k] === value)
  const metrics = off(product)
  const diagnostics = off(claudeDiagnostics)
  if (!disable || (metrics && diagnostics)) return { metrics, diagnostics }
  data.env = { ...env, ...product, ...claudeDiagnostics }
  return { metrics: true, diagnostics: true, updated: JSON.stringify(data, null, 2) + '\n' }
}

// Preserve comments, profiles, unrelated keys and line endings. Only edit
// scalar values in the two root sections. A configured collector may carry
// secrets. Never delete a table to replace it with a string.
function codexProfile(text, disable) {
  const source = text ?? ''
  const root = parseTOML(source).body[0].body
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const tables = new Map()
  const fields = new Map()
  function index(nodes, prefix = '') {
    for (const node of nodes) {
      if (node.type !== 'TOMLKeyValue') continue
      const parts = node.key.keys.map((k) => k.name ?? k.value)
      // A quoted key containing a literal dot does not name a nested field.
      if (!parts.some((part) => part.includes('.'))) fields.set(prefix + parts.join('.'), node.value)
    }
  }
  index(root)
  for (const table of root) {
    if (table.type !== 'TOMLTable' || table.kind !== 'standard') continue
    if (table.resolvedKey.some((part) => typeof part !== 'string' || part.includes('.'))) continue
    const name = table.resolvedKey.join('.')
    if (!['analytics', 'otel', 'otel.tool_result'].includes(name)) continue
    tables.set(name, table)
    index(table.body, name + '.')
  }

  const edits = []
  const additions = new Map()
  function section(name, controls) {
    let off = true
    for (const [key, value] of Object.entries(controls)) {
      const path = name + '.' + key
      const current = fields.get(path)
      if (current?.value === value) continue
      off = false
      if (!disable) continue
      const replacement = JSON.stringify(value)
      if (current) {
        if (current.type !== 'TOMLValue' || typeof current.value !== typeof value) throw Error()
        edits.push([...current.range, replacement])
        continue
      }
      // Use the closest explicit header. Without one, insert a dotted key at the root.
      const parent = path.slice(0, path.lastIndexOf('.'))
      const prefix = tables.has(parent) ? parent : tables.has(name) ? name : ''
      if (!additions.has(prefix)) additions.set(prefix, [])
      additions.get(prefix).push((prefix ? path.slice(prefix.length + 1) : path) + ' = ' + replacement)
    }
    return off
  }
  const metrics = section('analytics', { enabled: false })
  const diagnostics = section('otel', codexDiagnostics)
  for (const [prefix, lines] of additions) {
    const table = tables.get(prefix)
    const end = table ? source.indexOf('\n', table.key.range[1]) : -1
    const at = table && end === -1 ? source.length : end + 1
    edits.push([at, at, (table && end === -1 ? newline : '') + lines.join(newline) + newline])
  }
  if (!edits.length) return { metrics, diagnostics }
  let updated = source
  for (const [from, to, value] of edits.sort((a, b) => b[0] - a[0]))
    updated = updated.slice(0, from) + value + updated.slice(to)
  // Reject inline tables, nested exporters or any duplicate/ambiguous keys.
  const checked = codexProfile(updated, false)
  if (!checked.metrics || !checked.diagnostics) throw Error()
  return { ...checked, updated }
}

function read(path) {
  const dir = lstatSync(dirname(path), { throwIfNoEntry: false })
  if (dir && !dir.isDirectory()) throw Error()
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (!file) return null
  if (
    !file.isFile() ||
    file.nlink !== 1 ||
    file.size > 4194304 ||
    (process.platform !== 'win32' && file.uid !== process.getuid())
  )
    throw Error()
  return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path))
}

export function userTelemetry(app, disable) {
  if (app === 'agy') {
    const manual =
      'Antigravity saves this choice with your account. Turn off Enable Telemetry in Settings → Account. Sleek cannot change or verify it.'
    if (disable) throw Error(manual)
    return manual
  }
  const claude = app === 'claude'
  if (!claude && app !== 'codex') throw Error('Choose claude, codex, gemini or agy.')
  const dir = claude
    ? process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
    : process.env.CODEX_HOME || join(homedir(), '.codex')
  if (!isAbsolute(dir)) throw Error('Use an absolute user configuration directory.')
  const path = join(dir, claude ? 'settings.json' : 'config.toml')
  let result
  try {
    const text = read(path)
    result = (claude ? claudeProfile : codexProfile)(text, disable)
    if (result.updated !== undefined) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const temp = path + '.' + randomUUID()
      try {
        writeFileSync(temp, result.updated, { flag: 'wx', mode: 0o600 })
        if (read(path) !== text) throw Error()
        renameSync(temp, path)
      } finally {
        rmSync(temp, { force: true })
      }
    }
  } catch {
    throw Error(
      'Could not safely read or update the user profile. Check ownership, links and syntax.' +
        (claude
          ? ' Review the env object.'
          : ' Review inline tables or custom exporters. Use sleek launch --privacy codex for a single session.'),
    )
  }
  const status = (off) => (off ? 'off' : 'not explicitly off')
  return (
    (claude
      ? 'Claude Code user settings · metrics and error reporting '
      : 'Codex user settings · analytics ') +
    status(result.metrics) +
    ' · OpenTelemetry preferences ' +
    status(result.diagnostics) +
    '. ' +
    (disable ? 'Restart clients sharing this profile. ' : '') +
    'Saved preferences only. Check environment, workspace, managed policy and desktop diagnostics separately.' +
    (claude ? ' Remote Control may be unavailable.' : '')
  )
}
