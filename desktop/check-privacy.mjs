// Run the local renderer with a mock Electron bridge in an isolated headless browser.
import { chromium } from 'playwright-core'
import { agents, guides, savers } from '../agents.mjs'
import { privacyHint } from '../privacy-profiles.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.SLEEK_TEST_CHROMIUM,
  args: ['--allow-file-access-from-files'],
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 490 } })
  page.setDefaultTimeout(3800)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  await page.route(/^https?:/, (route) => {
    errors.push('network')
    return route.abort()
  })
  await page.addInitScript(
    ({ agents, guides, hints, savers }) => {
      window.calls = []
      window.sleek = {
        status() {},
        feed() {},
        async run(id, input) {
          calls.push([id, input])
          if (id === 'clients') return { agents, guides, hints, savers }
          if (id === 'share') return { qr: 'data:,', help: 'fixture' }
          if (id === 'routing-options') return { mac: false, countries: [] }
          if (id === 'savings') return { apps: [], totals: {} }
        },
      }
      const schedule = window.setTimeout
      window.setTimeout = (fn, ms, ...args) => {
        if (ms === 600000) window.expire = fn
        return schedule(fn, ms, ...args)
      }
    },
    {
      agents,
      guides,
      savers,
      hints: Object.fromEntries(Object.keys({ ...agents, ...guides }).map((key) => [key, privacyHint(key)])),
    },
  )
  await page.goto(new URL('./index.html', import.meta.url).href)
  await page.click('nav [data-page="options"]')
  await page.click('#privateDraft > summary')
  const sample = 'owner@example.invalid at /Users/Alex/docs, IP 192.0.2.110 and TZ=Asia/Tokyo'
  await page.fill('#draft', sample)
  await page.click('#maskDraft')
  const masked = await page.inputValue('#masked')
  assert.match(masked, /SLEEK_EMAIL_/)
  assert.doesNotMatch(masked, /owner|Alex|192\.0\.2|Tokyo/)
  await page.click('#copyMasked')
  assert.equal(await page.evaluate(() => calls.find((c) => c[0] === 'copy-log')[1]), masked)
  await page.fill('#reply', 'Hello ' + masked)
  await page.click('#restoreReply')
  assert.equal(await page.inputValue('#restored'), 'Hello ' + sample)
  await page.fill('#draft', 'password=secret0123')
  await page.click('#maskDraft')
  assert.match(await page.textContent('#draftStatus'), /credential/)
  assert.equal(await page.inputValue('#masked'), '')
  assert.equal(await page.inputValue('#restored'), '')
  await page.fill('#draft', sample)
  await page.click('#maskDraft')
  await page.fill('#reply', masked)
  await page.click('#restoreReply')
  assert.equal(await page.inputValue('#restored'), '')
  await page.evaluate(() => expire())
  assert.equal(await page.inputValue('#draft'), '')
  assert.equal(await page.inputValue('#masked'), '')
  assert.equal(await page.evaluate(() => JSON.stringify(calls).includes('owner@')), false)
  await page.getByText('Launch an agent', { exact: true }).click()
  assert.match(await page.textContent('#launchHint'), /telemetry opt-outs on every launch/)
  for (const id of Object.keys({ ...agents, ...guides })) {
    await page.selectOption('#app', id)
    assert.equal(await page.textContent('#privacyHint'), privacyHint(id))
    assert.equal(await page.isVisible('#privacy'), Object.hasOwn(agents, id))
  }
  await page.selectOption('#app', 'gemini')
  assert.match(await page.textContent('#privacyHint'), /telemetry-off gemini/)
  await page.selectOption('#app', 'agy')
  assert.match(await page.textContent('#privacyHint'), /Enable Telemetry.*blocked prompt.*transcript/)
  for (const [app, control] of [
    ['Claude Desktop', /local Code.*telemetry-off claude/],
    ['Codex app', /telemetry-off codex.*Cloud/],
    ['Antigravity Desktop', /Settings → Account.*Enable Telemetry/],
  ]) {
    await page.selectOption('#app', app)
    assert.match(await page.textContent('#privacyHint'), control)
    assert.doesNotMatch(await page.textContent('#clientHint'), /127\.0\.0\.1:17890/)
    assert.equal(await page.isVisible('#command'), false)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
  await page.selectOption('#app', 'codex')
  await page.check('#privacy')
  await page.click('#command')
  assert.equal(await page.evaluate(() => calls.find((c) => c[0] === 'command')[1].privacy), true)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  console.log(
    'Desktop renderer passed. Client guides, command options, draft masking, restoration, expiry, isolation, credential rejection and no external requests. Mock IPC only.',
  )
} finally {
  await browser.close()
}
