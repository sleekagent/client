const el = (id) => document.getElementById(id)
const services = ['anthropic', 'openai']
let ready = false
let running = false,
  pilot = false
const input = () => ({
  mode: el('mode').value,
  domains: el('domains')
    .value.trim()
    .split(/[\s,]+/),
  services: services.filter((id) => el(id).checked),
  protocol: el('protocol').value,
  relay: el('relay').checked,
  device: el('device').value,
})
async function share(copy = false) {
  el('qr').hidden = true
  el('share').disabled = true
  if (pilot || input().mode !== 'agent') return
  if (!input().services.length) {
    el('help').textContent = 'Select an API to create a rule link.'
    return
  }
  const t = await sleek.run('share', { ...input(), copy })
  el('qr').src = t.qr
  el('qr').hidden = false
  el('share').disabled = false
  el('share').textContent = copy ? 'URL copied' : 'Copy rule URL'
  el('help').textContent = t.help
}
function mode() {
  const choice = el('mode').value
  el('routeName').textContent = pilot ? 'Local test gateway' : ready ? el('mode').selectedOptions[0].text : 'Choose a gateway'
  el('power').querySelector('span').textContent = running ? 'Disconnect' : ready || pilot ? 'Connect' : 'Set up VPN'
  el('power').classList.toggle('connected', running)
  el('hint').hidden = el('start').hidden = !ready && !pilot
  el('pair').hidden = el('pairCode').hidden = pilot && running
  el('pairCode').closest('fieldset').querySelector('p').hidden = pilot && running
  el('routing').hidden = pilot
  el('services').hidden = pilot || choice !== 'agent'
  el('domainLabel').hidden = choice !== 'custom'
  document.querySelector('aside').hidden = pilot || choice !== 'agent'
  if (pilot) {
    el('hint').textContent =
      'Local pilot · manage routing and exits in your dashboard. Only synthetic test destinations are reachable.'
    el('copy').hidden = true
    el('start').textContent = running ? 'Disconnect' : 'Connect to local pilot'
    return
  }
  const manual = el('relay').checked
  el('hint').textContent = manual
    ? 'HTTP_PROXY and HTTPS_PROXY use http://127.0.0.1:17890. SOCKS clients use socks5h://127.0.0.1:17890. Only selected hosts take the gateway.'
    : 'Automatic routing uses the system TUN interface. OS permissions required. Other destinations go direct.'
  if (choice === 'full')
    el('hint').textContent = manual
      ? 'All traffic sent to this relay uses the gateway. Other apps remain direct.'
      : 'All traffic captured by the system tunnel will use your gateway. Experimental. DNS and IPv6 coverage are unverified.'
  if (choice === 'custom')
    el('hint').textContent =
      'Only the exact hosts entered above use the gateway. Separate hosts with commas or spaces.' +
      (manual ? ' Set your agent proxy to http://127.0.0.1:17890.' : '')
  el('copy').hidden = !manual
  el('start').textContent = running ? 'Disconnect' : manual ? 'Start local relay' : 'Start routing'
}
sleek.status(({ running: active, msg }) => {
  running = active
  document.querySelector('fieldset').disabled = active
  el('state').textContent = !active ? 'Disconnected' : msg.startsWith('Verified') ? 'Connected' : msg.startsWith('Starting') ? 'Connecting…' : 'Engine running'
  el('status').hidden = msg === 'Disconnected'
  el('status').textContent = msg
  mode()
})
let clients
function showClient() {
  if (!clients) return
  const id = el('app').value
  const guide = Object.hasOwn(clients.guides, id)
  el('command').hidden = guide
  el('redactOptions').hidden = id !== 'claude'
  el('launchChecks').hidden = guide
  el('privacyHint').textContent = clients.hints[id]
  el('clientHint').textContent = guide ? clients.guides[id] +
    (['Cursor editor', 'VS Code · Copilot, Cline, Continue', 'Windsurf'].includes(id) ? ' Manual HTTP proxy · http://127.0.0.1:17890' : '') : ''
}
sleek.run('clients').then(result => {
  clients = result
  const list = el('app')
  list.replaceChildren()
  for (const [id, name] of Object.entries(clients.agents)) list.add(new Option(name, id))
  for (const name of Object.keys(clients.guides)) list.add(new Option(name, name))
  showClient()
}).catch(() => { el('clientHint').textContent = 'Could not load the client list.' })
document.onchange = (e) => {
  if (e.target.id === 'logs') return
  el('command').textContent = 'Copy launch command'
  if (e.target.id === 'app') showClient()
  mode()
  share()
}
let edit = 0
function resetLog() {
  edit++
  el('example').hidden = !!el('logs').value
  el('previewRate').hidden = true
  el('result').hidden = el('filter').hidden = true
  el('check').disabled = !el('logs').value.trim()
  el('filter').textContent = 'Copy shorter text'
  el('result').value = el('saved').textContent = ''
}
el('logs').oninput = resetLog
async function checkText(sample = false) {
  resetLog()
  const rev = edit
  el('check').disabled = true
  el('saved').textContent = 'Checking on this computer…'
  try {
    const result = await sleek.run('filter', el('logs').value)
    if (rev !== edit) return
    if (!result.saved) {
      el('saved').textContent = 'No savings found. Your text is ready to use.'
      return
    }
    el('result').value = result.text
    el('result').hidden = el('filter').hidden = false
    const rate = 100 * result.saved / result.before
    el('previewRate').value = rate
    el('previewRate').hidden = false
    const percent = rate < 1 ? '<1' : rate > 99 ? '>99' : Math.round(rate)
    el('saved').textContent = (sample ? 'Sample · ' : '') + result.before.toLocaleString() +
      ' → ' + (result.before - result.saved).toLocaleString() + ' tokens (about ' + percent + '% fewer). Review before copying.'
    el('filter').scrollIntoView({ block: 'nearest' })
  } catch {
    if (rev === edit) el('saved').textContent = 'Couldn’t check this text. Try a shorter section.'
  } finally {
    if (rev === edit) el('check').disabled = false
  }
}
function navigate(page) {
  for (const id of ['home','savings','options']) el(id).hidden = id !== page
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  }
  document.querySelector('main').scrollTop = 0
}
document.onclick = async (e) => {
  const button = e.target.closest('button')
  if (button?.dataset.page) return navigate(button.dataset.page)
  if (button?.id === 'power') {
    if (!ready && !pilot) {
      navigate('options')
      return el('pairCode').focus()
    }
    if (el('start').disabled) return navigate('options')
    return el('start').click()
  }
  if (e.target.tagName !== 'BUTTON' || (e.target.closest('#savingsPanel') && !e.target.closest('#manual'))) return
  const id = e.target.id
  try {
    if (id === 'pair') {
      const code = el('pairCode').value.trim()
      el('pairCode').value = ''
      el('pair').disabled = true
      try {
        el('protocol').value = await sleek.run('pair', code)
      } finally {
        el('pair').disabled = false
      }
      pilot = true
      el('name').textContent = 'Local pilot · synthetic test only'
      el('relay').checked = true
      for (const item of ['protocol', 'routes', 'relay', 'command', ...services])
        el(item).disabled = true
      el('status').textContent = 'Connecting…'
      el('advanced').open = false
      mode()
      await sleek.run('start', input())
      navigate('home')
      return
    }
    if (id === 'command') {
      const app = el('app').value
      await sleek.run('command', {
        app,
        relay: el('relay').checked,
        privacy: el('privacy').checked,
        redact: app === 'claude' && el('redact').checked,
      })
      el('command').textContent = 'Command copied'
      return
    }
    if (id === 'example' && !el('logs').value) {
      el('logs').value = 'Weekly project update\n' +
        'The design team is waiting for feedback on the new homepage.\n'.repeat(4) +
        'Next review on Friday.'
      return await checkText(true)
    }
    if (id === 'check') return await checkText()
    if (id === 'clear') {
      el('logs').value = ''
      resetLog()
      el('logs').focus()
      return
    }
    if (id === 'filter') {
      if (el('result').hidden) return
      await sleek.run('copy-log', el('result').value)
      el('filter').textContent = 'Copied'
      return
    }
    if (id === 'share') return await share(true)
    const result = await sleek.run(id === 'start' && running ? 'stop' : id, input())
    if (id === 'start') navigate('home')
    if (id === 'choose' && result) {
      ready = true
      pilot = false
      for (const item of ['protocol', 'routes', 'relay', 'command', ...services])
        el(item).disabled = false
      el('name').textContent = result
      el('status').hidden = true
      mode()
      await share()
    }
    if (id === 'copy') el('copy').textContent = 'Address copied'
    if (id === 'routes' && result) {
      for (const s of services) el(s).checked = result.services.includes(s)
      el('protocol').value = result.protocol
      await share()
    }
  } catch (err) {
    el('status').hidden = false
    el('status').textContent = err.message.split('Error: ').pop()
  }
}
share()
