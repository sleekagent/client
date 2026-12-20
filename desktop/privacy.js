// All private text and the mapping stay in this renderer. Only a user-initiated
// copy of the reviewed masked text reaches the clipboard.
import { findings, maskSession, reserved } from '../private-text.mjs'

const get = (id) => document.getElementById(id)
const panel = get('privateDraft')
const draft = get('draft')
const reply = get('reply')
const status = get('draftStatus')
let session, timer
function resetReply() {
  get('restored').hidden = true
  get('restored').value = get('restoreStatus').textContent = ''
  get('restoreReply').disabled = !reply.value.trim()
}
function reset() {
  session = undefined
  get('maskedStep').hidden = true
  reply.value = get('masked').value = status.textContent = ''
  get('maskDraft').disabled = !draft.value.trim()
  get('copyMasked').textContent = 'Copy masked text'
  resetReply()
}
function clear() {
  clearTimeout(timer)
  draft.value = ''
  reset()
}
function refresh() {
  clearTimeout(timer)
  if (draft.value)
    timer = setTimeout(() => {
      clear()
      status.textContent = 'Draft cleared after 10 minutes of inactivity.'
    }, 600000)
}
panel.addEventListener('change', (event) => event.stopPropagation())
panel.addEventListener('click', (event) => {
  event.stopPropagation()
  refresh()
})
panel.addEventListener('input', refresh)
window.addEventListener('pagehide', clear)
draft.oninput = reset
reply.oninput = resetReply
get('clearDraft').onclick = clear
get('maskDraft').onclick = () => {
  reset()
  const text = draft.value
  const kinds = findings(text)
  if (kinds.includes('possible credential')) {
    status.textContent = 'Possible credential found. Remove it before masking.'
    return
  }
  if (reserved.test(text)) {
    status.textContent = 'Use the original text without existing Sleek placeholders.'
    return
  }
  if (!kinds.length) {
    status.textContent = 'No matching patterns. Check for other identifying details before sharing.'
    return
  }
  const next = maskSession()
  const masked = next.mask(text)
  if (masked.length > 150000 || next.restore(masked) !== text) {
    status.textContent = 'Could not preserve every value. Try a shorter, plain-text section.'
    return
  }
  session = next
  status.textContent = 'Check the masked text before copying. Matches include ' + kinds.join(', ') + '.'
  get('masked').value = masked
  get('maskedStep').hidden = false
  get('maskDraft').disabled = true
}
get('copyMasked').onclick = async () => {
  if (!session) return
  const active = session
  try {
    await sleek.run('copy-log', get('masked').value)
    if (session === active) get('copyMasked').textContent = 'Copied'
  } catch {
    if (session === active) status.textContent = 'Select the masked text and copy it manually.'
  }
}
get('restoreReply').onclick = () => {
  if (!session) return
  resetReply()
  const text = session.restore(reply.value)
  if (text === reply.value) {
    get('restoreStatus').textContent =
      'No exact placeholders from this draft. Check for changed or missing values.'
    return
  }
  get('restored').value = text
  get('restored').hidden = false
  get('restoreStatus').textContent = reserved.test(text)
    ? 'Some placeholders could not be restored. Check these before use.'
    : 'Restored on this device. Review before sharing.'
}
