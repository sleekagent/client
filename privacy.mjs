// One namespace per Claude session. The launcher keeps its mapping in memory.
import { alias, reserved, maskSession, likelyCredential } from './private-text.mjs'
const toolNames = ['Bash', 'PowerShell', 'Read', 'Write', 'Edit', 'Grep', 'Glob']
export const postMatcher = '^(' + toolNames.join('|') + ')$'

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
  const { mask, restore, known } = maskSession()
  const files = new Map()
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
    const restored = restore(text)
    if (reserved.test(restored)) return deny()
    return output('PreToolUse', { updatedInput: { ...rest, [field]: restored } })
  }
  function filter(event) {
    const { hook_event_name: name, tool_name: tool, tool_response: data } = event
    if (name === 'UserPromptSubmit') {
      const { prompt } = event
      const safe = typeof prompt === 'string' && !likelyCredential(prompt) ? mask(prompt) : null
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
      // Withhold the entire field on a credential match. Never put secrets in a restoration map.
      const edited = likelyCredential(value)
        ? 'SLEEK_SECRET_MASKED_'
        : mask(value, (id) => {
            if (tool === 'Read' && key === 'content' && value === data.file?.content && known(id))
              seen.add(id)
          })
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
