// Local Claude Code hook. Emit only the decision or the edited Bash result.
import { readFileSync } from 'node:fs'

const email = /(?<![\w.%+'-])[\w.%+'-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi
const homeRoot = String.raw`(?:[a-z]:[\\/]+Users[\\/]+|/(?:Users|home)/)`
// Allow spaces inside quotes or before a path separator. Leave following prose intact.
const quotedHome = new RegExp(String.raw`(["'])` + homeRoot + String.raw`(?:(?!\1)[^/\\\r\n])+(?=\1|[/\\])`, 'gi')
const home = new RegExp(
  String.raw`(?<![\w./\\-])` + homeRoot + String.raw`[^\s/\\":<>|]+(?:(?: [^\s/\\":<>|]+)+(?=[/\\]))?`,
  'gi',
)
// Only check labelled values in user text. Never change the machine's clock or zone.
const zone = /(\b(?:tz|time[ _-]?zone)["']?\s*[:=]\s*["']?)[a-z_+-]+(?:\/[\w+-]+)+/gi

function mask(text) {
  return text
    .replace(quotedHome, '$1[home]')
    .replace(home, '[home]')
    .replace(email, '[email]')
    .replace(zone, '$1[time zone]')
}

function filter({ hook_event_name, prompt, tool_name, tool_response }) {
  if (hook_event_name === 'UserPromptSubmit') {
    if (typeof prompt !== 'string' || mask(prompt) !== prompt) {
      return {
        decision: 'block',
        reason: 'Sleek blocked this prompt. Check for email addresses, home paths or time zone labels, then resubmit.',
        hookSpecificOutput: { hookEventName: 'UserPromptSubmit', suppressOriginalPrompt: true },
      }
    }
  }
  if (hook_event_name === 'PostToolUse' && tool_name === 'Bash' && tool_response && !tool_response.isImage) {
    const { stdout, stderr } = tool_response
    if (typeof stdout !== 'string' || typeof stderr !== 'string') return
    const out = mask(stdout), err = mask(stderr)
    if (out !== stdout || err !== stderr) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PostToolUse',
          updatedToolOutput: { ...tool_response, stdout: out, stderr: err },
        },
      }
    }
  }
}

try {
  const result = filter(JSON.parse(readFileSync(0, 'utf8')))
  if (result) process.stdout.write(JSON.stringify(result))
} catch {
  process.stderr.write('Sleek could not check this input.')
  process.exitCode = 2
}
