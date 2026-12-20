// Run Xray for REALITY, leaving route selection and AmneziaWG to Mihomo.
import { publicEndpoint } from './managed.mjs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, createConnection } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

const binary = join(
  homedir(),
  '.config/sleekagent/bin',
  process.platform === 'win32' ? 'xray.exe' : 'xray',
)
export async function attachXray(cfg, exe = binary) {
  const p = cfg.proxies.find((x) => x['reality-opts'])
  if (!p) return
  if (cfg.tun?.enable) {
    if (!publicEndpoint(p.server))
      throw Error('Use manual relay mode without a fixed public Xray address.')
    cfg.tun['route-exclude-address'] = [p.server + '/32']
    cfg.tun['strict-route'] = true
  }
  const host = '127.0.0.1'
  const reservation = createServer().listen(0, host)
  await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise((done) => reservation.close(done))
  const { proxy, spec } = xrayPair(p, port)
  const proc = spawn(exe, ['run', '-format', 'json', '-config', 'stdin:'], {
    env: {},
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true,
  })
  let failed = false
  proc.once('error', () => {
    failed = true
  })
  proc.once('exit', () => {
    failed = true
  })
  proc.stdin.on('error', () => {
    failed = true
  })
  proc.stdin.end(JSON.stringify(spec))
  for (let i = 0; i < 80 && !failed; i++) {
    await delay(50)
    const sock = createConnection(port, host)
    try {
      await once(sock, 'connect')
      if (!failed) {
        cfg.proxies[cfg.proxies.indexOf(p)] = proxy
        return proc
      }
    } catch {
    } finally {
      sock.destroy()
    }
  }
  proc.kill()
  throw Error('Xray could not start. Check the installation and gateway profile.')
}

export function xrayPair(p, port) {
  const host = '127.0.0.1'
  const user = randomBytes(12).toString('hex'),
    pass = randomBytes(24).toString('hex')
  const spec = {
    log: { loglevel: 'none' },
    inbounds: [
      {
        listen: host,
        port,
        protocol: 'socks',
        settings: { auth: 'password', accounts: [{ user, pass }], udp: false },
      },
    ],
    outbounds: [
      {
        protocol: 'vless',
        settings: {
          vnext: [
            {
              address: p.server,
              port: p.port,
              users: [{ id: p.uuid, encryption: 'none', flow: p.flow }],
            },
          ],
        },
        streamSettings: {
          network: 'tcp',
          security: 'reality',
          realitySettings: {
            serverName: p.servername,
            password: p['reality-opts']['public-key'],
            shortId: p['reality-opts']['short-id'],
            fingerprint: p['client-fingerprint'],
          },
        },
      },
    ],
  }
  const proxy = {
    name: p.name,
    type: 'socks5',
    server: host,
    port,
    username: user,
    password: pass,
    udp: false,
  }
  return { spec, proxy }
}
