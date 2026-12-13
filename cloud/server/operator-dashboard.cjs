// Standalone operator origin only. Never mount on the tenant server.
const escape=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=k=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(Number(k)/100);
const cookie='__Host-zak-operator';
function dashboard({origin,tenantOrigin,authentication,provisioning,gateway=null}){
 if(!origin||new URL(origin).origin!==origin||!origin.startsWith('https://')||new URL(tenantOrigin).origin===origin)throw Error('Dedicated HTTPS origin required');
 const common={'Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
 const go=(value,age)=>new Response(null,{status:303,headers:{...common,Location:origin+'/', 'Set-Cookie':cookie+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age}});
 const page=(body,status=200)=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zakatech · Platform</title>
 <style>body{font:16px/1.6 system-ui;color:#153742;background:#f0f6f6;margin:4vw auto;max-width:1100px;padding:16px}header,.grid{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}article,section{border:1px solid #d4e4e3;background:white;padding:20px;border-radius:16px;margin:12px 0;overflow:auto}article{flex:1;min-width:150px}strong{display:block;font-size:22px}table{width:100%;border-collapse:collapse}th,td{padding:10px;text-align:left;border-bottom:1px solid #e0eded}button,a,input,select{padding:10px;border:1px solid #aac6c6;border-radius:8px;font:inherit}button,a{color:white;background:#12665f;cursor:pointer;text-decoration:none}form{display:flex;flex-wrap:wrap;gap:12px}small{color:#52666c}</style>
 <header><strong>Zakatech EMR Cloud</strong><small>Platform administration · Staging</small></header>${body}</html>`,{status,headers:{...common,'Content-Type':'text/html; charset=utf-8'}});
 return async req=>{
  const url=new URL(req.url),post=req.method==='POST';
  if(url.origin!==origin||!['POST','GET'].includes(req.method)||post&&(req.headers.get('origin')!==origin||req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'))return page('Request rejected',403);
  const token=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
  const header='Bearer '+token;
  try{
   if(post&&url.pathname==='/session'){
    const assertion=(await req.formData()).get('assertion');
    if(typeof assertion!=='string'||assertion.length>8192)return page('Invalid assertion',400);
    const s=await authentication.exchange(assertion,'OPERATOR');
    if(s.kind!=='OPERATOR'||!s.accessToken||!(s.expiresIn>0))return page('Verification required',401);
    return go(s.accessToken,Math.min(300,s.expiresIn));
   }
   if(!token)return page('<h1>Operator verification required</h1>Sign in through the configured platform MFA provider. Hospital credentials cannot open this dashboard.',401);
   if(post&&url.pathname==='/logout'){try{await authentication.logout(header,'OPERATOR')}finally{return go('',0)}}
   if(post&&url.pathname==='/review'){
    const f=await req.formData(),decision=f.get('decision');
    if(!['approve','reject'].includes(decision)||f.get('checked')!=='yes')return page('Review required',400);
    const r=await provisioning.decide(header,f.get('request'),decision==='approve',f.get('reason'));
    return page('<h1>'+ (r.approved?'Approved':'Declined')+'</h1>'+(r.approved?'<section>Privately share this single-use code with the verified applicant for <a href="'+tenantOrigin+'/enroll">Google enrollment</a>. Valid for 24 hours. No email sent.<p><code>'+escape(r.code)+'</code></p>Invoice '+escape(r.invoice)+'</section>':'')+'<a href="/">Dashboard</a>');
   }
   if(post&&url.pathname==='/sandbox'){
    await provisioning.metrics(header);
    if(!gateway)return page('Sandbox credentials unavailable',503);
    const f=await req.formData(),h=f.get('hospital'),i=f.get('invoice'),op=f.get('operation');
    if(op==='verify'){
     const check=await gateway.verify(header,h,i);
     return page('<section>'+(check.sandboxVerified?'Sandbox verification passed. No subscription was activated.':'Payment pending or requires review.')+'</section><a href="/">Return</a>');
    }
    if(op!=='initialize')return page('Invalid operation',400);
    const checkout=await gateway.initialize(header,h,i),dest=new URL(checkout.checkoutUrl);
    if(dest.origin!=='https://sandbox.sdk.monnify.com'||!dest.pathname.startsWith('/checkout/')||dest.username||dest.password)return page('Checkout unavailable',409);
    return page('<section><h1>Test payment only</h1><a target="_blank" rel="noopener noreferrer" href="'+escape(dest.href)+'">Open Monnify sandbox</a></section><a href="/">Return to verify</a>');
   }
   if(post||url.pathname!=='/')return page('Unknown page',404);
   const [q,m,p]=await Promise.all([provisioning.queue?provisioning.queue(header):Promise.resolve({requests:[],audit:[],invoices:[]}),provisioning.metrics(header),provisioning.overview(header,url.searchParams.get('after'),50)]);
   return page(`<header><h1>Hospital overview</h1><form method="post" action="/logout"><button>Sign out</button></form></header>
   <div class="grid">${[['Hospitals',m.hospitalCount],['Active facilities',m.activeHospitalCount],['Attested receipts',money(m.attestedReceiptsKobo)],['Outstanding',money(m.unpaidKobo)]].map(([k,v])=>'<article>'+k+'<strong>'+escape(v)+'</strong></article>').join('')}</div>
   <section><h2>Applications</h2>${q.requests.map(a=>'<article><strong>'+escape(a.name)+'</strong>'+escape(a.slug)+' · '+escape(a.email)+' · '+escape(a.plan)+'<form method="post" action="/review"><input type="hidden" name="request" value="'+escape(a.id)+'"><input name="reason" required placeholder="Review reference" minlength="3" maxlength="150"><label><input type="checkbox" required name="checked" value="yes"> I verified the request and intended decision</label><button name="decision" value="approve">Approve staging hospital</button><button name="decision" value="reject">Decline</button></form></article>').join('')||'No pending applications.'}</section>
   <section><h2>Recent decisions</h2>${q.audit.map(a=>'<p>'+escape(a.slug)+' · '+escape(a.decision)+' · '+escape(a.reviewed)+' · '+escape(a.reason)+'</p>').join('')||'No decisions recorded.'}</section>
   <section><h2>Open invoices</h2>${q.invoices.map(i=>'<p>'+escape(i.slug)+' · '+escape(i.id)+' · '+money(i.amount_kobo)+'</p>').join('')||'None outstanding.'}</section>
   <section><h2>Subscriptions</h2><table><thead><tr><th>Hospital</th><th>Facility</th><th>Plan</th><th>Subscription</th><th>Period end · Lagos</th></tr></thead><tbody>${p.hospitals.map(h=>'<tr>'+[h.name,h.hospitalStatus,h.subscribedPlan||h.requestedPlan,h.commercialStatus,h.periodEnd?new Date(h.periodEnd).toLocaleDateString('en-GB',{timeZone:'Africa/Lagos'}):'—'].map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></section>
   ${p.nextCursor?'<a href="/?after='+encodeURIComponent(p.nextCursor)+'">Next hospitals</a>':''}
   <section><h2>Monnify sandbox</h2>${gateway?'<form method="post" action="/sandbox"><select name="hospital">'+p.hospitals.map(h=>'<option value="'+escape(h.id)+'">'+escape(h.name)+'</option>').join('')+'</select><input required name="invoice" aria-label="Invoice ID" placeholder="Invoice ID"><button name="operation" value="initialize">Start test checkout</button><button name="operation" value="verify">Verify payment</button></form>':'Test credentials have not been configured.'}<p>Sandbox results are separate from subscription receipts. No live charges.</p></section>`);
  }catch(e){return page('Operator request rejected. Verify your session and permissions.',[400,401,403,404,409,502].includes(e.status)?e.status:500)}
 };
}
module.exports={dashboard};
