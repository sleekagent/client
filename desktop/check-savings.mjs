// Exercise real desktop controls and the exact installed commands in a disposable home.
// Pass a packaged executable path to run the same flow without the source checkout.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { measure } from '../savings.mjs'
import { compact } from '../tools.mjs'

const home = mkdtempSync(join(tmpdir(), 'sleek isolated desktop '))
const exe = process.argv[2] && resolve(process.argv[2])
const env = {
  HOME: home, USERPROFILE: home, PATH: '/usr/bin:/bin', TMPDIR: home,
  CLAUDE_CONFIG_DIR: join(home, '.claude'), CODEX_HOME: join(home, '.codex'),
  SystemRoot: process.env.SystemRoot,
}
const settings = id => join(home, '.' + id, id === 'codex' ? 'hooks.json' : 'settings.json')
const read = id => JSON.parse(readFileSync(settings(id), 'utf8'))
const message = 'Waiting for a reply about the delivery date.\n'.repeat(12) + 'Completed.'
const example = measure(message, compact(message))
const events = {
  claude: { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_response: { stdout: message, stderr: '' } },
  codex: { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_response: message },
  gemini: { hook_event_name: 'AfterTool', tool_name: 'run_shell_command', tool_response: { llmContent: message } },
}
const original = { unrelated: 'preserve me', hooks: { PostToolUse: [{ matcher: 'Read', hooks: [] }] } }
const errors = []
const commands = {}
function run(id, event = events[id]) {
  // Only the fixture's newly generated command is invoked.
  assert.ok(commands[id].endsWith('saver-hook.mjs" ' + id))
  const child = spawnSync(commands[id], {
    cwd: home, shell: true, env, input: JSON.stringify(event), encoding: 'utf8', timeout: 8000,
  })
  assert.equal(child.status, 0, child.stderr)
  return child.stdout
}
let desktop
async function open() {
  desktop = await electron.launch({
    executablePath: exe, args: [...(exe ? [] : ['.']), '--user-data-dir=' + join(home, 'desktop')],
    env, timeout: 12000,
  })
  assert.equal(await desktop.evaluate(() => process.getBuiltinModule('node:os').homedir()), home)
  const page = await desktop.firstWindow()
  page.setDefaultTimeout(5500)
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => { if (/^https?:/.test(req.url())) errors.push('Unexpected request') })
  await page.waitForSelector('#power')
  await page.screenshot({path:'output/compact-vpn.png', scale:'css'})
  await page.click('#power')
  assert.equal(await page.locator('#pairCode').isVisible(),true)
  await page.click('nav [data-page=savings]')
  await page.waitForSelector('.saverRow')
  return page
}
try {
  for (const id of Object.keys(events)) {
    mkdirSync(join(home, '.' + id))
    writeFileSync(settings(id), JSON.stringify(original))
  }
  let page = await open()
  const total = () => page.locator('#total').innerText()
  assert.equal(await total(), '0')
  await page.screenshot({ path: 'output/savings-setup.png', scale: 'css', fullPage: true })
  for (const [id, event] of Object.entries(events)) {
    const row = page.locator('#saver-' + id)
    assert.deepEqual(read(id), original)
    await row.locator('.enable').click()
    await row.locator('[aria-checked=true]').waitFor()
    if (id === 'gemini') {
      assert.equal(read(id).tools.truncateToolOutputThreshold, 12000)
      assert.deepEqual(read(id).hooks, original.hooks)
      continue
    }
    const { hooks } = read(id)
    assert.equal(hooks.SessionStart.length, 1)
    commands[id] = hooks[event.hook_event_name].at(-1).hooks[0].command
    if (exe) assert.ok(commands[id].includes('app.asar'))
    assert.equal(run(id, { hook_event_name: 'SessionStart' }), '')
    if (id === 'codex') assert.match(await page.locator('#saverNotice').innerText(), /\/hooks/)
  }
  assert.equal(await total(), '0')
  await desktop.close()
  desktop = null
  for (const id of Object.keys(commands)) assert.match(run(id), /repeated 12 times/)
  page = await open()
  assert.equal(await total(), String(example.saved * 2))
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('.switch')].every(b => b.scrollWidth <= b.clientWidth)))
  await page.screenshot({ path: 'output/savings-dashboard.png', scale: 'css', fullPage: true })
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(340, 480))
  await page.locator('#manual summary').click()
  await page.click('#example')
  await page.waitForSelector('#previewRate:visible')
  assert.equal(await page.inputValue('#result'), compact(await page.inputValue('#logs')))
  assert.equal(await total(), String(example.saved * 2))
  await page.fill('#logs', message)
  assert.equal(await page.isVisible('#previewRate'), false)
  assert.equal(await page.isVisible('#example'), false)
  await page.click('#check')
  await page.waitForSelector('#result:visible')
  assert.equal(await page.inputValue('#result'), compact(message))
  await page.click('#clear')
  assert.equal(await page.inputValue('#result'), '')
  await page.fill('#logs', 'A short meeting note.')
  await page.click('#check')
  await page.waitForSelector('#saved:text("No savings found")')
  assert.equal(await page.locator('#filter').isVisible(), false)
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.locator('#manual summary').click()
  await page.click('nav [data-page=options]')
  await page.locator('#advanced summary').click()
  await page.selectOption('#mode', 'full')
  assert.equal(await page.locator('aside').isVisible(), false)
  await page.click('nav [data-page=savings]')
  assert.equal(await page.locator('#savingsPanel').isVisible(), true)
  // Avoid OS dialogs during the automated run and exercise both confirmation paths.
  await page.evaluate(() => { window.confirm = () => false })
  await page.click('#saver-claude .remove')
  assert.ok(read('claude').hooks.SessionStart)
  await page.evaluate(() => { window.confirm = () => true })
  for (const id of Object.keys(events)) {
    const row = page.locator('#saver-' + id)
    await row.locator('.switch').click()
    await row.locator('[aria-checked=false]').waitFor()
    if (id !== 'gemini') assert.equal(run(id), '')
    else assert.deepEqual(read(id), original)
    await row.locator('.switch').click()
    await row.locator('[aria-checked=true]').waitFor()
    if (id !== 'gemini') assert.match(run(id), /repeated 12 times/)
    else assert.equal(read(id).tools.truncateToolOutputThreshold, 12000)
    await row.locator('.remove').click()
    await row.locator('.enable').waitFor()
    assert.deepEqual(read(id), original)
    if (id !== 'gemini') assert.equal(run(id), '')
    else assert.deepEqual(read(id), original)
  }
  assert.equal(await total(), (example.saved * 4).toLocaleString())
  await page.click('#about summary')
  await page.click('#resetTotals')
  await page.waitForSelector('#total:text-is("0")')
  assert.deepEqual(errors, [])
  console.log('Passed desktop savings checks for all three local profiles, including a closed app and saved totals.')
} catch (error) {
  if (desktop) console.error(await desktop.windows()[0]?.locator('body').innerText())
  throw error
} finally {
  if (desktop) await desktop.close()
  rmSync(home, { recursive: true, force: true })
}
