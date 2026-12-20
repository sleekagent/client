import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { findings } from './private-text.mjs'
import { agents } from './agents.mjs'
import { profiles, editorPrivacy, privacyHint } from './privacy-profiles.mjs'
import { geminiTelemetry, managePrivacy } from './hooks.mjs'
import { userTelemetry } from './user-telemetry.mjs'
import { readText } from './privacy-input.mjs'

function validate(id) {
  if (!Object.hasOwn(agents, id) || !Object.hasOwn(profiles, id))
    throw Error('Choose a CLI listed by sleek clients.')
}

// Only inspect known paths relative to the launch folder. Never print discovered
// names, exception details, path prefixes, matched values or command arguments.
export function preflight(id, args = [], cwd = process.cwd()) {
  validate(id)
  const issues = new Set()
  let count = 0,
    entries = 0,
    bytes = 0
  function scan(label, text) {
    for (const kind of findings(text)) issues.add(label + ' · ' + kind)
  }
  scan('Launch arguments', args.join(' '))
  function visit(path, label, depth) {
    if (++entries > 160 || depth > 4) throw Error()
    const st = lstatSync(path, { throwIfNoEntry: false })
    if (!st) return
    if (st.isDirectory()) {
      if (!depth && !/(?:\/rules|\/instructions|^\.clinerules)$/.test(label)) throw Error()
      const dir = opendirSync(path)
      try {
        let item
        while ((item = dir.readSync())) {
          if (item.isSymbolicLink()) throw Error()
          if (item.isDirectory() || /\.(md|mdc|txt)$/i.test(item.name))
            visit(join(path, item.name), label, depth + 1)
          else if (++entries > 160) throw Error()
        }
      } finally {
        dir.closeSync()
      }
      return
    }
    if (!st.isFile() || st.size > 262144 || bytes + st.size > 2097152) throw Error()
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
    try {
      const current = fstatSync(fd)
      if (!current.isFile() || current.ino !== st.ino || current.dev !== st.dev) throw Error()
      const text = readText(fd, Math.min(262144, 2097152 - bytes))
      bytes += Buffer.byteLength(text)
      count++
      scan(label, text)
    } finally {
      closeSync(fd)
    }
  }
  for (const label of profiles[id].files) {
    try {
      const parent = dirname(label)
      if (parent !== '.') {
        const st = lstatSync(join(cwd, parent), { throwIfNoEntry: false })
        if (!st) continue
        if (!st.isDirectory()) throw Error()
      }
      visit(join(cwd, label), label, 0)
    } catch {
      issues.add(label + ' · incomplete check (link, size, encoding or access)')
    }
  }
  if (issues.size)
    throw Error(
      'Sleek paused for review.\n' +
        [...issues].join('\n') +
        '\nRemove or mask sensitive data locally before retrying.',
    )
  return (
    'Checked launch arguments and ' +
    count +
    ' local instruction file(s). Other context and later messages are outside this check.'
  )
}

export function privacyCommand(args) {
  const [action, id] = args
  if (args.length === 2 && ['telemetry-off', 'telemetry-status'].includes(action))
    return id === 'gemini'
      ? geminiTelemetry(action === 'telemetry-off')
      : userTelemetry(id, action === 'telemetry-off')
  if (args.length === 2 && action === 'check') {
    if (id !== '--stdin') return preflight(id)
    let input
    try {
      input = readText(0)
    } catch {
      throw Error('Supply at most 1 MiB of UTF-8 text.')
    }
    const kinds = findings(input)
    if (kinds.length) throw Error('Review this text for ' + kinds.join(', ') + '.')
    return 'No matching patterns. Review the text before sharing.'
  }
  if (args.length === 2 && ['install', 'status', 'uninstall'].includes(action))
    return managePrivacy(action, id)
  if (args.length <= 1) {
    if (action) validate(action)
    const selected = action ? [action] : Object.keys(agents)
    return [
      'Sleek launch requests supported product telemetry opt-outs. Existing apps, managed settings and provider records are separate.',
      'sleek launch --privacy <app> checks arguments and selected instructions in the current folder before startup. It does not inspect later traffic.',
      ...selected.map(
        (key) =>
          agents[key] + ' (' + key + ') · ' + privacyHint(key) + '\n  ' + profiles[key].files.join(', '),
      ),
      ...selected
        .filter((key) => ['claude', 'codex', 'gemini'].includes(key))
        .map(
          (key) =>
            'Inspect user preferences with sleek privacy telemetry-status ' +
            key +
            '. To persist the opt-out, use sleek privacy telemetry-off ' +
            key +
            ' and restart clients sharing the profile.',
        ),
      ...(action ? [] : Object.entries(editorPrivacy).map(([name, hint]) => name + ' · ' + hint)),
      'Use sleek privacy check <app> or pipe text to sleek privacy check --stdin. For reversible text, use Mask personal details in Desktop.',
    ].join('\n')
  }
  throw Error(
    'Usage: sleek privacy [app] | check <app or --stdin> | install|status|uninstall <app> | telemetry-off|telemetry-status <claude|codex|gemini> | telemetry-status agy',
  )
}
