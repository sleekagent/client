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

export function config(profile, privateProfile, tun = true) {
  const services = select(profile)
  return {
    mode: 'rule',
    'log-level': 'warning',
    ...(tun ? {} : {'mixed-port': 17890}),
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
    rules: [...services.map((s) => 'DOMAIN,' + hosts[s] + ',Agent'), 'MATCH,DIRECT'],
  }
}
