import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { agents, guides } from './agents.mjs'
import { findings, likelyCredential, maskSession } from './private-text.mjs'
import { privacySession } from './privacy.mjs'
import { profiles, editorPrivacy, promptEvents } from './privacy-profiles.mjs'
import { preflight, privacyCommand } from './privacy-check.mjs'
import { launchPlan } from './tools.mjs'

const cli = fileURLToPath(new URL('./sleek.mjs', import.meta.url))
const sample = 'owner@example.invalid'
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'sleek privacy '))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  function run(args, input = '', code = 0) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      env,
      cwd: home,
      input,
      encoding: 'utf8',
      timeout: 10000,
    })
    assert.equal(result.status, code, result.stderr)
    assert.ok(!result.stdout.includes(sample) && !result.stderr.includes(sample))
    return result.stdout + result.stderr
  }
  return { home, env, run }
}

test('all launchers apply supported telemetry opt-outs independently of privacy and routing', () => {
  assert.deepEqual(Object.keys(profiles).sort(), Object.keys(agents).sort())
  assert.deepEqual(Object.keys(editorPrivacy).sort(), Object.keys(guides).sort())
  const env = {
    TZ: 'Europe/Madrid',
    HOME: '/home/test',
    OPENAI_API_KEY: 'fixture',
    SLEEK_PRIVATE: 'do not pass',
  }
  const args = ['--version']
  for (const app of Object.keys(agents)) {
    const base = launchPlan(app, false, env, { args })
    const plan = launchPlan(app, true, env, { args, privacy: true })
    assert.deepEqual(base.args, [...(profiles[app].telemetry?.args ?? []), ...args])
    assert.deepEqual(base.env, {
      TZ: env.TZ, HOME: env.HOME, OPENAI_API_KEY: env.OPENAI_API_KEY, ...profiles[app].telemetry?.env,
    })
    assert.equal(plan.env.TZ, env.TZ)
    assert.equal(plan.env.OPENAI_API_KEY, env.OPENAI_API_KEY)
    assert.equal(plan.env.SLEEK_PRIVATE, undefined)
    assert.equal(plan.args.at(-1), args[0])
    assert.match(plan.env.HTTPS_PROXY, /127\.0\.0\.1/)
    assert.ok(privacyCommand([app]).includes(agents[app]))
  }
  const plan = (app) => launchPlan(app, false, env, { privacy: true })
  assert.deepEqual(plan('codex').args, [
    '-c',
    'analytics.enabled=false',
    '-c',
    'otel.log_user_prompt=false',
    '-c',
    'otel.log_agent_responses=false',
    '-c',
    'otel.log_guardian_assessments=false',
    '-c',
    'otel.log_sse_deltas=false',
    '-c',
    'otel.tool_result.max_bytes=0',
    '-c',
    'otel.exporter="none"',
    '-c',
    'otel.trace_exporter="none"',
    '-c',
    'otel.metrics_exporter="none"',
    '-c',
    'feedback.enabled=false',
    '-c',
    'history.persistence="none"',
  ])
  assert.deepEqual(plan('copilot').args, ['--disable-client-telemetry'])
  assert.deepEqual(plan('aider').args, ['--no-analytics'])
  assert.equal(plan('gemini').env.GEMINI_TELEMETRY_LOG_PROMPTS, 'false')
  assert.equal(plan('qwen').env.QWEN_TELEMETRY_INCLUDE_SENSITIVE_SPAN_ATTRIBUTES, 'false')
  assert.equal(plan('kilo').env.KILO_TELEMETRY_LEVEL, 'off')
  assert.equal(plan('cline').env.CLINE_TELEMETRY_DISABLED, '1')
  assert.equal(plan('goose').env.GOOSE_TELEMETRY_ENABLED, 'false')
  assert.equal(plan('claude').env.DISABLE_ERROR_REPORTING, '1')
  assert.ok(launchPlan('claude', false, env, { privacy: true, redact: true }).args.includes('--settings'))
  for (const [app, arg] of [
    ['qwen', '--telemetry'],
    ['gemini', '--telemetry-log-prompts=true'],
    ['codex', 'analytics.enabled=true'],
    ['aider', '--analytics'],
  ])
    assert.throws(() => launchPlan(app, false, env, { privacy: true, args: [arg] }), /Conflicting/)
  assert.throws(() => privacyCommand(['constructor']))
  assert.throws(() => privacyCommand(['install', '__proto__']))
})

