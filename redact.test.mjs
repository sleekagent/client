import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { launchPlan } from './tools.mjs'

const parent = {
  SLEEK_GATEWAYS: '/Users/synthetic/private.json',
  Sleek_Pilot: 'discard',
  ANTHROPIC_API_KEY: 'fixture',
  HOME: '/Users/synthetic',
  PATH: process.env.PATH,
  NO_PROXY: 'internal.test',
}
const args = ['-p', 'Check a file']
const plan = launchPlan('claude', true, parent, { redact: true, args })
const { hooks } = JSON.parse(plan.args[1])

test('redaction is opt-in and retains native credentials, arguments and relay', () => {
  const normal = launchPlan('claude', false, parent, { args })
  assert.deepEqual(normal.args, args)
  for (const p of [normal, plan]) {
    assert.equal(p.env.ANTHROPIC_API_KEY, 'fixture')
    assert.equal(p.env.HOME, parent.HOME)
    assert.equal(p.env.ANTHROPIC_BASE_URL, undefined)
    assert.equal(p.env.SLEEK_GATEWAYS, undefined)
    assert.equal(p.env.Sleek_Pilot, undefined)
  }
  assert.ok(parent.SLEEK_GATEWAYS)
  assert.equal(plan.args[0], '--settings')
  assert.deepEqual(plan.args.slice(2), args)
  assert.equal(plan.env.HTTPS_PROXY, 'http://127.0.0.1:17890')
  assert.ok(plan.env.NO_PROXY.endsWith(',internal.test'))
  assert.equal(hooks.UserPromptSubmit[0].hooks[0].onFailure, 'block')
  assert.equal(hooks.PostToolUse[0].matcher, '^Bash$')
  for (const name of ['DISABLE_TELEMETRY', 'DISABLE_ERROR_REPORTING', 'CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS']) {
    assert.equal(plan.env[name], '1')
    assert.equal(normal.env[name], undefined)
    assert.equal(parent[name], undefined)
  }
})

test('reject conflicting launcher options before spawning', () => {
  const redact = (args, env = {}) => launchPlan('claude', false, env, { redact: true, args })
  for (const flag of ['--settings', '--settings={}', '--bare', '--safe-mode'])
    assert.throws(() => redact([flag]), /--redact/)
  for (const flag of ['CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_SAFE_MODE'])
    assert.throws(() => redact([], { [flag]: '1' }), /--redact/)
  assert.throws(() => launchPlan('codex', false, {}, { redact: true }), /Claude Code/)
  assert.throws(() => launchPlan('claude', true, { NO_PROXY: 'local *' }), /NO_PROXY/)
})

function run(event, input) {
  const hook = hooks[event][0].hooks[0]
  const result = spawnSync(hook.command, hook.args, { input, encoding: 'utf8', env: plan.env })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, '')
  return result.stdout && JSON.parse(result.stdout)
}
function prompt(text) {
  return run('UserPromptSubmit', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: text }))
}
function bash(stdout, stderr = '', extra = {}) {
  return run('PostToolUse', JSON.stringify({
    hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_input: { command: 'do not echo me' },
    tool_response: { stdout, stderr, interrupted: false, isImage: false, ...extra },
  }))
}

test('blocks likely personal data in prompts without echoing it', () => {
  for (const value of ['test+one@example.invalid', '/Users/User/work', 'C:\\Users\\A B\\src',
    '/home/test/log', 'TZ=Europe/Madrid', '"timeZone": "Australia/Brisbane"']) {
    const response = prompt('Check ' + value)
    assert.equal(response.decision, 'block')
    assert.equal(response.hookSpecificOutput.suppressOriginalPrompt, true)
    assert.ok(!JSON.stringify(response).includes(value))
  }
  assert.equal(prompt('Inspect https://example.test/users/list and @scope/tool. Use UTC.'), '')
})

test('edits Bash text only, preserving the rest of the result and useful context', () => {
  const result = bash('"/Users/Kim Jones" /home/kim did not pass validation\nC:\\Users\\A B\\src',
    "O'Neil@example.test /Users/O'Neil/report.txt\nTime zone: America/New_York", { exitCode: 0 })
  assert.deepEqual(result, { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: {
    stdout: '"[home]" [home] did not pass validation\n[home]\\src',
    stderr: '[email] [home]/report.txt\nTime zone: [time zone]',
    interrupted: false, isImage: false, exitCode: 0,
  } } })
  assert.equal(bash('https://example.test/users/index.html?sort=all'), '')
  assert.equal(bash('test@example.invalid', '', { isImage: true }), '')
  assert.equal(bash('clean output'), '')
})

test('invalid hook input yields a generic error only', () => {
  const hook = hooks.UserPromptSubmit[0].hooks[0]
  const result = spawnSync(hook.command, hook.args, { input: 'broken-test@example.invalid', encoding: 'utf8' })
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.doesNotMatch(result.stderr, /broken-test/)
})
