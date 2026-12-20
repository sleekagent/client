// Estimate input tokens with the same offline vocabulary as the website.
// Load it only when there's a smaller candidate, never for an ordinary command.
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { savers } from './agents.mjs'

const require = createRequire(import.meta.url)
const folder = join(homedir(), '.config', 'sleekagent', 'hooks')
const file = join(folder, 'totals.sqlite')

export function measure(original, shorter) {
  if (original === shorter) return
  const { countTokens, clearMergeCache } = require('gpt-tokenizer/encoding/o200k_base')
  const options = { disallowedSpecial: new Set() }
  try {
    const before = countTokens(original, options)
    const after = countTokens(shorter, options)
    if (before > after) return { before, saved: before - after }
  } finally {
    clearMergeCache()
  }
}

// Separate hook processes can finish at the same time. Commit only numeric
// aggregates in a single atomic statement. Never store the event or text.
function totals(write, use) {
  if (write) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    try {
      closeSync(openSync(file, 'wx', 0o600))
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }
  }
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || (process.platform !== 'win32' &&
      (stat.uid !== process.getuid() || (stat.mode & 0o077)))) throw Error('Check local savings permissions.')
  const db = new DatabaseSync(file, { readOnly: !write, timeout: 200 })
  try {
    if (write) db.exec('CREATE TABLE IF NOT EXISTS totals (app TEXT PRIMARY KEY, results INTEGER, original INTEGER, saved INTEGER) STRICT')
    return use(db)
  } finally { db.close() }
}

export function recordSavings(app, original, shorter) {
  if (!savers.includes(app)) return false
  const counts = measure(original, shorter)
  if (!counts) return false
  try {
    totals(true, db => db.prepare(`
      INSERT INTO totals VALUES (?, 1, ?, ?)
      ON CONFLICT(app) DO UPDATE SET results=results+1,
        original=original+excluded.original, saved=saved+excluded.saved
    `).run(app, counts.before, counts.saved))
  } catch {
    // A busy disk or unavailable counter shouldn't interrupt an AI session.
  }
  return true
}

export function readSavings() {
  const rows = totals(false, db => db.prepare('SELECT app, results, original, saved FROM totals').all()) ?? []
  return Object.fromEntries(rows.filter(({ app }) => savers.includes(app))
    .map(({ app, results, original, saved }) => [app, { results, original, saved }]))
}

export function resetSavings() {
  totals(true, db => db.exec('DELETE FROM totals'))
}
