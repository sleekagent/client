import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, existsSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agents } from './agents.mjs'
import { launchPlan } from './tools.mjs'

const cli = fileURLToPath(new URL('./sleek.mjs', import.meta.url))
const identity = {
  HOME: '/test/home',
  LANG: 'en_GB.UTF-8',
  TZ: 'Europe/Lisbon',
  ANTHROPIC_API_KEY: 'synthetic',
  ANTHROPIC_BASE_URL: 'https://authorized.example.invalid',
  OPENAI_BASE_URL: 'https://api.example.invalid',
  OPENAI_API_KEY: 'synthetic',
  GEMINI_API_KEY: 'synthetic',
  NODE_EXTRA_CA_CERTS: 'fixture-ca',
  SSL_CERT_FILE: 'fixture-cert',
  HTTPS_PROXY: 'http://approved.invalid',
}
const collection = {
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector.invalid',
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://traces.invalid',
  OTEL_EXPORTER_OTLP_LOGS_HEADERS: 'synthetic',
  OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: 'http://metrics.invalid',
}
test('privacy protects diagnostics separately from authentication, time zone and routing', () => {
  const parent = Object.freeze({ ...identity, ...collection, SLEEK_PRIVATE: 'fixture' })
  for (const app of Object.keys(agents)) {
    for (const privacy of [true, false]) {
      for (const relay of [true, false]) {
        const { command, env } = launchPlan(app, relay, parent, { privacy })
        assert.equal(command, app)
        for (const [key, value] of Object.entries(identity))
          assert.equal(env[key], relay && key === 'HTTPS_PROXY' ? 'http://127.0.0.1:17890' : value)
        for (const key of [
          'SLEEK_PRIVATE',
          'NODE_TLS_REJECT_UNAUTHORIZED',
          'CLAUDE_CODE_OAUTH_TOKEN',
          'ANTHROPIC_AUTH_TOKEN',
          'OPENAI_ORG_ID',
          'GITHUB_TOKEN',
          'USER_AGENT',
          'ALL_PROXY',
        ])
          assert.equal(env[key], undefined)
        const clean = privacy && ['claude', 'goose', 'copilot', 'kilo', 'opencode', 'openclaw'].includes(app)
        for (const [key, value] of Object.entries(collection))
          assert.equal(env[key], clean ? undefined : value)
        assert.equal(env.OTEL_SDK_DISABLED, clean ? 'true' : undefined)
      }
    }
  }
})

test('product preferences apply without hooks, account, privacy or relay', () => {
  const expected = {
    claude: { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' },
    codex: ['-c', 'analytics.enabled=false'],
    gemini: { GEMINI_TELEMETRY_ENABLED: 'false', GEMINI_TELEMETRY_LOG_PROMPTS: 'false' },
    qwen: {
      QWEN_USAGE_STATISTICS_ENABLED: 'false',
      QWEN_TELEMETRY_ENABLED: 'false',
      QWEN_TELEMETRY_LOG_PROMPTS: 'false',
      QWEN_TELEMETRY_INCLUDE_SENSITIVE_SPAN_ATTRIBUTES: 'false',
    },
    aider: ['--no-analytics'],
    copilot: ['--disable-client-telemetry'],
    cline: { CLINE_TELEMETRY_DISABLED: '1' },
    goose: { GOOSE_TELEMETRY_ENABLED: 'false' },
    kilo: { KILO_TELEMETRY_LEVEL: 'off' },
    openclaw: { DO_NOT_TRACK: '1', CLAWHUB_DISABLE_TELEMETRY: '1' },
  }
  for (const app of Object.keys(agents)) {
    const settings = expected[app] ?? {}
    const args = Array.isArray(settings) ? settings : []
    const env = Array.isArray(settings) ? {} : settings
    const enabled = Object.fromEntries(Object.keys(env).map((key) => [key, 'unexpected']))
    const result = launchPlan(app, false, enabled)
    assert.deepEqual(result, { command: app, args, env })
  }
})

test('pre-existing content capture is disabled on private launches without changing the parent', () => {
  const parent = Object.freeze({
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: '1',
    OTEL_LOG_RAW_API_BODIES: 'file:/tmp',
    OTEL_LOG_USER_PROMPTS: '1',
    OTEL_LOG_TOOL_CONTENT: '1',
    OTEL_LOG_TOOL_DETAILS: '1',
    OTEL_LOG_ASSISTANT_RESPONSES: '1',
    OTEL_LOG_MANAGED_SETTINGS: '1',
  })
  for (const options of [{ privacy: true }, { redact: true }]) {
    const { env } = launchPlan('claude', false, parent, options)
    for (const key of Object.keys(parent)) assert.equal(env[key], '0')
    assert.equal(env.DISABLE_FEEDBACK_COMMAND, '1')
    assert.equal(env.DISABLE_AUTOUPDATER, undefined)
    assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, undefined)
  }
  const { env } = launchPlan(
    'copilot',
    false,
    {
      COPILOT_OTEL_FILE_EXPORTER_PATH: '/tmp/collector',
      COPILOT_OTEL_ENABLED: 'true',
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT: 'SPAN_ONLY',
    },
    { privacy: true },
  )
  assert.equal(env.COPILOT_OTEL_FILE_EXPORTER_PATH, undefined)
  assert.equal(env.COPILOT_OTEL_ENABLED, 'false')
  assert.equal(env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT, 'NO_CONTENT')
  for (const arg of [
    '--config=otel={}',
    'otel.trace_exporter="otlp-http"',
    'otel.metrics_exporter="statsig"',
    '-cotel.exporter.otlp-http.endpoint="local"',
    'analytics.enabled=true',
    'feedback.enabled=true',
  ])
    assert.throws(() => launchPlan('codex', false, {}, { privacy: true, args: [arg] }), /Conflicting/)
})

