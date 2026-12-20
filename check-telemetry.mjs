// Optional macOS regression check. Use native, trusted executables only.
// Synthetic requests go to a loopback model and collector. No response body,
// prompt, session identifiers, keys, file paths or request headers are logged.
import { createServer } from 'node:http'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { join, dirname, isAbsolute, basename } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./sleek.mjs', import.meta.url))
const question = 'Return just the word ready'
if (process.platform !== 'darwin') throw Error('Requires the macOS network sandbox.')
async function check(app, mode, binary, index) {
  const home = mkdtempSync(join(tmpdir(), 'sleek-isolated-'))
  const cwd = join(home, 'test-workspace')
  const summary = { app, index, mode, modelCalls: 0, logs: 0, traces: 0, metrics: 0, other: 0 }
  const persistent = mode === 'saved-profile'
  const nativeControl = mode === 'analytics-control'
  const resumable = mode === 'resumable'
  const skipHistory = mode === 'skip-history'
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    let body = ''
    for await (const chunk of req) body += chunk
    const signal = path.split('/').at(-1)
    if (path.startsWith('/v1/') && ['logs', 'traces', 'metrics'].includes(signal)) {
      summary[signal]++
      res.writeHead(200, { 'Content-Type': 'application/x-protobuf' }).end()
      return
    }
    if (req.method !== 'POST' || (path !== '/v1/messages' && path !== '/v1/responses')) {
      summary.other++
      summary.extraBody ||= Boolean(body)
      summary.unknownRequest ||= !(
        (req.method === 'HEAD' && path === '/api/hello') ||
        (req.method === 'GET' && path === '/v1/responses')
      )
      res.writeHead(req.headers.upgrade ? 426 : 404).end()
      return
    }
    summary.modelCalls++
    let input
    try {
      input = JSON.parse(body)
    } catch {
      res.writeHead(400).end()
      return
    }
    summary.prompt = body.includes(question)
    summary.directory = body.includes('test-workspace')
    summary.tools = !!input.tools?.length
    summary.metadata = !!input.metadata
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = (type, data) =>
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
    if (app === 'claude') {
      const message = {
        id: 'msg_example',
        type: 'message',
        role: 'assistant',
        model: input.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 8, output_tokens: 1 },
      }
      send('message_start', { message })
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'ready' } })
      send('content_block_stop', { index: 0 })
      send('message_delta', {
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 1 },
      })
      send('message_stop', {})
    } else {
      const item = {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'ready' }],
      }
      send('response.created', { response: { id: 'resp_1' } })
      send('response.output_item.done', { output_index: 0, item })
      send('response.completed', { response: { id: 'resp_1', status: 'completed', output: [item] } })
    }
    res.end()
  })
  try {
    mkdirSync(cwd)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = server.address().port
    const base = 'http://127.0.0.1:' + port
    const sandbox =
      '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:' +
      port +
      '")(remote unix-socket))'
    const env = {
      HOME: home,
      USERPROFILE: home,
      TMPDIR: home,
      USER: 'fixture',
      LOGNAME: 'fixture',
      SHELL: '/bin/zsh',
      PATH: [dirname(binary), dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
      LANG: 'en_US.UTF-8',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    }
    let args
    if (app === 'claude') {
      Object.assign(env, {
        ANTHROPIC_API_KEY: 'sk-ant-fixture-only',
        ANTHROPIC_BASE_URL: base,
        CLAUDE_CONFIG_DIR: join(home, 'config'),
        DISABLE_AUTOUPDATER: '1',
        CLAUDE_CODE_ENABLE_TELEMETRY: '1',
        OTEL_LOG_USER_PROMPTS: '1',
        OTEL_LOGS_EXPORTER: 'otlp',
        OTEL_METRICS_EXPORTER: 'otlp',
        OTEL_EXPORTER_OTLP_ENDPOINT: base,
        OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
        OTEL_LOGS_EXPORT_INTERVAL: '100',
        OTEL_METRIC_EXPORT_INTERVAL: '100',
      })
      if (skipHistory) env.CLAUDE_CODE_SKIP_PROMPT_HISTORY = '1'
      args = [
        ...(resumable || skipHistory ? [] : ['--no-session-persistence']),
        '--max-turns',
        '1',
        '-p',
        question,
      ]
      if (persistent) {
        mkdirSync(env.CLAUDE_CONFIG_DIR)
        writeFileSync(
          join(env.CLAUDE_CONFIG_DIR, 'settings.json'),
          JSON.stringify({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1', OTEL_LOG_USER_PROMPTS: '1' } }),
        )
        delete env.CLAUDE_CODE_ENABLE_TELEMETRY
        delete env.OTEL_LOG_USER_PROMPTS
      }
    } else {
      env.CODEX_HOME = join(home, '.codex')
      env.CODEX_API_KEY = 'fixture-only'
      mkdirSync(env.CODEX_HOME)
      const exporter = (signal) =>
        '{ otlp-http = { endpoint = "' + base + '/v1/' + signal + '", protocol = "binary" } }'
      writeFileSync(
        join(env.CODEX_HOME, 'config.toml'),
        (persistent
          ? ['openai_base_url = "' + base + '/v1"', '[analytics]', 'enabled = true']
          : [
              'openai_base_url = "' + base + '/v1"',
              '[otel]',
              'log_user_prompt = true',
              'log_agent_responses = true',
              'log_guardian_assessments = true',
              'log_sse_deltas = true',
              'tool_result.max_bytes = 2048',
              'exporter = ' + exporter('logs'),
              'trace_exporter = ' + exporter('traces'),
              'metrics_exporter = ' + exporter('metrics'),
            ]
        ).join('\n'),
      )
      args = ['exec', '--skip-git-repo-check', ...(resumable ? [] : ['--ephemeral']), question]
    }
    if (persistent)
      execFileSync(process.execPath, [cli, 'privacy', 'telemetry-off', app], { env, cwd, stdio: 'ignore' })
    // Older Codex builds can stop even custom metrics on analytics opt-out.
    // Confirm each signal first, using only the disposable loopback fixture.
    const flags = resumable || skipHistory ? ['--privacy'] : mode ? [mode] : []
    const command = nativeControl
      ? [binary, '-c', 'analytics.enabled=true', ...args]
      : persistent
        ? [binary, ...args]
        : [process.execPath, cli, 'launch', ...flags, app, ...args]
    const child = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, ...command], {
      env,
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    let stdout = ''
    child.stdout.on('data', (buf) => (stdout += buf))
    child.stderr.resume()
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {}
    }, 18000)
    const [status] = await once(child, 'close')
    clearTimeout(timer)
    summary.status = status
    summary.ready = stdout.includes('ready')
    summary.promptOnDisk = promptOnDisk(home, question)
    console.log(JSON.stringify(summary))
    return summary
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(home, { recursive: true, force: true })
  }
}

