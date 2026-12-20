const appList = el('saverApps')
const notice = el('saverNotice')
let changing = false
let previous
let version = 0

function line(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function setupHint(app) {
  if (app.unavailable) return 'Can’t read settings. Check file access and refresh.'
  if (app.broken) return 'Setup incomplete. Remove it and turn it on again.'
  if (app.limited) return 'Long results already limited'
  if (app.native && (app.configured || app.detected || app.profile)) return 'Limits long results · restart to apply'
  if (app.blocked) return 'Disabled in app settings'
  if (app.linked) return 'Account managed · ' + (app.enabled ? 'On at last sync' : 'Off or waiting for sync')
  if (app.configured) {
    if (!app.enabled) return 'Paused'
    return app.id === 'codex' ? 'Review Sleek in /hooks' : 'Restart the app after setup'
  }
  if (app.detected) return 'Ready to set up'
  return app.profile ? 'Settings found' : 'Open the app once, then refresh'
}

function appRow(app, counts) {
  const row = document.createElement('div')
  row.className = 'saverRow'
  row.id = 'saver-' + app.id
  const symbol = { claude: '✳', codex: '>_', gemini: '✦' }
  const icon = line('span', symbol[app.id], 'icon ' + app.id)
  icon.setAttribute('aria-hidden', 'true')
  const info = line('div', '', 'appInfo')
  info.append(line('b', app.name, 'appName'))
  if (!counts?.saved || !app.enabled || app.linked) info.append(line('span', setupHint(app), 'hint'))
  if (counts?.saved) info.append(line('span', '≈ ' + counts.saved.toLocaleString() + ' saved', 'amount'))
  row.append(icon, info)

  function addButton(text, action, style) {
    const button = line('button', text, style)
    button.dataset.action = action
    button.dataset.id = app.id
    button.setAttribute('aria-label', text + ' savings for ' + app.name)
    row.append(button)
    return button
  }
  if (app.configured) addButton('Remove', 'uninstall', 'remove link')
  if (app.limited || app.blocked || app.broken || app.linked || app.unavailable) return row
  if (!app.configured) {
    if (app.detected || app.profile) addButton('Turn on', 'install', 'enable')
    return row
  }
  const toggle = addButton(app.enabled ? 'On' : 'Off', app.enabled ? 'off' : 'on', 'switch')
  toggle.setAttribute('aria-label', 'Automatic savings for ' + app.name)
  toggle.setAttribute('role', 'switch')
  toggle.setAttribute('aria-checked', String(app.enabled))
  return row
}

function drawDashboard({ apps, totals }) {
  let original = 0, saved = 0, results = 0
  for (const counts of Object.values(totals ?? {})) {
    original += counts.original
    saved += counts.saved
    results += counts.results
  }
  const active = apps.filter(app => app.enabled).length
  el('brief').textContent = saved ? '≈ ' + saved.toLocaleString() + ' tokens saved' : active ? 'On for ' + active + (active === 1 ? ' app' : ' apps') : 'Check text or choose apps'
  el('total').textContent = totals ? saved.toLocaleString() : '—'
  el('comparison').hidden = el('resetTotals').hidden = !original
  if (original) {
    const percent = 100 * saved / original
    el('rate').textContent = (percent < 1 ? '<1' : percent > 99 ? '>99' : Math.round(percent)) + '% fewer tokens'
    el('volume').textContent = ' in ' + results.toLocaleString() + ' shortened ' + (results === 1 ? 'result' : 'results')
    el('reduction').value = percent
  }
  if (!totals) notice.textContent = 'Your totals are unavailable. Try refreshing.'
  const focus = document.activeElement
  const focused = focus.dataset.id
  appList.replaceChildren(...apps.map(app => appRow(app, totals?.[app.id])))
  if (focused) {
    const row = el('saver-' + focused)
    const button = focus.dataset.action === 'uninstall' && row.querySelector('.remove')
    ;(button || row.querySelector('.switch, .enable, .remove') || el('refresh')).focus({ preventScroll: true })
  }
}

async function refreshSavings() {
  const request = ++version
  try {
    const data = await sleek.run('savings')
    if (request !== version) return
    const next = JSON.stringify(data)
    if (previous !== next) drawDashboard(data)
    previous = next
  } catch {
    notice.textContent = 'Couldn’t check your apps. Please refresh.'
  }
}

el('savingsPanel').addEventListener('click', async event => {
  const button = event.target.closest('button')
  if (!button || button.closest('#manual') || changing) return
  const { id, action } = button.dataset
  if (button.id === 'refresh') {
    notice.textContent = 'Checking apps…'
    await refreshSavings()
    if (notice.textContent === 'Checking apps…') notice.textContent = 'Apps checked.'
    return
  }
  if (!action && button.id !== 'resetTotals') return
  if (button.id === 'resetTotals' && !confirm('Clear all savings totals on this computer? Your apps will stay set up.')) return
  if (action === 'uninstall' && !confirm('Remove automatic savings for ' + button.closest('.saverRow').querySelector('b').textContent + '? This also removes any account link.')) return
  changing = true
  version++
  el('savingsPanel').setAttribute('aria-busy', 'true')
  notice.textContent = action === 'install' ? 'Checking local setup…' : 'Updating…'
  try {
    notice.textContent = await sleek.run('change-savings', { action: action ?? 'reset', id })
  } catch {
    notice.textContent = 'Couldn’t update savings. Check app settings and file permissions, then refresh.'
  } finally {
    await refreshSavings()
    el('savingsPanel').removeAttribute('aria-busy')
    if (!el('savings').hidden) notice.scrollIntoView({ block: 'nearest' })
    changing = false
  }
})
refreshSavings()
window.addEventListener('focus', () => { if (!changing) refreshSavings() })
setInterval(() => { if (!changing && !document.hidden) refreshSavings() }, 15000)
