import { upstream } from './protocols.mjs'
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

export function routing(services, { mode = 'agent', domains = [] } = {}) {
  if (mode === 'full') return ['MATCH,Agent']
  if (mode === 'agent') return [...services.map((s) => 'DOMAIN,' + hosts[s] + ',Agent'), 'MATCH,DIRECT']
  if (mode !== 'custom' || !Array.isArray(domains) || !domains.length || domains.length > 50)
    throw Error('Choose up to 50 custom hosts.')
  const names = domains.map((host) => {
    if (
      typeof host !== 'string' ||
      host.length > 253 ||
      !host.includes('.') ||
      !host.split('.').every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)) ||
      !/[a-z]/i.test(host.split('.').at(-1))
    )
      throw Error('Enter exact domain names.')
    return host.toLowerCase()
  })
  return [...new Set(names.map((s) => 'DOMAIN,' + s + ',Agent')), 'MATCH,DIRECT']
}
export function config(profile, privateProfile, tun = true, localOptions = {}) {
  const services = select(profile)
  return {
    mode: 'rule',
    'log-level': 'warning',
    ...(tun ? {} : { 'mixed-port': 17890 }),
    'allow-lan': false,
    'bind-address': '127.0.0.1',
    ...upstream(profile.protocol, privateProfile),
    tun: { enable: tun, stack: 'mixed', 'auto-route': true, 'auto-detect-interface': true },
    ...(tun
      ? {
          sniffer: {
            enable: true,
            'force-dns-mapping': true,
            'parse-pure-ip': true,
            'override-destination': false,
            sniff: { TLS: { ports: [443] }, HTTP: { ports: [80] } },
          },
        }
      : {}),
    rules: routing(services, localOptions),
  }
}
