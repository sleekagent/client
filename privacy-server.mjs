import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { privacySession } from './privacy.mjs'

// Command hooks run in separate processes. Use a private local socket, never a TCP listener.
export async function openPrivacy(options) {
  const dir = process.platform === 'win32' ? null : mkdtempSync('/tmp/sleek-hooks-')
  const path = dir ? dir + '/hook' : '\\\\.\\pipe\\sleek-' + randomUUID()
  const sessions = new Map(),
    connections = new Set()
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    connections.add(socket)
    socket.once('close', () => connections.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(4000, () => socket.destroy())
    let body = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      body += chunk
      if (body.length > 8388608) socket.destroy()
    })
    socket.once('end', () => {
      try {
        const event = JSON.parse(body)
        const id = event.session_id
        if (typeof id !== 'string' || !id || id.length > 256) throw Error()
        if (!sessions.has(id)) {
          if (sessions.size >= 32) throw Error()
          sessions.set(id, privacySession(options))
        }
        socket.end(JSON.stringify(sessions.get(id)(event) ?? null))
      } catch {
        socket.destroy()
      }
    })
  })
  function close() {
    server.close()
    for (const socket of connections) socket.destroy()
    sessions.clear()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
  try {
    server.listen(path)
    await once(server, 'listening')
    return { path, close }
  } catch (error) {
    close()
    throw error
  }
}
