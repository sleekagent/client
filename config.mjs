import { upstream } from './protocols.mjs'
import { countryURL, exactHost, providerHosts, currentFeed } from './providers.mjs'
import { realpathSync, statSync } from 'node:fs'
import { normalize } from 'node:path'
export const hosts = Object.freeze({ anthropic: 'api.anthropic.com', openai: 'api.openai.com' })

export function select(input) {
  const services = input?.services
  if (
    !Array.isArray(services) ||
    !services.length ||
    services.length > 2 ||
    services.some((s) => typeof s !== 'string' || !Object.hasOwn(hosts, s))
  ) {
    throw new Error('Choose anthropic, openai, or both in the profile.')
  }
  return [...new Set(services)]
}

export function appBundle(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || !path.endsWith('.app') ||
      path.length > 768 || normalize(path) !== path || /[,\x00-\x1f]/.test(path) ||
      realpathSync(path) !== path || !statSync(path+'/Contents/MacOS').isDirectory())
    throw Error('Choose an installed macOS application.')
  return path
}

export function authorize(lease, mode) {
  if (lease?.expires && !['full','pro'].includes(lease.plan) && mode !== 'agent')
    throw Error('This managed profile permits AI services only. App and full routing require Full or Pro.')
}

export function routing(services, { mode = 'agent', domains = [], apps = [], country, countryDomains = true, expanded, live } = {}) {
  const rules = []
  if (country === 'CN' && countryDomains) rules.push('RULE-SET,geosite,DIRECT')
  if (country) rules.push('RULE-SET,geoip,DIRECT,no-resolve')
  if (mode === 'full') return [...rules, 'MATCH,Agent']
  if (['apps','smart'].includes(mode)) {
    if (!Array.isArray(apps) || !apps.length || apps.length > 32) throw Error('Choose 1 to 32 apps.')
    for (const path of new Set(apps)) {
      const escaped = appBundle(path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      rules.push('PROCESS-PATH-REGEX,^' + escaped + '/Contents/.*,Agent')
    }
  }
  if (mode === 'agent' || mode === 'smart') {
    if (live) rules.push('RULE-SET,ai,Agent')
    else for (const h of providerHosts(services, expanded, currentFeed())) rules.push('DOMAIN,'+h+',Agent')
  } else if (mode === 'custom') {
    if (!Array.isArray(domains) || !domains.length || domains.length > 50 || !domains.every(exactHost))
      throw Error('Choose 1 to 50 exact domain names.')
    for (const h of new Set(domains.map(d=>d.toLowerCase()))) rules.push('DOMAIN,'+h+',Agent')
  } else if (mode !== 'apps') throw Error('Unknown routing mode.')
  return [...rules, 'MATCH,DIRECT']
}
export function config(profile, privateProfile, tun = true, localOptions = {}) {
  const services = select(profile)
  const {mode = 'agent', country, live} = localOptions
  const byApp = ['apps','smart'].includes(mode)
  if (byApp && (!tun || process.platform !== 'darwin')) throw Error('App selection requires automatic routing on macOS.')
  const providers = {}
  if (country) for (const name of country === 'CN' && localOptions.countryDomains !== false ? ['geosite','geoip'] : ['geoip']) {
    providers[name] = {type:'http',behavior:name === 'geoip'?'ipcidr':'domain',format:'mrs',
      url:countryURL(name,'mrs',country),path:'./'+name+'-'+country+'.mrs',interval:86400}
  }
  if (live && ['agent','smart'].includes(mode)) providers.ai = {type:'file',behavior:'domain',format:'text',path:'ai.txt'}
  const upstreamConfig = upstream(profile.protocol, privateProfile)
  const rules = routing(services,localOptions)
  // Mihomo skips unsupported UDP targets and continues to the next rule.
  const guard = upstreamConfig.proxies.some(p => p.udp !== true)
  return {
    mode: 'rule',
    ...(byApp ? {'find-process-mode':'strict'} : {}),
    ...(Object.keys(providers).length ? {'rule-providers':providers} : {}),
    'log-level': 'warning',
    ...(tun ? {} : { 'mixed-port': 17890 }),
    'allow-lan': false,
    'bind-address': '127.0.0.1',
    ...upstreamConfig,
    tun: { enable: tun, stack: 'mixed', 'auto-route': true, 'auto-detect-interface': true },
    ...(tun
      ? {
          sniffer: {
            enable: true,
            'force-dns-mapping': true,
            'parse-pure-ip': true,
            'override-destination': false,
            sniff: { TLS: { ports: [443] }, QUIC: { ports: [443] }, HTTP: { ports: [80] } },
          },
        }
      : {}),
    rules: guard ? rules.flatMap(rule => rule.endsWith(',Agent') ?
      [rule, rule.slice(0,-5)+'REJECT'] : [rule]) : rules,
  }
}
