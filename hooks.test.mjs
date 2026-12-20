import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, statSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { saverResult } from './saver.mjs'
import { agents, savers, clientList } from './agents.mjs'
import { launchPlan } from './tools.mjs'

function sandbox(t) {
  const home = mkdtempSync(join(tmpdir(), 'sleek setup '))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }
  function cli(...args) {
    const result = spawnSync(process.execPath, ['sleek.mjs', 'hooks', ...args], { env, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  return { home, env, cli }
}

const log = 'waiting for installation\n'.repeat(30) + 'Error: keep me\n'
const events = {
  claude: {
    hook_event_name: 'PostToolUse',
    tool_name: 'Bash',
    tool_response: { stdout: log, stderr: '', interrupted: false },
  },
  codex: { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_response: log },
  gemini: {
    hook_event_name: 'AfterTool',
    tool_name: 'run_shell_command',
    tool_response: { llmContent: log },
  },
}

test('every listed CLI is allowlisted, proxy scoped and receives passthrough arguments', () => {
  for (const app of Object.keys(agents)) {
    assert.ok(clientList().includes('sleek launch --relay ' + app))
    const plan = launchPlan(app, true, {}, { args: ['x', '--foo'] })
    assert.deepEqual(plan.args.slice(-2), ['x', '--foo'])
    assert.equal(plan.command, app)
    assert.equal(plan.env.HTTPS_PROXY, 'http://127.0.0.1:17890')
  }
  for (const app of ['__proto__', 'code;sh', 'constructor', '/tmp/claude'])
    assert.throws(() => launchPlan(app, false))
})

for (const app of savers)
  test(app + ' install, hooks, enable, disable and uninstall preserve unrelated settings', (t) => {
    const { home, env, cli } = sandbox(t)
    const path = join(home, '.' + app, app === 'codex' ? 'hooks.json' : 'settings.json')
    const key = events[app].hook_event_name
    const prior = {
      other: true,
      hooks: { [key]: [{ matcher: 'Read', hooks: [{ type: 'command', command: 'keep' }] }] },
    }
    mkdirSync(join(home, '.' + app))
    writeFileSync(path, JSON.stringify(prior))
    assert.match(cli('status', app), /not installed/)
    cli('install', app)
    cli('install', app)
    const config = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(config.hooks.SessionStart.length, 1)
    assert.equal(config.hooks[key].length, 2)
    assert.equal(config.other, true)
    const cmd = config.hooks[key][1].hooks[0].command
    const run = () => {
      const result = spawnSync(cmd, {
        shell: true,
        env,
        input: JSON.stringify(events[app]),
        encoding: 'utf8',
      })
      assert.equal(result.status, 0, result.stderr)
      return result.stdout
    }
    assert.match(cli('status', app), /installed · on/)
    assert.match(run(), /repeated 30 times/)
    cli('off', app)
    assert.equal(run(), '')
    cli('on', app)
    assert.match(run(), /Error: keep me/)
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o077, 0)
    cli('uninstall', app)
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), prior)
    assert.equal(run(), '')
  })

test('native result contracts keep unrelated tools, errors, binary and structured results intact', () => {
  assert.equal(saverResult('claude', events.claude).hookSpecificOutput.updatedToolOutput.stderr, '')
  assert.equal(saverResult('codex', events.codex).continue, false)
  assert.equal(saverResult('gemini', events.gemini).decision, 'deny')
  for (const app of savers) {
    assert.equal(saverResult(app, { ...events[app], tool_name: 'Read' }), undefined)
    assert.equal(saverResult(app, { ...events[app], mcp_context: {} }), undefined)
  }
  for (const text of [
    '\0' + log,
    JSON.stringify({ log }, null, 2),
    'error: example\n'.repeat(30),
    'ordinary text',
  ])
    assert.equal(saverResult('codex', { ...events.codex, tool_response: text }), undefined)
  assert.equal(
    saverResult('claude', {
      ...events.claude,
      tool_response: { ...events.claude.tool_response, isImage: true },
    }),
    undefined,
  )
  assert.equal(saverResult('gemini', { ...events.gemini, tool_response: { llmContent: [log] } }), undefined)
})

test('malformed and linked config files are left untouched', (t) => {
  const { home, cli } = sandbox(t)
  const dir = join(home, '.claude'),
    path = join(dir, 'settings.json')
  mkdirSync(dir)
  writeFileSync(path, '{broken')
  assert.throws(() => cli('install', 'claude'), /regular, owned JSON/)
  assert.equal(readFileSync(path, 'utf8'), '{broken')
  if (process.platform !== 'win32') {
    rmSync(path)
    const target = join(home, 'mine.json')
    writeFileSync(target, '{}')
    symlinkSync(target, path)
    assert.throws(() => cli('install', 'claude'), /regular, owned JSON/)
    assert.equal(readFileSync(target, 'utf8'), '{}')
  }
})

test('linked install sends no tool content, checks at startup and stops on offline or revoked access', async (t) => {
  const { home, env } = sandbox(t)
  let enabled = true,
    fail = false
  const requests = []
  let changeDuringSetup = false
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    requests.push({ path: req.url, data: JSON.parse(text) })
    if (changeDuringSetup)
      writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ keep: 'new user settings' }))
    res
      .writeHead(fail ? 403 : 200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ enabled, ok: true }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const exec = async (args, input = '', expected = 0) => {
    const child = spawn(process.execPath, args, { env })
    let out = '',
      err = ''
    child.stdout.on('data', (b) => (out += b))
    child.stderr.on('data', (b) => (err += b))
    child.stdin.end(input)
    assert.equal((await once(child, 'close'))[0], expected, err)
    return out
  }
  const install = ['sleek.mjs', 'hooks', 'install', 'claude', '--account', origin]
  const event = ['saver-hook.mjs', 'claude']
  const start = () =>
    exec(event, JSON.stringify({ hook_event_name: 'SessionStart', cwd: 'never transmit me' }))
  const tool = () => exec(event, JSON.stringify(events.claude))
  const code = '1'.repeat(32)
  await exec(install, code + '\n')
  assert.equal(requests[0].path, '/api/hook-link')
  assert.deepEqual(Object.keys(requests[0].data).sort(), ['client', 'code', 'id', 'token'])
  const { token } = requests[0].data
  assert.ok(!readFileSync(join(home, '.claude', 'settings.json'), 'utf8').includes(token))
  assert.equal(await tool(), '')
  await start()
  assert.match(await tool(), /repeated/)
  enabled = false
  await start()
  assert.equal(await tool(), '')
  enabled = true
  await start()
  assert.match(await tool(), /repeated/)
  fail = true
  await start()
  assert.equal(await tool(), '')
  assert.equal(requests.length, 5)
  for (const r of requests.slice(1)) assert.deepEqual(r, { path: '/api/hook-sync', data: { token } })
  await exec(['sleek.mjs', 'hooks', 'uninstall', 'claude'])
  assert.equal(requests.at(-1).path, '/api/hook-remove')
  await exec(install, code + '\n', 1)
  assert.equal(JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')).hooks, undefined)
  changeDuringSetup = true
  await exec(install, code + '\n', 1)
  assert.deepEqual(JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')), {
    keep: 'new user settings',
  })
})
