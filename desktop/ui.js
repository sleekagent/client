const el=id=>document.getElementById(id)
const services=['anthropic','openai']
let running=false
const input=()=>({services:services.filter(id=>el(id).checked),protocol:el('protocol').value,relay:el('relay').checked,device:el('device').value})
async function share(copy=false){
 el('qr').hidden=true
 el('share').disabled=true
 if(!input().services.length){el('help').textContent='Select an API to create a rule link.';return}
 const t=await sleek.run('share',{...input(),copy})
 el('qr').src=t.qr;el('qr').hidden=false;el('share').disabled=false
 el('share').textContent=copy?'URL copied':'Copy rule URL'
 el('help').textContent=t.help
}
function mode(){
 const manual=el('relay').checked
 el('hint').textContent=manual?'HTTP_PROXY and HTTPS_PROXY use http://127.0.0.1:17890. SOCKS clients use socks5h://127.0.0.1:17890. Only selected hosts take the gateway.':'Automatic routing uses the system TUN interface. OS permissions required. Other destinations go direct.'
 el('copy').hidden=!manual
 el('start').textContent=running?'Disconnect':manual?'Start local relay':'Start routing'
}
sleek.status(({running:active,msg})=>{
 running=active;document.querySelector('fieldset').disabled=active
 el('status').textContent=msg;mode()
})
document.onchange=()=>{mode();share()}
document.onclick=async e=>{
 if(e.target.tagName!=='BUTTON')return
 const id=e.target.id
 try{
 if(id==='share')return await share(true)
 const result=await sleek.run(id==='start'&&running?'stop':id,input())
 if(id==='choose'&&result)el('name').textContent=result
 if(id==='copy')el('copy').textContent='Address copied'
 if(id==='routes'&&result){
  for(const s of services)el(s).checked=result.services.includes(s)
  el('protocol').value=result.protocol;await share()
 }
 }catch(err){el('status').textContent=err.message.split('Error: ').pop()}
}
share()
