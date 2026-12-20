import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { launchPlan } from './tools.mjs'
import { privacySession } from './privacy.mjs'
import { openPrivacy } from './privacy-server.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'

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
  assert.equal(hooks.PreToolUse[0].hooks[0].onFailure, 'block')
  assert.ok(hooks.MessageDisplay[0].hooks.length)
  for (const tool of ['Read', 'Write', 'Bash', 'Edit', 'Grep', 'Glob', 'PowerShell'])
    assert.match(tool, new RegExp(hooks.PostToolUse[0].matcher))
  assert.equal(plan.env.CLAUDE_CODE_DISABLE_FILE_MENTIONS, '1')
  for (const name of [
    'DISABLE_TELEMETRY',
    'DISABLE_ERROR_REPORTING',
    'CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS',
  ]) {
    assert.equal(plan.env[name], '1')
    assert.equal(normal.env[name], name.startsWith('DISABLE_') ? '1' : undefined)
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
  return run(
    'PostToolUse',
    JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'do not echo me' },
      tool_response: { stdout, stderr, interrupted: false, isImage: false, ...extra },
    }),
  )
}

test('blocks likely personal data in prompts without echoing it', () => {
  for (const value of [
    'test+one@example.invalid',
    '/Users/User/work',
    'C:\\Users\\A B\\src',
    '/home/test/log',
    'TZ=Europe/Madrid',
    '"timeZone": "Australia/Brisbane"',
  ]) {
    const response = prompt('Check ' + value)
    assert.equal(response.decision, 'block')
    assert.equal(response.hookSpecificOutput.suppressOriginalPrompt, true)
    assert.ok(!JSON.stringify(response).includes(value))
  }
  assert.equal(prompt('Inspect https://example.test/users/list and @scope/tool. Use UTC.'), '')
})

test('edits Bash text only, preserving the rest of the result and useful context', () => {
  const result = bash(
    '"/Users/Kim Jones" /home/kim did not pass validation\nC:\\Users\\A B\\src',
    "O'Neil@example.test /Users/O'Neil/report.txt\nTime zone: America/New_York",
    { exitCode: 0 },
  )
  const normalized = JSON.parse(
    JSON.stringify(result).replace(
      /SLEEK_(HOME|EMAIL|ZONE)_[a-f0-9]{20}_/g,
      (_, type) => '[' + (type === 'ZONE' ? 'time zone' : type.toLowerCase()) + ']',
    ),
  )
  assert.deepEqual(normalized, {
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      updatedToolOutput: {
        stdout: '"[home]" [home] did not pass validation\n[home]\\src',
        stderr: '[email] [home]/report.txt\nTime zone: [time zone]',
        interrupted: false,
        isImage: false,
        exitCode: 0,
      },
    },
  })
  assert.equal(bash('https://example.test/users/index.html?sort=all'), '')
  assert.equal(bash('test@example.invalid', '', { isImage: true }), '')
  assert.equal(bash('clean output'), '')
})

test('invalid hook input yields a generic error only', () => {
  const hook = hooks.UserPromptSubmit[0].hooks[0]
  const result = spawnSync(hook.command, hook.args, {
    input: 'broken-test@example.invalid',
    encoding: 'utf8',
  })
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.doesNotMatch(result.stderr, /broken-test/)
})

const file_path = '/project/data.txt'
const original = 'one@example.test two@example.test one@example.test TZ=Europe/Paris /home/someone/work'
const read = {
  hook_event_name: 'PostToolUse',
  tool_name: 'Read',
  tool_input: { file_path },
  tool_response: { type: 'text', file: { filePath: file_path, content: original, numLines: 1 } },
}
const pre = (tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input })
const display = (delta) => ({ hook_event_name: 'MessageDisplay', delta })

