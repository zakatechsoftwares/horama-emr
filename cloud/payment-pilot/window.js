'use strict';
const el=id=>document.getElementById(id);
let ticket='',registration='',until=0,busy=false;
const message=text=>el('message').textContent=text;
function lock(){
  ticket='';
  el('controls').hidden=true;
  el('login').hidden=false;
}
async function post(action,body={}){
  const r=await fetch('/pilot-owner/'+action,{method:'POST',credentials:'omit',
    headers:{'Content-Type':'application/json','X-Pilot-Owner':ticket},body:JSON.stringify(body)});
  if(r.status===401)lock();
  if(!r.ok)throw new Error(String(r.status));
  return r.status===204?{}:r.json();
}
async function run(work,quiet=false){
  if(busy)return;
  busy=true;
  if(!quiet)message('');
  try{await work()}catch(e){
    message(e.message==='409'?'Check pending payments and refresh the window status before closing.':
      e.message==='401'?'Session expired. Sign in again.':
      e.message==='429'?'Please wait one minute before retrying.':'Unable to confirm this action. Refresh and check your approved passkey.');
  }finally{busy=false}
}
async function update(action){
  const state=await post(action,{until});
  until=state.until;
  el('open').disabled=!!until;
  el('close').disabled=!until;
  el('status').textContent=until?'Open · closes at '+new Date(until).toLocaleTimeString('en-NG',{timeZone:'Africa/Lagos'})+' WAT · '+Math.ceil((until-state.now)/60000)+' min left':'Closed';
  el('controls').hidden=false;
  el('login').hidden=true;
}
async function verify(setup){
  const {id,options}=await post('begin');
  const api=SimpleWebAuthnBrowser;
  const response=await (setup?api.startRegistration:api.startAuthentication)({optionsJSON:options});
  const result=await post('finish',{id,response});
  if(setup&&result.registration){
    registration=result.registration;
    el('create').hidden=true;
    el('approve').hidden=false;
  }else if(result.ticket){
    ticket=result.ticket;
    await update('status');
  }else location.reload();
}
el('create').onclick=()=>run(()=>verify(true));
el('enter').onclick=()=>run(()=>verify(false));
el('copy').onclick=()=>run(async()=>{
  await navigator.clipboard.writeText(registration);
  el('copy').textContent='Registration copied';
});
for(const action of ['open','close']){
  el(action).onclick=()=>run(()=>update(action));
}
el('logout').onclick=()=>run(async()=>{try{await post('logout')}finally{lock()}});
setInterval(()=>{if(ticket)run(()=>update('status'),true)},15000);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
run(async()=>{
  const mode=await (await fetch('/pilot-owner/mode')).json();
  el(mode.setup?'setup':'login').hidden=false;
});
