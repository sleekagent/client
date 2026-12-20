import { upstream } from './protocols.mjs'
import { publicEndpoint } from './managed.mjs'
import { select } from './config.mjs'
import { countryURL, feedRoot, providerHosts, exactHost } from './providers.mjs'

// A complete private profile for sing-box mobile. Only local flags can expand the scope.
export function phoneProfile(choice, gateway, {platform, mode='agent', apps=[], expanded, country, domains=[]}) {
  const services = select(choice)
  const byApp = mode === 'apps' || mode === 'smart'
  if (!['android','ios'].includes(platform) || !['apps','smart','agent','full','custom'].includes(mode))
    throw Error('Choose android or ios and a valid routing mode.')
  if (byApp && (platform !== 'android' || !apps.length || apps.length > 64 ||
      apps.some(name=> !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(name))))
    throw Error('Choose installed Android package names. Personal iOS supports destination routing only.')
  if (mode === 'custom' && (!domains.length || domains.length > 50 || !domains.every(exactHost)))
    throw Error('Choose exact hosts.')
  const [p] = upstream('reality',gateway).proxies
  if (!publicEndpoint(p.server)) throw Error('Use a dedicated public gateway address.')
  const tun = {type:'tun',tag:'vpn', address:['172.19.0.1/30','fdfe:dcba:9876::1/126'],auto_route:true,stack:'mixed'}
  const sets = [], rules = [{action:'sniff'},{protocol:'dns',action:'hijack-dns'}]
  const direct = {action:'route',outbound:'direct'}
  const via = {action:'route',outbound:'agent'}
  if (country) {
    for (const tag of country === 'CN'? ['geosite','geoip']:['geoip']) {
      sets.push({type:'remote',tag,format:'binary',url:countryURL(tag,'srs',country),update_interval:'30d'})
      rules.push({rule_set:[tag],...direct})
    }
  }
  if (mode === 'apps') tun.include_package = [...new Set(apps)]
  if (mode === 'smart') rules.push({package_name:[...new Set(apps)],...via})
  if (mode === 'custom') rules.push({domain:domains,...via})
  if (mode === 'smart' || mode === 'agent') {
    const name = services.length === 2 ? 'agents' : services[0]
    sets.push({type:'remote',tag:'ai',format:'source',url:feedRoot+name+'.json',update_interval:'1d'})
    rules.push({rule_set:['ai'],...via})
    if (expanded) rules.push({domain:providerHosts(services,true),...via})
  }
  return {
    log:{disabled:true}, experimental:{cache_file:{enabled:true}},
    dns:{servers:[{type:'https',tag:'secure',server:'1.1.1.1',detour:'agent'}],reverse_mapping:true},
    inbounds:[tun],
    outbounds:[{type:'vless',tag:'agent',server:p.server,server_port:p.port,uuid:p.uuid,flow:p.flow,
      packet_encoding:'xudp',tls:{enabled:true,server_name:p.servername,utls:{enabled:true,fingerprint:'chrome'},
        reality:{enabled:true,public_key:p['reality-opts']['public-key'],short_id:p['reality-opts']['short-id']}}},
      {type:'direct',tag:'direct'}],
    route:{rule_set:sets,rules,final:['apps','full'].includes(mode)?'agent':'direct'}
  }
}