test('only known placeholders in the same file are restored, without granting permissions', () => {
  const filter = privacySession({ display: true })
  const masked = filter(read).hookSpecificOutput.updatedToolOutput.file.content
  const [one, two, again] = masked.split(' ')
  assert.equal(one, again)
  assert.notEqual(one, two)
  assert.equal(filter(display(masked)).hookSpecificOutput.displayContent, original)
  assert.equal(filter(display('[email] [home]')), undefined)
  const write = pre('Write', { file_path, content: masked + ' changed' })
  assert.deepEqual(filter(write).hookSpecificOutput, {
    hookEventName: 'PreToolUse',
    updatedInput: { file_path, content: original + ' changed' },
  })
  assert.equal(
    filter(pre('Edit', { file_path, old_string: 'other', new_string: two })).hookSpecificOutput.updatedInput
      .new_string,
    'two@example.test',
  )
  for (const event of [
    pre('Bash', { command: 'echo ' + one }),
    pre('WebFetch', { url: 'https://example.test/' + two }),
    pre('Write', { file_path: '/another', content: masked }),
    pre('Edit', { file_path, old_string: one, new_string: 'foo' }),
    pre('Write', { file_path, content: one + ' SLEEK_HOME_bad' }),
    pre('Write', { file_path, content: one + ' SLEEK_EMAIL_aaaaaaaaaaaaaaaaaaaa_' }),
    { ...write, mcp_server: { name: 'Write' } },
  ])
    assert.equal(filter(event).hookSpecificOutput.permissionDecision, 'deny')
  const other = privacySession()
  assert.equal(other(write).hookSpecificOutput.permissionDecision, 'deny')
  assert.equal(other(display(other(read).hookSpecificOutput.updatedToolOutput.file.content)), undefined)
  filter({ ...read, tool_response: { type: 'text', file: { filePath: file_path, content: 'clean' } } })
  assert.equal(filter(write).hookSpecificOutput.permissionDecision, 'deny')
})

test('separate hook processes share only their session and cleanup closes the private socket', async () => {
  const server = await openPrivacy({ display: true })
  const session = launchPlan('claude', false, parent, { redact: true, socket: server.path })
  const hook = JSON.parse(session.args[1]).hooks.PostToolUse[0].hooks[0]
  async function call(event, session_id = 'one') {
    const child = spawn(hook.command, hook.args, { env: session.env })
    let out = ''
    child.stdout.on('data', (data) => {
      out += data
    })
    child.stdin.end(JSON.stringify({ session_id, ...event }))
    assert.equal((await once(child, 'close'))[0], 0)
    return out ? JSON.parse(out).hookSpecificOutput : null
  }
  try {
    const [a, b] = await Promise.all([call(read), call(read)])
    const text = a.updatedToolOutput.file.content
    assert.equal(b.updatedToolOutput.file.content, text)
    assert.equal((await call(display(text))).displayContent, original)
    assert.equal(await call(display(text), 'two'), null)
    const glob = await call({
      hook_event_name: 'PostToolUse',
      tool_name: 'Glob',
      tool_response: { filenames: ['/home/person/file'], numFiles: 1 },
    })
    assert.doesNotMatch(JSON.stringify(glob), /person/)
    assert.equal(glob.updatedToolOutput.numFiles, 1)
  } finally {
    server.close()
  }
  assert.ok(!existsSync(server.path))
  assert.match((await call(read)).updatedToolOutput.file.content, /SLEEK_EMAIL_/)
})

test('known values stay masked after losing their label and when optional saving fails', () => {
  const filter = privacySession({
    display: true,
    compactBash: () => {
      throw Error()
    },
  })
  const event = (stdout) => ({
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_response: { stdout, stderr: '' },
  })
  const id = filter(event('TZ=Europe/Paris')).hookSpecificOutput.updatedToolOutput.stdout.slice(3)
  assert.equal(
    filter(event('zone is Europe/Paris')).hookSpecificOutput.updatedToolOutput.stdout,
    'zone is ' + id,
  )
  assert.equal(filter(display(id)).hookSpecificOutput.displayContent, 'Europe/Paris')
  const rejected = filter({ hook_event_name: 'UserPromptSubmit', prompt: 'email one@example.test' })
  const token = rejected.reason.match(/SLEEK_EMAIL_\w+_/)[0]
  assert.equal(filter({ hook_event_name: 'UserPromptSubmit', prompt: 'email ' + token }), undefined)
  assert.equal(filter(display(token)).hookSpecificOutput.displayContent, 'one@example.test')
})
