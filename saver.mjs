import { compact } from './tools.mjs'

// Only shorten diagnostic output. Keep status fields, failures, binary and structured results intact.
function shorter(text) {
  if (typeof text !== 'string' || text.length > 1048576 || !text.includes('\n') || /^\s*[[{]/.test(text))
    return
  const result = compact(text)
  if (Buffer.byteLength(result) < Buffer.byteLength(text)) return result
}

export function compactBash(response) {
  if (response?.isImage || response?.interrupted || response?.exitCode || typeof response?.stderr !== 'string')
    return false
  const result = shorter(response.stdout)
  if (!result) return false
  response.stdout = result
  return true
}

export function saverResult(client, event) {
  const { hook_event_name: name, tool_name: tool, tool_response: response } = event
  if (event.mcp_server || event.mcp_context || response?.error) return
  if (client === 'gemini' && name === 'AfterTool' && tool === 'run_shell_command') {
    const reason = shorter(response?.llmContent)
    if (reason) return { decision: 'deny', reason }
  }
  if (name !== 'PostToolUse' || tool !== 'Bash') return
  if (client === 'claude') {
    const updatedToolOutput = { ...response }
    if (compactBash(updatedToolOutput))
      return { hookSpecificOutput: { hookEventName: name, updatedToolOutput } }
  }
  if (client === 'codex') {
    const stopReason = shorter(response)
    if (stopReason) return { continue: false, stopReason }
  }
}
