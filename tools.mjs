const apps = new Set(['claude','codex','agy','hermes','openclaw'])
export function launchPlan(command, relay, parent = process.env) {
  if (!apps.has(command)) throw Error('Choose claude, codex, agy, hermes or openclaw.')
  const env = {...parent}
  if (relay) {
    const proxy = 'http://127.0.0.1:17890'
    const bypass = ['localhost','127.0.0.1','::1',parent.no_proxy,parent.NO_PROXY].filter(Boolean).join(',')
    if (bypass.split(',').some(s=>s.trim()==='*')) throw Error('NO_PROXY=* disables the relay. Review your proxy settings first.')
    Object.assign(env,{HTTP_PROXY:proxy,HTTPS_PROXY:proxy,http_proxy:proxy,https_proxy:proxy,NO_PROXY:bypass,no_proxy:bypass})
  }
  return {command,env}
}

// Opt-in for diagnostic text only. Never rewrite files, tool arguments or JSON.
export function compact(text) {
  if (text.includes('\0')) return text
  const lines=text.replace(/\x1b\[[0-9;]*m/g,'').split('\n')
  const output=[]
  for(let i=0;i<lines.length;){
    const line=lines[i]
    let j=i+1
    while(j<lines.length && lines[j]===line)j++
    const count=j-i
    const summary=line+' [repeated '+count+' times]'
    if(count>=3 && line.trim() && summary.length < count*line.length &&
       !/error|exception|failed|fail\b|warn|panic|fatal|traceback|assert/i.test(line)){
      output.push(summary)
    }else for(let k=i;k<j;k++)output.push(line)
    i=j
  }
  return output.join('\n')
}