// Check for the exact synthetic text in disposable regular files only.
// An absent marker does not exclude encrypted, encoded or external copies.
function promptOnDisk(home, sample) {
  for (const file of readdirSync(home, { withFileTypes: true })) {
    const path = join(home, file.name)
    if (file.isDirectory() && promptOnDisk(path, sample)) return true
    if (file.isFile() && readFileSync(path).includes(sample)) return true
  }
  return false
}

// This tests hook timing and storage, not the account-level telemetry toggle.
// Use an embedded language server and a dummy key. Only loopback is allowed.
function checkAntigravity(binary, index) {
  const home = mkdtempSync('/private/tmp/sleek-agy-')
  try {
    const cwd = join(home, 'workspace')
    mkdirSync(cwd)
    const env = {
      HOME: home,
      USERPROFILE: home,
      TMPDIR: home,
      USER: 'fixture',
      SHELL: '/bin/zsh',
      PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
      LANG: 'en_US.UTF-8',
      NO_COLOR: '1',
      GEMINI_API_KEY: 'fixture-only',
    }
    const sandbox =
      '(version 1)(allow default)(deny network-outbound)' +
      '(allow network-outbound (remote ip "localhost:*"))' +
      '(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.coreservices.launchservicesd"))' +
      '(deny process-exec (literal "/usr/bin/open"))' +
      '(deny file-read* file-write* (subpath ' +
      JSON.stringify(join(homedir(), '.gemini')) +
      ')' +
      '(subpath ' +
      JSON.stringify(join(homedir(), 'Library')) +
      '))'
    const sample = 'test@example.invalid'
    execFileSync(process.execPath, [cli, 'privacy', 'install', 'agy'], { env, cwd, stdio: 'ignore' })
    const result = spawnSync(
      '/usr/bin/sandbox-exec',
      [
        '-p',
        sandbox,
        binary,
        '--no-server',
        '--settings',
        '{"modelProvider":"gemini"}',
        '--print-timeout',
        '6s',
        '-p',
        sample,
      ],
      { env, cwd, timeout: 12000, encoding: 'utf8' },
    )
    const blocked = (result.stdout + result.stderr).includes('Sleek detected possible personal data')
    console.log(
      JSON.stringify({
        app: 'agy',
        index,
        status: result.status,
        blocked,
        promptOnDisk: promptOnDisk(home, sample),
      }),
    )
    if (!blocked || !result.status || result.error)
      throw Error('Could not verify the Antigravity prompt hook.')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

const binaries = process.argv.slice(2)
if (
  !binaries.length ||
  binaries.some((binary) => !isAbsolute(binary) || !['claude', 'codex', 'agy'].includes(basename(binary)))
)
  throw Error('Pass the absolute path of a trusted claude, codex or agy CLI binary.')
for (const [index, binary] of binaries.entries()) {
  const id = basename(binary)
  if (id === 'agy') {
    checkAntigravity(binary, index)
    continue
  }
  for (const mode of [
    ...(id === 'codex' ? ['analytics-control'] : []),
    '',
    '--privacy',
    'resumable',
    'saved-profile',
    ...(id === 'claude' ? ['--redact', 'skip-history'] : []),
  ]) {
    const result = await check(id, mode, binary, index)
    const control = id === 'codex' ? mode === 'analytics-control' : !mode
    const valid = control
      ? result.logs > 0 && result.metrics > 0 && (id !== 'codex' || result.traces > 0)
      : !mode
        ? result.logs > 0 && result.traces > 0
        : result.logs + result.traces + result.metrics === 0
    if (
      !valid ||
      result.status !== 0 ||
      !result.ready ||
      !result.prompt ||
      (mode !== 'resumable' && result.promptOnDisk) ||
      result.modelCalls !== 1 ||
      result.extraBody ||
      result.unknownRequest
    ) {
      if (control && !result.metrics)
        console.error(
          'No positive metrics control for binary ' + index + '. Its metrics opt-out is unverified.',
        )
      console.error(
        'Unexpected collector, model or connection behavior. Review the client version before relying on this result.',
      )
      process.exitCode = 1
    }
  }
}