function isolated(t) {
  const home = mkdtempSync(join(tmpdir(), 'sleek-account-check-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { HOME: home, USERPROFILE: home, PATH: home, SystemRoot: process.env.SystemRoot }
  function run(args, status = 0) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: home,
      env,
      encoding: 'utf8',
      timeout: 10000,
    })
    assert.equal(result.status, status, result.stderr)
    assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/)
    return result.stdout
  }
  return { home, env, run }
}

test('Gemini requires explicit setup and keeps unrelated hooks, credentials and preferences', (t) => {
  const { home, env, run } = isolated(t)
  const config = join(home, '.gemini', 'settings.json')
  const off = ['privacy', 'telemetry-off', 'gemini']
  const status = ['privacy', 'telemetry-status', 'gemini']
  assert.match(run(status), /not explicitly off/)
  assert.equal(existsSync(config), false)
  run(['privacy', 'install', 'gemini'])
  const prior = JSON.parse(readFileSync(config))
  prior.security = { auth: { selectedType: 'private-fixture' } }
  prior.privacy = { usageStatisticsEnabled: true, other: true }
  prior.telemetry = { enabled: true, logPrompts: true, otlpEndpoint: 'private-fixture' }
  writeFileSync(config, JSON.stringify(prior))
  assert.match(run(off), /usage statistics off/)
  const updated = readFileSync(config, 'utf8')
  const expected = {
    ...prior,
    privacy: { ...prior.privacy, usageStatisticsEnabled: false },
    telemetry: { ...prior.telemetry, enabled: false, logPrompts: false },
  }
  assert.deepEqual(JSON.parse(updated), expected)
  run(off)
  assert.match(run(status), /OpenTelemetry and prompt logging off/)
  assert.equal(readFileSync(config, 'utf8'), updated)
  assert.match(run(['privacy', 'status', 'gemini']), /configured/)
  run(['privacy', 'uninstall', 'gemini'])
  assert.equal(JSON.parse(readFileSync(config)).privacy.usageStatisticsEnabled, false)
  env.GEMINI_CLI_HOME = join(home, 'alternative')
  assert.match(run(status), /not explicitly off/)
  run(off)
  assert.equal(existsSync(join(env.GEMINI_CLI_HOME, '.gemini', 'settings.json')), true)
})

test('Gemini refuses malformed and linked settings without clobbering the file', (t) => {
  const { home, run } = isolated(t)
  const config = join(home, '.gemini', 'settings.json')
  mkdirSync(dirname(config))
  const off = ['privacy', 'telemetry-off', 'gemini']
  for (const content of ['!', '{"privacy":[]}', '{"telemetry":"private-fixture"}']) {
    writeFileSync(config, content)
    run(off, 1)
    assert.equal(readFileSync(config, 'utf8'), content)
  }
  if (process.platform !== 'win32') {
    const other = join(home, 'other')
    writeFileSync(other, '{}')
    rmSync(config)
    symlinkSync(other, config)
    run(off, 1)
    assert.equal(readFileSync(other, 'utf8'), '{}')
  }
})

test(
  'one failed launch stays failed without any automatic resubmission',
  { skip: process.platform === 'win32' },
  (t) => {
    const { home, run } = isolated(t)
    const bin = join(home, 'codex')
    writeFileSync(bin, '#!/bin/sh\necho attempted >> attempts\nexit 77\n', { mode: 0o700 })
    run(['launch', '--privacy', 'codex'], 77)
    assert.equal(readFileSync(join(home, 'attempts'), 'utf8'), 'attempted\n')
  },
)
