import { readFileSync } from 'node:fs'
import { savers } from './agents.mjs'
import { syncSaver, saverEnabled } from './hooks.mjs'
import { saverResult } from './saver.mjs'
import { measure, recordSavings } from './savings.mjs'

const app = process.argv[2]
if (app === '--check') {
  // No input, settings or telemetry during the desktop preflight.
  const sample = 'Checking local setup\n'.repeat(10)
  const result = saverResult('codex', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_response: sample }, measure)
  if (result?.stopReason?.includes('repeated 10 times')) process.stdout.write('ready')
  process.exit()
}
try {
  if (!savers.includes(app)) throw Error()
  const event = JSON.parse(readFileSync(0, 'utf8'))
  if (event.hook_event_name === 'SessionStart') await syncSaver(app)
  // Only the combined handler may replace a result during a Claude privacy launch.
  else if (!(app === 'claude' && process.env.SLEEK_COMBINED_HOOK === '1') && saverEnabled(app)) {
    const result = saverResult(app, event, (before, after) => recordSavings(app, before, after))
    if (result) process.stdout.write(JSON.stringify(result))
  }
} catch {
  // Token saving is optional. Leave the client's original result intact on failure.
}
