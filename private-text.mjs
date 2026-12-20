// Shared by the offline desktop editor, CLI preflight and local native hooks.
const email = /(?<![\w.%+'-])[\w.%+'-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi
const homeRoot = String.raw`(?:[a-z]:[\\/]+Users[\\/]+|/(?:Users|home)/)`
const quotedHome = new RegExp(
  String.raw`(["'])` + homeRoot + String.raw`(?:(?!\1)[^/\\\r\n])+(?=\1|[/\\])`,
  'gi',
)
const home = new RegExp(
  String.raw`(?:(?<![\w./\\-])|(?<=file:\/\/))` +
    homeRoot +
    String.raw`[^\s/\\":<>|]+(?:(?: [^\s/\\":<>|]+)+(?=[/\\]))?`,
  'gi',
)
const zone =
  /(\b(?:tz|time[ _-]?zone)["']?\s*[:=]\s*["']?)([a-z_+-]+(?:\/[\w+-]+)+|(?:UTC|GMT)(?:[+-]\d{1,2}(?::?\d{2})?)?\b|[+-]\d{2}:?\d{2}\b)/gi
export const alias = /SLEEK_(?:EMAIL|HOME|ZONE|USER|HOST|IP|SECRET)_[a-f0-9]{20}_/g
export const reserved = /SLEEK_(?:EMAIL|HOME|ZONE|USER|HOST|IP|SECRET)_/i

const identity =
  /(\b(?:(?:user|host)(?=\s*=)|user_?name|logname|git_(?:author|committer)_name|host_?name|computername|device_?name)["']?\s*[:=]\s*)("[^"\r\n]+"|'[^'\r\n]+'|[\w.@+-]+)/gi
const address = /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/g

// Strong signals only. A hit stops a draft or prompt, with no reversible credential token.
export function likelyCredential(text) {
  return (
    /(?:^|\s)--(?:[\w-]{1,64}-)?(?:api-key|password|access-token|token|secret)(?:\s+|=)\S+/i.test(text) ||
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:sk-(?:ant-|proj-)?[\w-]{18,}|gh[pousr]_[\w]{20,}|github_pat_\w{20,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,}|xox[baprs]-[\w-]{10,})|\b(?:bearer|basic)\s+[\w.+=\/-]{10,}|\b[a-z][\w+.-]{0,31}:\/\/[^\s\/@:]+:[^\s\/@]+@/i.test(
      text,
    ) ||
    /\b(?:[\w-]{1,64}[_-])?(?:api[_-]?key|password|passwd|token|client[_-]?secret|secret[_-]?access[_-]?key|authorization|cookie)["']?\s*[:=]\s*["']?[^\s"'\x60,;}]{4,}/i.test(
      text,
    )
  )
}

function applyRules(text, save, tokens) {
  return (
    text
      .replace(quotedHome, (match, quote) => quote + save('HOME', match.slice(1)))
      .replace(home, (match) => save('HOME', match))
      .replace(email, (match) => save('EMAIL', match))
      .replace(identity, (_, label, value) => {
        const quote = /^["']/.test(value) ? value[0] : ''
        const raw = quote ? value.slice(1, -1) : value
        if (reserved.test(raw)) return label + value
        const kind = /^(?:host|computer|device)/i.test(label) ? 'HOST' : 'USER'
        return label + quote + save(kind, raw) + quote
      })
      .replace(address, (value) =>
        value.split('.').every((part) => Number(part) <= 255) ? save('IP', value) : value,
      )
      .replace(zone, (_, label, value) => label + save('ZONE', value))
      // An edit can move an already known time zone out of its labelled field.
      .replace(/\b[a-z_+-]{1,48}(?:\/[\w+-]+)+/gi, (value) =>
        tokens?.has('ZONE:' + value) ? save('ZONE', value) : value,
      )
  )
}

const labels = {
  EMAIL: 'email',
  HOME: 'home folder',
  ZONE: 'time zone',
  HOST: 'host name',
  USER: 'user name',
  IP: 'IPv4 address',
}

export function findings(text) {
  const found = new Set()
  if (likelyCredential(text)) found.add('possible credential')
  applyRules(text, (type, value) => {
    found.add(labels[type])
    return value
  })
  return [...found]
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export function maskSession() {
  const originals = new Map(),
    tokens = new Map()
  let bytes = 0
  function save(type, value) {
    const key = type + ':' + value
    if (tokens.has(key)) return tokens.get(key)
    // Never restore terminal control sequences. On exhaustion keep masking, without a lookup.
    if (tokens.size >= 4096 || bytes + value.length > 524288 || /[\p{Cc}\p{Cf}]/u.test(value))
      return 'SLEEK_' + type + '_MASKED_'
    const id = 'SLEEK_' + type + '_' + randomId() + '_'
    bytes += value.length
    tokens.set(key, id)
    originals.set(id, value)
    return id
  }
  // An untrusted reply may repeat the same token many times. Never expand a
  // short reply into an unbounded allocation or return a partially restored edit.
  function restore(text) {
    let growth = 0
    const result = text.replace(alias, (id) => {
      const raw = originals.get(id)
      if (!raw) return id
      growth += Math.max(0, raw.length - id.length)
      return growth <= 1048576 ? raw : id
    })
    return growth <= 1048576 ? result : text
  }

  return {
    mask(text, seen) {
      return applyRules(
        text,
        (type, value) => {
          const id = save(type, value)
          seen?.(id)
          return id
        },
        tokens,
      )
    },
    restore,
    known: (id) => originals.has(id),
  }
}
