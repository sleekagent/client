// A private, per-session socket avoids publishing a TCP management API.
// Requests go to named tunnel proxies, regardless of traffic routing rules.
import { request } from 'node:http'
import { join } from 'node:path'

function call(socketPath, path, signal, selection) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path,
        method: selection ? 'PUT' : 'GET',
        agent: false,
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
      },
      async (res) => {
        try {
          if (res.statusCode !== (selection ? 204 : 200)) throw Error()
          let body = ''
          res.setEncoding('utf8')
          for await (const chunk of res) {
            body += chunk
            if (body.length > 65536) throw Error()
          }
          resolve(selection ? null : JSON.parse(body))
        } catch {
          res.destroy()
          reject(Error('Gateway check failed'))
        }
      },
    )
    req.once('error', reject)
    req.end(selection ? JSON.stringify({ name: selection }) : undefined)
  })
}

export async function checkPaths(socket, routes, targets, signal) {
  const api = (path, selection) => call(socket, path, signal, selection)
  const active = (await api('/proxies/Agent')).now
  if (!routes.includes(active)) throw Error('Unrecognized route')
  const reachable = async (route) => {
    const path = '/proxies/' + encodeURIComponent(route)
    const attempts = await Promise.all(
      targets.map(async (url) => {
        try {
          const result = await api(
            path + '/delay?' + new URLSearchParams({ url, timeout: '5000', expected: '204' }),
          )
          return Number.isFinite(result.delay)
        } catch {
          return false
        }
      }),
    )
    // A delay alone also succeeds for redirects and server errors. Only use
    // a per-URL verdict from a probe that finished during this pass.
    const { extra } = await api(path)
    return targets.filter((url, i) => attempts[i] && extra?.[url]?.alive === true).length
  }
  const results = await Promise.all(routes.map(reachable))
  const current = routes.indexOf(active)
  const index = results[current] ? current : results.findIndex(Boolean)
  if (index < 0) return 'No verified gateway · retrying both paths'
  const switched = current !== index
  if (switched) await api('/proxies/Agent', routes[index])
  return (
    (switched ? 'Switched to ' : 'Verified · ') +
    routes[index] +
    (results[index] < targets.length ? ' · one check failed' : '') +
    (!results[1 - index] ? ' · other path unavailable' : '')
  )
}

export function prepareHealth(cfg, folder, lease, report) {
  const group = cfg['proxy-groups']?.[0]
  if (!lease?.expires || !lease.profile.backupHealthURL || !group) return
  if (process.platform === 'win32') throw Error('Dual health checks require Unix sockets.')
  const socket = join(folder, 'health.sock')
  if (Buffer.byteLength(socket) >= 104) throw Error('Use a shorter temporary folder.')
  const routes = group.proxies
  const targets = [lease.profile.healthURL, lease.profile.backupHealthURL]
  // An operator's explicit streaming checks must follow the protected route
  // even with a country exception or a narrow AI-only rule set.
  if (cfg['mixed-port']) {
    for (const target of targets) {
      const rule = 'DOMAIN,' + new URL(target).hostname
      cfg.rules.unshift(rule + ',Agent', rule + ',REJECT')
    }
  }
  cfg['external-controller-unix'] = socket
  cfg['proxy-groups'] = [{ name: 'Agent', type: 'select', proxies: routes }]
  const controller = new AbortController()
  let timer
  async function tick() {
    let status
    try {
      status = await checkPaths(socket, routes, targets, controller.signal)
    } catch {
      status = 'Gateway check unavailable · retrying'
    }
    if (controller.signal.aborted) return
    report(status)
    timer = setTimeout(tick, status.startsWith('Verified') ? 30000 : 5000)
    timer.unref()
  }
  return {
    start() {
      timer = setTimeout(tick, 300)
    },
    stop() {
      controller.abort()
      clearTimeout(timer)
    },
  }
}
