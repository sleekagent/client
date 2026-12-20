const el = (id) => document.getElementById(id)
const services = ['anthropic', 'openai']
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
  el('routing').hidden = pilot
  el('services').hidden = pilot || choice !== 'agent'
  el('domainLabel').hidden = choice !== 'custom'
  document.querySelector('aside').hidden = pilot || choice !== 'agent'
  document.querySelector('main').classList.toggle('wide', pilot || choice !== 'agent')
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
  el('status').textContent = msg
  mode()
})
document.onchange = (e) => {
  if (e.target.id === 'logs') return
  el('command').textContent = 'Copy launch command'
  mode()
  share()
}
document.onclick = async (e) => {
  if (e.target.tagName !== 'BUTTON') return
  const id = e.target.id
  try {
    if (id === 'pair') {
      const code = el('pairCode').value.trim()
      el('pairCode').value = ''
      await sleek.run('pair', code)
      pilot = true
      el('name').textContent = 'Local pilot · synthetic test only'
      el('protocol').value = 'amneziawg'
      el('relay').checked = true
      for (const item of ['protocol', 'routes', 'relay', 'command', ...services])
        el(item).disabled = true
      el('status').textContent = 'Paired · ready to connect'
      mode()
      return
    }
    if (id === 'command') {
      await sleek.run('command', { app: el('app').value, relay: el('relay').checked })
      el('command').textContent = 'Command copied'
      return
    }
    if (id === 'clear') {
      el('logs').value = el('result').value = el('saved').textContent = ''
      el('result').hidden = true
      return
    }
    if (id === 'filter') {
      const result = await sleek.run('filter', el('logs').value)
      el('result').value = result.text
      el('result').hidden = false
      el('saved').textContent = result.saved + ' bytes removed · token cost varies by model'
      return
    }
    if (id === 'share') return await share(true)
    const result = await sleek.run(id === 'start' && running ? 'stop' : id, input())
    if (id === 'choose' && result) {
      pilot = false
      for (const item of ['protocol', 'routes', 'relay', 'command', ...services])
        el(item).disabled = false
      el('name').textContent = result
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
    el('status').textContent = err.message.split('Error: ').pop()
  }
}
share()