test('private values round trip in one draft, with no credentials in Claude suggestions or tool output', () => {
  const text =
    'Contact ' +
    sample +
    ' username="Fixture User" hostname=lab.example.invalid 192.0.2.88 /Users/Taylor/project TZ=UTC+08:00'
  const map = maskSession()
  const masked = map.mask(text)
  assert.equal(findings(text).length, 6)
  assert.deepEqual(findings(masked), [])
  const log = 'USER=fixture HOST=testbox file:///Users/Fixture/test TZ=+08:00'
  const safe = map.mask(log)
  assert.doesNotMatch(safe, /fixture|testbox|08:00/i)
  assert.equal(map.restore(safe), log)
  assert.doesNotMatch(masked, /owner|Fixture|lab|192\.0\.2|Taylor|UTC/)
  assert.equal(map.restore('Reply ' + masked), 'Reply ' + text)
  assert.equal(maskSession().restore(masked), masked)
  assert.equal(map.mask(text), masked)
  assert.deepEqual(findings('Version 999.0.0.1 and user guide'), [])
  const filter = privacySession({ display: true })
  for (const secret of [
    'Authorization: Bearer abcdefghijklm',
    'API_KEY=fixtureOnly',
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    'postgres://user:test@db.invalid',
    '--api-key abcdef',
    'ghp_' + 'x'.repeat(25),
  ]) {
    assert.ok(likelyCredential(secret))
    const blocked = filter({ hook_event_name: 'UserPromptSubmit', prompt: secret + ' ' + sample })
    assert.equal(blocked.decision, 'block')
    assert.doesNotMatch(blocked.reason, /SLEEK_|fixture|owner|abcde/)
    const result = filter({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_response: { stdout: secret, stderr: '' },
    })
    assert.equal(result.hookSpecificOutput.updatedToolOutput.stdout, 'SLEEK_SECRET_MASKED_')
    assert.equal(filter({ hook_event_name: 'MessageDisplay', delta: 'SLEEK_SECRET_MASKED_' }), undefined)
  }
  const giant = map.mask('username="' + 'x'.repeat(100000) + '"').split('"')[1]
  assert.equal(map.restore(giant.repeat(100)), giant.repeat(100))
})

test('preflight inspects only selected bounded text and never echoes values or private filenames', (t) => {
  const { home, run } = setup(t)
  writeFileSync(join(home, '.env'), 'PASSWORD=example')
  writeFileSync(join(home, 'notes.txt'), sample)
  for (const app of Object.keys(agents)) assert.match(preflight(app, [], home), /0 local/)
  const dir = join(home, '.cursor', 'rules')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'sensitive-name.mdc'), sample)
  const errors = run(['privacy', 'check', 'cursor-agent'], '', 1)
  assert.match(errors, /\.cursor\/rules · email/)
  assert.ok(!errors.includes(home) && !errors.includes('sensitive-name'))
  writeFileSync(join(home, 'AGENTS.md'), sample)
  assert.match(run(['launch', '--privacy', 'codex'], '', 1), /AGENTS.md · email/)
  assert.match(
    run(['launch', '--privacy', 'goose', '--token', 'hiddenValue'], '', 1),
    /Launch arguments · possible credential/,
  )
  assert.match(run(['privacy', 'check', '--stdin'], sample, 1), /email/)
  assert.match(run(['privacy', 'check', '--stdin'], 'ordinary text'), /No matching/)
  for (const text of [Buffer.from([255]), Buffer.from([0]), Buffer.alloc(1048577, 65)])
    assert.match(run(['privacy', 'check', '--stdin'], text, 1), /UTF-8/)
  for (const text of [Buffer.from([0]), Buffer.alloc(262145, 65)]) {
    writeFileSync(join(home, 'CLAUDE.md'), text)
    assert.throws(() => preflight('claude', [], home), /incomplete/)
  }
  if (process.platform !== 'win32') {
    symlinkSync(join(home, 'notes.txt'), join(home, 'GEMINI.md'))
    symlinkSync(home, join(home, '.github'))
    assert.throws(() => preflight('gemini', [], home), /incomplete/)
    assert.throws(() => preflight('copilot', [], home), /incomplete/)
  }
})

