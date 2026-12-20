import {select} from '../config.mjs'
const devices={
 Shadowrocket:['shadowrocket/','conf','Import the URL under Config. Select your own server and Config routing.'],
 Surge:['rules/','list','Use this list in a RULE-SET above the direct default.'],
 'sing-box':['rules/','json','Use as a remote source rule set in your iOS or Android profile.'],
 Mihomo:['rules/','yaml','Use as a classical rule-provider in Clash Meta or FlClash.'],
 OpenWrt:['routers/','uci','Review and merge this policy into pbr. Replace the interface name first.'],
 OPNsense:['routers/','txt','Add the listed hosts to a Hosts alias. Set that destination on your LAN gateway rule.']
}
export function target(device,services,expanded=false){
 const names=select({services})
 if(!Object.hasOwn(devices,device))throw Error('Choose a platform.')
 const [dir,ext,help]=devices[device]
 return {url:'https://raw.githubusercontent.com/sleekagent/configs/main/'+dir+(names.length===2?'agents':names[0])+(expanded && dir!=='routers/'?'-apps':'')+'.'+ext,help}
}
