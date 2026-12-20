// One namespace per Claude session. The launcher keeps its mapping in memory.
import { randomBytes } from 'node:crypto'

const email = /(?<![\w.%+'-])[\w.%+'-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi
const homeRoot = String.raw`(?:[a-z]:[\\/]+Users[\\/]+|/(?:Users|home)/)`
const quotedHome = new RegExp(
  String.raw`(["'])` + homeRoot + String.raw`(?:(?!\1)[^/\\\r\n])+(?=\1|[/\\])`,
  'gi',
)
const home = new RegExp(
  String.raw`(?<![\w./\\-])` + homeRoot + String.raw`[^\s/\\":<>|]+(?:(?: [^\s/\\":<>|]+)+(?=[/\\]))?`,
  'gi',
)
const zone = /(\b(?:tz|time[ _-]?zone)["']?\s*[:=]\s*["']?)([a-z_+-]+(?:\/[\w+-]+)+)/gi
const alias = /SLEEK_(?:EMAIL|HOME|ZONE)_[a-f0-9]{20}_/g
const reserved = /SLEEK_(?:EMAIL|HOME|ZONE)_/i
const toolNames = ['Bash', 'PowerShell', 'Read', 'Write', 'Edit', 'Grep', 'Glob']
export const postMatcher = '^(' + toolNames.join('|') + ')$'

function mask(text, save, tokens) {
  return (
    text
      .replace(quotedHome, (match, quote) => quote + save('HOME', match.slice(1)))
      .replace(home, (match) => save('HOME', match))
      .replace(email, (match) => save('EMAIL', match))
      .replace(zone, (_, label, value) => label + save('ZONE', value))
      // An edit can move an already known time zone out of its labelled field.
      .replace(/\b[a-z_+-]+(?:\/[\w+-]+)+/gi, (value) =>
        tokens.has('ZONE:' + value) ? save('ZONE', value) : value,
      )
  )
}

function output(hookEventName, data) {
  return { hookSpecificOutput: { hookEventName, ...data } }
}
function deny() {
  return output('PreToolUse', {
    permissionDecision: 'deny',
    permissionDecisionReason:
      'Sleek cannot restore this placeholder here. Use relative paths, avoid placeholders in commands and edit around masked text. Only a file previously read can preserve its own masked values.',
  })
}

export function privacySession({ display = false, compactBash } = {}) {
  const originals = new Map(),
    tokens = new Map(),
    files = new Map()
  let bytes = 0
  function save(type, value) {
    const key = type + ':' + value
    if (tokens.has(key)) return tokens.get(key)
    // Never restore terminal control sequences. On exhaustion keep masking, without a lookup.
    if (tokens.size >= 4096 || bytes + value.length > 524288 || /[\p{Cc}\p{Cf}]/u.test(value))
      return 'SLEEK_' + type + '_MASKED_'
    const id = 'SLEEK_' + type + '_' + randomBytes(10).toString('hex') + '_'
    bytes += value.length
    tokens.set(key, id)
    originals.set(id, value)
    return id
  }
  const restore = (text) => text.replace(alias, (id) => originals.get(id) ?? id)
  function prepare({ tool_name, tool_input, mcp_server }) {
    if (!reserved.test(JSON.stringify(tool_input))) return
    const field = tool_name === 'Write' ? 'content' : tool_name === 'Edit' ? 'new_string' : null
    if (!field || mcp_server) return deny()
    if (!tool_input || typeof tool_input !== 'object') return deny()
    const { [field]: text, ...rest } = tool_input
    const allowed = files.get(rest.file_path)
    if (
      typeof text !== 'string' ||
      !allowed ||
      reserved.test(JSON.stringify(rest)) ||
      reserved.test(text.replace(alias, '')) ||
      !(text.match(alias) || []).every((id) => allowed.has(id))
    )
      return deny()
    // Preserve Claude's normal permission checks. Never grant permission or run a command.
    return output('PreToolUse', { updatedInput: { ...rest, [field]: restore(text) } })
  }
  function filter(event) {
    const { hook_event_name: name, tool_name: tool, tool_response: data } = event
    if (name === 'UserPromptSubmit') {
      const { prompt } = event
      const safe = typeof prompt === 'string' ? mask(prompt, save, tokens) : null
      if (safe === null || safe !== prompt) {
        const ids = [...new Set(safe?.match(alias) || [])]
        return {
          decision: 'block',
          reason:
            'Sleek blocked this prompt. Remove identifying values and resubmit.' +
            (ids.length && ids.length <= 10
              ? ' Use these placeholders in order of first appearance. ' + ids.join('  ')
              : ''),
          ...output(name, { suppressOriginalPrompt: true }),
        }
      }
    }
    if (name === 'MessageDisplay' && display && typeof event.delta === 'string') {
      const displayContent = restore(event.delta)
      if (displayContent !== event.delta) return output(name, { displayContent })
    }
    if (name === 'PreToolUse') return prepare(event)
    if (
      name !== 'PostToolUse' ||
      !toolNames.includes(tool) ||
      event.mcp_server ||
      !data ||
      typeof data !== 'object' ||
      data.isImage ||
      (tool === 'Read' && data.type !== 'text')
    )
      return

    let changed = false
    const seen = new Set()
    function visit(value, key) {
      if (Array.isArray(value)) return value.map((item) => visit(item))
      if (value && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, k)]))
      if (typeof value !== 'string') return value
      const edited = mask(
        value,
        (type, raw) => {
          const id = save(type, raw)
          if (tool === 'Read' && key === 'content' && value === data.file?.content && originals.has(id))
            seen.add(id)
          return id
        },
        tokens,
      )
      changed ||= edited !== value
      return edited
    }
    const updated = visit(data)
    if (
      tool === 'Read' &&
      typeof data.file?.filePath === 'string' &&
      data.file.filePath === event.tool_input?.file_path
    ) {
      const path = data.file.filePath
      files.delete(path)
      if (seen.size && files.size < 256 && path.length <= 4096) files.set(path, seen)
    }
    if (tool === 'Bash' && compactBash) {
      // A failure in the optional saver must never discard a successful privacy edit.
      try {
        changed = compactBash(updated) || changed
      } catch {}
    }
    if (changed) return output(name, { updatedToolOutput: updated })
  }
  return filter
}
