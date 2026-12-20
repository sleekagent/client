// Optional macOS regression check. Use native, trusted executables only.
// Synthetic requests go to a loopback model and collector. No response body,
// prompt, session identifiers, keys, file paths or request headers are logged.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join, dirname, isAbsolute, basename } from 'node:path'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./sleek.mjs', import.meta.url))
const question = 'Return just the word ready'
if (process.platform !== 'darwin') throw Error('Requires the macOS network sandbox.')
async function check(app, mode, binary) {
  const home = mkdtempSync(join(tmpdir(), 'sleek-isolated-'))
  const cwd = join(home, 'test-workspace')
  const summary = { app, mode, modelCalls: 0, logs: 0, traces: 0, metrics: 0, other: 0 }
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
      args = ['--no-session-persistence', '--max-turns', '1', '-p', question]
    } else {
      env.CODEX_HOME = join(home, '.codex')
      env.CODEX_API_KEY = 'fixture-only'
      mkdirSync(env.CODEX_HOME)
      const exporter = (signal) =>
        '{ otlp-http = { endpoint = "' + base + '/v1/' + signal + '", protocol = "binary" } }'
      writeFileSync(
        join(env.CODEX_HOME, 'config.toml'),
        [
          'openai_base_url = "' + base + '/v1"',
          '[otel]',
          'log_user_prompt = true',
          'exporter = ' + exporter('logs'),
          'trace_exporter = ' + exporter('traces'),
          'metrics_exporter = ' + exporter('metrics'),
        ].join('\n'),
      )
      args = ['exec', '--skip-git-repo-check', '--ephemeral', question]
    }
    const child = spawn(
      '/usr/bin/sandbox-exec',
      ['-p', sandbox, process.execPath, cli, 'launch', ...(mode ? [mode] : []), app, ...args],
      { env, cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    )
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
    console.log(JSON.stringify(summary))
    return summary
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(home, { recursive: true, force: true })
  }
}

const binaries = process.argv.slice(2)
if (
  !binaries.length ||
  binaries.some((binary) => !isAbsolute(binary) || !['claude', 'codex'].includes(basename(binary)))
)
  throw Error('Pass the absolute path of a trusted claude or codex CLI binary.')
for (const binary of binaries) {
  const id = basename(binary)
  for (const mode of ['', '--privacy', ...(id === 'claude' ? ['--redact'] : [])]) {
    const result = await check(id, mode, binary)
    const valid = mode
      ? result.logs + result.traces + result.metrics === 0
      : result.logs > 0 && result.metrics > 0 && (id !== 'codex' || result.traces > 0)
    if (
      !valid ||
      result.status !== 0 ||
      !result.ready ||
      !result.prompt ||
      result.modelCalls !== 1 ||
      result.extraBody ||
      result.unknownRequest
    ) {
      console.error(
        'Unexpected collector, model or connection behavior. Review the client version before relying on this result.',
      )
      process.exitCode = 1
    }
  }
}
