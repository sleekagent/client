// One command, one native event. Never include the event, matches or exceptions in feedback.
import { readText } from './privacy-input.mjs'
import { findings } from './private-text.mjs'
import { promptEvents } from './privacy-profiles.mjs'

const app = process.argv[2]
function block(reason) {
  if (app === 'agy')
    return {
      terminationBehavior: 'terminate',
      injectSteps: [
        {
          errorMessage: { userMessage: reason + ' Antigravity may already have saved this prompt locally.' },
        },
      ],
    }
  return { decision: app === 'gemini' ? 'deny' : 'block', reason }
}

function check() {
  const event = JSON.parse(readText(0, 8388608))
  const agy = app === 'agy'
  const name = agy ? event.hookEventName : event.hook_event_name
  if (!Object.hasOwn(promptEvents, app) || name !== promptEvents[app]) throw Error()
  const values = [agy ? event.lastUserInput : event.prompt]
  if (app === 'qwen' && event.submitted_prompt !== undefined) values.push(event.submitted_prompt)
  if (values.some((value) => typeof value !== 'string')) throw Error()
  if (values.some((value) => findings(value).length))
    return block(
      'Sleek detected possible personal data or credentials. Remove or mask them locally and resubmit.',
    )
  return {}
}
try {
  process.stdout.write(JSON.stringify(check()))
} catch {
  process.stdout.write(JSON.stringify(block('Sleek could not check this prompt. Review the local hook.')))
}