for (const [app, event] of Object.entries(promptEvents))
  test(app + ' native prompt check installs independently and preserves other settings', (t) => {
    const { home, env, run } = setup(t)
    const path = join(
      home,
      {
        codex: '.codex/hooks.json',
        agy: '.gemini/config/hooks.json',
        qwen: '.qwen/settings.json',
        gemini: '.gemini/settings.json',
      }[app],
    )
    const prior =
      app === 'agy'
        ? { keep: { enabled: false } }
        : { other: true, hooks: { [event]: [{ hooks: [{ type: 'command', command: 'keep' }] }] } }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(prior))
    const read = () => JSON.parse(readFileSync(path, 'utf8'))
    const manage = (action) => run(['privacy', action, app])
    assert.match(manage('status'), /not installed/)
    assert.match(manage('install'), /configured/)
    manage('install')
    assert.match(manage('status'), /configured/)
    const settings = read()
    const agy = app === 'agy'
    const handlers = agy ? settings['sleek-privacy'][event] : settings.hooks[event].at(-1).hooks
    assert.equal(handlers.length, 1)
    if (!agy) assert.equal(settings.hooks[event].length, 2)
    if (['codex', 'gemini'].includes(app)) {
      assert.match(run(['hooks', 'status', app]), /not installed/)
      run(['hooks', 'install', app])
      run(['hooks', 'off', app])
      assert.match(manage('status'), /configured/)
    }
    const invoke = (input) => {
      const result = spawnSync(handlers[0].command, {
        encoding: 'utf8',
        shell: true,
        cwd: home,
        env,
        input,
        timeout: 5000,
      })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stderr, '')
      assert.ok(!result.stdout.includes(sample))
      return JSON.parse(result.stdout)
    }
    const prompt = (text, other = {}) =>
      JSON.stringify(
        agy
          ? { hookEventName: event, lastUserInput: text }
          : { hook_event_name: event, prompt: text, ...other },
      )
    assert.deepEqual(invoke(prompt('Read the docs')), {})
    for (const input of [
      prompt(sample),
      prompt('TZ=Europe/Paris'),
      prompt('api_key=fixtureOnly'),
      '{bad',
      '{}',
    ]) {
      const result = invoke(input)
      if (agy) assert.equal(result.terminationBehavior, 'terminate')
      else assert.equal(result.decision, app === 'gemini' ? 'deny' : 'block')
    }
    if (app === 'qwen') assert.equal(invoke(prompt('clean', { submitted_prompt: sample })).decision, 'block')
    const extra = read()
    extra.preserve = { after: true }
    writeFileSync(path, JSON.stringify(extra))
    manage('uninstall')
    if (['codex', 'gemini'].includes(app)) {
      assert.match(run(['hooks', 'status', app]), /installed · off/)
      run(['hooks', 'uninstall', app])
    }
    assert.deepEqual(read(), { ...prior, preserve: extra.preserve })
    assert.ok(!existsSync(join(home, '.config/sleekagent/hooks/', 'privacy-' + app + '.json')))
  })

test('never overwrite an existing named hook or rewrite disabled or invalid settings', (t) => {
  const { home, run } = setup(t)
  mkdirSync(join(home, '.gemini/config'), { recursive: true })
  for (const [app, name, text] of [
    ['agy', 'config/hooks.json', '{"sleek-privacy":{"enabled":false}}'],
    ['gemini', 'settings.json', '{"hooksConfig":{"enabled":false}}'],
    ['gemini', 'settings.json', 'broken'],
  ]) {
    const path = join(home, '.gemini', name)
    writeFileSync(path, text)
    run(['privacy', 'install', app], '', 1)
    assert.equal(readFileSync(path, 'utf8'), text)
  }
})
