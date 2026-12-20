import { upstream } from './protocols.mjs'
import { publicEndpoint } from './managed.mjs'

// Standalone, user-owned gateway only. Routing rules are installed separately.
export function mobileLink(profile) {
  const [p] = upstream('reality', profile).proxies
  if (!publicEndpoint(p.server)) throw Error('A dedicated public IPv4 endpoint is required.')
  const params = new URLSearchParams({
    type: 'tcp',
    security: 'reality',
    encryption: 'none',
    flow: p.flow,
    sni: p.servername,
    fp: p['client-fingerprint'],
    pbk: p['reality-opts']['public-key'],
    sid: p['reality-opts']['short-id'],
  })
  return 'vless://' + p.uuid + '@' + p.server + ':' + p.port + '?' + params + '#Sleek%20Agent\n'
}
