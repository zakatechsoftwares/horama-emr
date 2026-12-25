// Standalone operator origin only. Never mount on the tenant server.
const escape=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=k=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(Number(k)/100);
const cookie='__Host-zak-operator';
function dashboard({origin,tenantOrigin,signInOrigin=tenantOrigin,authentication,provisioning,gateway=null,onSelfServiceApproved=null}){
 if(!origin||new URL(origin).origin!==origin||!origin.startsWith('https://')||new URL(tenantOrigin).origin===origin)throw Error('Dedicated HTTPS origin required');
 if(!signInOrigin||new URL(signInOrigin).origin!==signInOrigin||!signInOrigin.startsWith('https://')||signInOrigin===origin)throw Error('Hospital sign-in HTTPS origin required');
 // Only canonical registered hospital identifiers may become paths on the configured clinical origin.
 const hospitalLink=slug=>typeof slug==='string'&&/^[a-z0-9][a-z0-9-]{1,62}$/.test(slug)?signInOrigin+'/h/'+encodeURIComponent(slug):null;
 const loginCell=slug=>{
  const href=hospitalLink(slug);
  return href?'<code>'+escape(slug)+'</code><br><a class="hospital-link" href="'+escape(href)+'" target="_blank" rel="noopener noreferrer">Open login</a><br><small class="url">'+escape(href)+'</small>':'<small>Unavailable</small>';
 };
 const common={'Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
 const go=(value,age)=>new Response(null,{status:303,headers:{...common,Location:origin+'/', 'Set-Cookie':cookie+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age}});
 const page=(body,status=200)=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zakatech · Platform</title>
 <style>body{font:16px/1.6 system-ui;color:#153742;background:#f0f6f6;margin:4vw auto;max-width:1100px;padding:16px}header,.grid{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}article,section{border:1px solid #d4e4e3;background:white;padding:20px;border-radius:16px;margin:12px 0;overflow:auto}article{flex:1;min-width:150px}strong{display:block;font-size:22px}table{width:100%;border-collapse:collapse}th,td{padding:10px;text-align:left;border-bottom:1px solid #e0eded}button,a,input,select{padding:10px;border:1px solid #aac6c6;border-radius:8px;font:inherit}button,a{color:white;background:#12665f;cursor:pointer;text-decoration:none}form{display:flex;flex-wrap:wrap;gap:12px}small{color:#52666c}.hospital-link{display:inline-block;padding:5px 9px;margin:6px 0}.url{overflow-wrap:anywhere;display:block;max-width:310px}.hospital-directory td{vertical-align:top}.quick-links{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.hospital-directory{min-width:680px}</style>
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
   if(post&&url.pathname==='/plans'){
    await provisioning.metrics(header);
    const f=await req.formData(),family=f.get('family'),name=f.get('name'),price=f.get('price'),version=f.get('version');
    if(!/^DEMO_[A-Z][A-Z0-9_]{1,20}$/.test(family||'')||!/^\d{1,9}(\.\d{1,2})?$/.test(price||'')||!/^\d{1,5}$/.test(version||'')||f.get('confirm')!=='yes')return page('Invalid demo plan or missing confirmation',400);
    const [units,fraction='']=price.split('.');
    const amount=BigInt(units)*100n+BigInt(fraction.padEnd(2,'0'));
    if(amount<1n)return page('Test price must be positive',400);
    const result=await provisioning.publishPlan(header,family,'Demo · '+String(name||'').trim(),Number(version),String(amount),f.get('reference'));
    return page('<section><h1>Published '+escape(result.code)+'</h1><p>Existing subscriptions have not been changed.</p><a href="/">Dashboard</a></section>');
   }
   if(post&&url.pathname==='/review'){
    const f=await req.formData(),decision=f.get('decision');
    if(!['approve','reject'].includes(decision)||f.get('checked')!=='yes')return page('Review required',400);
    const r=await provisioning.decide(header,f.get('request'),decision==='approve',f.get('reason'));
    if(r.approved&&r.selfService){
     const sent=onSelfServiceApproved?await onSelfServiceApproved(r.slug,r.email):false;
     return page('<h1>Approved</h1><section>'+escape(r.slug)+' is created on a 14-day free trial. '+(sent?'The administrator set-up link was emailed to '+escape(r.email)+'.':'The set-up email could not be sent; the administrator can request it from the sign-in page.')+'<p>Hospital staff login link (not an administrator password setup link):</p>'+loginCell(r.slug)+'</section><a href="/">Dashboard</a>');
    }
    return page('<h1>'+ (r.approved?'Approved':'Declined')+'</h1>'+(r.approved?'<section>Privately share this single-use code with the verified applicant for <a href="'+tenantOrigin+'/enroll">Google enrollment</a>. Valid for 24 hours. No email sent.<p><code>'+escape(r.code)+'</code></p>Invoice '+escape(r.invoice)+'</section>':'')+'<a href="/">Dashboard</a>');
   }
   if(post&&url.pathname==='/offboarding'){
    await provisioning.metrics(header);
    const f=await req.formData();
    if(f.get('confirmed')!=='yes')return page('Confirm the review first',400);
    await provisioning.acknowledgeOffboarding(header,f.get('hospital'),f.get('reference'),f.get('notes'));
    return page('<h1>Review acknowledged</h1><p>Service continues. No data was deleted. Clinical export and retention review remain outstanding.</p><a href="/">Dashboard</a>');
   }
   if(post&&url.pathname==='/claim'){
    const f=await req.formData();
    if(f.get('checked')!=='yes')return page('Confirm that you will be responsible for this hospital',400);
    const r=await provisioning.claimHospital(header,String(f.get('hospital')||'').trim(),String(f.get('reason')||''));
    return page('<section><h1>You are now responsible for '+escape(r.slug)+'</h1><p>Its offboarding requests, receipts and invoices now appear under your operator account.</p></section><a href="/">Dashboard</a>');
   }
   if(post&&url.pathname==='/owner'){
    const f=await req.formData();
    if(f.get('checked')!=='yes')return page('Confirm that you verified the owner first',400);
    const r=await provisioning.changeOwner(header,String(f.get('hospital')||'').trim(),String(f.get('email')||''),String(f.get('reason')||''));
    return page('<section><h1>Owner email changed</h1><p>'+escape(r.slug)+': '+escape(r.oldEmail)+' → '+escape(r.newEmail)+'. The owner signs in with the new email and the same password; the old email no longer works.</p></section><a href="/">Dashboard</a>');
   }
   if(post&&url.pathname==='/sandbox'){
    await provisioning.metrics(header);
    if(!gateway)return page('Sandbox credentials unavailable',503);
    const f=await req.formData(),h=f.get('hospital'),i=f.get('invoice'),op=f.get('operation');
    if(op==='verify'){
     const check=await gateway.verify(header,h,i);
     return page('<section>'+(check.sandboxVerified?'Sandbox verification passed. Test periods reconcile automatically. Commercial billing is unchanged.':'Payment pending or requires review.')+'</section><a href="/">Return</a>');
    }
    if(op!=='initialize')return page('Invalid operation',400);
    const checkout=await gateway.initialize(header,h,i),dest=new URL(checkout.checkoutUrl);
    if(dest.origin!=='https://sandbox.sdk.monnify.com'||!dest.pathname.startsWith('/checkout/')||dest.username||dest.password)return page('Checkout unavailable',409);
    return page('<section><h1>Test payment only</h1><a target="_blank" rel="noopener noreferrer" href="'+escape(dest.href)+'">Open Monnify sandbox</a></section><a href="/">Return to verify</a>');
   }
   if(post||url.pathname!=='/')return page('Unknown page',404);
   const [q,m,p]=await Promise.all([provisioning.queue?provisioning.queue(header):Promise.resolve({requests:[],audit:[],invoices:[]}),provisioning.metrics(header),provisioning.overview(header,url.searchParams.get('after'),50)]);
   return page(`<header><h1>Hospital overview</h1><form method="post" action="/logout"><button>Sign out</button></form></header>
   <section><h2>Hospital registration and access</h2><div class="quick-links"><a href="/apply" target="_blank" rel="noopener noreferrer">Open registration page</a><small class="url">${escape(origin+'/apply')}</small></div><p>Share the registration link with prospective hospitals. Existing hospitals use their own sign-in link in the directory below; setup links and passwords must remain private.</p></section>
   <div class="grid">${[['Hospitals',m.hospitalCount],['Active facilities',m.activeHospitalCount],['Monthly contracts',money(m.activeMonthlyContractKobo||0)],['Staff memberships',m.activeMembershipCount],['Invoiced',money(m.invoicedKobo||0)],['Attested receipts',money(m.attestedReceiptsKobo)],['Outstanding',money(m.unpaidKobo)]].map(([k,v])=>'<article>'+k+'<strong>'+escape(v)+'</strong></article>').join('')}</div>
   <section><h2>Subscription activity</h2><p>${Object.entries(m.commercialStatuses||{}).map(([key,n])=>escape(key.replaceAll('_',' '))+' · '+escape(n)).join(' &nbsp; | &nbsp; ')}</p><details><summary>Monthly receipt history</summary><table><thead><tr><th>Month</th><th>Attested receipts</th></tr></thead><tbody>${(m.monthlyReceipts||[]).map(x=>'<tr><td>'+escape(x.month)+'</td><td>'+money(x.attestedReceiptsKobo)+'</td></tr>').join('')}</tbody></table></details><p>Figures include simulated staging receipts. No bank reconciliation has been performed.</p></section>
   <section><h2>Applications</h2>${q.requests.map(a=>'<article><strong>'+escape(a.name)+'</strong>'+escape(a.slug)+' · '+escape(a.email)+' · '+escape(a.plan)+(a.flag?'<p><b>Held for review:</b> '+escape(a.flag)+'</p>':'')+'<form method="post" action="/review"><input type="hidden" name="request" value="'+escape(a.id)+'"><input name="reason" required placeholder="Review reference" minlength="3" maxlength="150"><label><input type="checkbox" required name="checked" value="yes"> I verified the request and intended decision</label><button name="decision" value="approve">Approve staging hospital</button><button name="decision" value="reject">Decline</button></form></article>').join('')||'No pending applications.'}</section>
   <section><details><summary>Take responsibility for a self-service hospital</summary><p>Hospitals that signed up by themselves have no responsible operator, so nobody can acknowledge their offboarding requests or record their receipts. Take responsibility once; it is recorded and cannot be moved to another operator.</p>
   <form method="post" action="/claim"><label>Hospital code <input name="hospital" required pattern="[a-z0-9][a-z0-9-]{1,62}"></label><input name="reason" required minlength="3" maxlength="150" placeholder="Why you are taking responsibility"><label><input type="checkbox" required name="checked" value="yes"> I will be responsible for this hospital</label><button>Take responsibility</button></form></details></section>
   <section><details><summary>Change a hospital's owner email</summary><p>A hospital's records belong to the email it signed up with. Change it only after confirming the request with the hospital's owner by a separate channel (for example a phone call to the number you know). The owner keeps their password and staff ID.</p>
   <form method="post" action="/owner"><label>Hospital code <input name="hospital" required pattern="[a-z0-9][a-z0-9-]{1,62}"></label><label>New owner email <input name="email" type="email" required maxlength="200"></label><input name="reason" required minlength="3" maxlength="150" placeholder="How the owner was verified"><label><input type="checkbox" required name="checked" value="yes"> I verified the owner and this request</label><button>Change owner email</button></form></details></section>
   <section><h2>Recent decisions</h2>${q.audit.map(a=>'<p>'+escape(a.slug)+' · '+escape(a.decision)+' · '+escape(a.reviewed)+' · '+escape(a.reason)+'</p>').join('')||'No decisions recorded.'}</section>
   <section><details><summary>Publish a test plan version</summary><p>Use 0 for a new family or the current revision to publish a replacement. Existing subscriptions retain their prices.</p>
   <form method="post" action="/plans"><label>Family code <input name="family" required placeholder="DEMO_TEAM" maxlength="26"></label><label>Plan name <input name="name" required maxlength="100"></label><label>Current revision <input name="version" type="number" required min="0" max="99999"></label><label>Monthly fee (₦) <input name="price" required type="number" min="0.01" step="0.01"></label><label>Review reference <input name="reference" required maxlength="150"></label><label><input type="checkbox" name="confirm" value="yes" required> Publish this test price to the staging catalogue</label><button>Publish test plan</button></form></details></section>
   <section><h2>Hospital directory and subscriptions</h2><p>Use the hospital login link for staff. Facility status and commercial subscription status are separate. “Not started” may include a hospital on its free trial.</p><table class="hospital-directory"><thead><tr><th>Hospital</th><th>Hospital code and login</th><th>Facility status</th><th>Plan</th><th>Subscription status</th><th>Period end · Lagos</th><th>Offboarding</th></tr></thead><tbody>${p.hospitals.map(h=>'<tr><td>'+escape(h.name)+'</td><td>'+loginCell(h.slug)+'</td>'+[h.hospitalStatus,h.subscribedPlan||h.requestedPlan,h.commercialStatus,h.periodEnd?new Date(h.periodEnd).toLocaleDateString('en-GB',{timeZone:'Africa/Lagos'}):'—',h.offboarding||'None'].map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="7">No hospitals on this page.</td></tr>'}</tbody></table></section>
   ${p.hospitals.filter(h=>h.canReview && h.offboarding==='Requested').map(h=>'<section><h2>Offboarding review · '+escape(h.name)+'</h2><form method="post" action="/offboarding"><input type="hidden" name="hospital" value="'+escape(h.id)+'"><label>Review reference <input required name="reference" maxlength="250"></label><label>Review notes <input required name="notes" maxlength="2000"></label><label><input type="checkbox" required name="confirmed" value="yes"> I verified this request with the hospital</label><button>Acknowledge review</button></form></section>').join('')}
   ${p.nextCursor?'<a href="/?after='+encodeURIComponent(p.nextCursor)+'">Next hospitals</a>':''}
   <section><h2>Payments requiring reconciliation</h2><p>Verified sandbox payments not applied to a subscription. Check provider records before taking any further action; these payments must not be charged again automatically.</p>
   ${(q.paymentReviews||[]).map(r=>'<article><strong>'+escape(r.slug)+' · '+money(r.amount_kobo)+'</strong><p>'+escape(r.reason)+' · '+escape(r.recorded_at)+'</p><p>Payment reference: <code>'+escape(r.reference)+'</code><br>Provider reference: <code>'+escape(r.transaction_reference)+'</code></p></article>').join('')||'No payments requiring reconciliation.'}</section>
   <section><h2>Open invoices · Monnify sandbox</h2>
   ${gateway?'<p>Choose a test invoice below. Verify the payment after returning from checkout.</p>':'<p>Sandbox unavailable. Configure the three test variables privately in the Railway operator service. Never enter a live key.</p><details><summary>Test configuration</summary><ul><li>MONNIFY_SANDBOX_API_KEY</li><li>MONNIFY_SANDBOX_SECRET_KEY</li><li>MONNIFY_SANDBOX_CONTRACT_CODE</li></ul><a target="_blank" rel="noopener noreferrer" href="https://railway.com/project/352c0475-0844-49d9-8e2f-a7130cfa86c5/service/fa80935d-bea9-4895-8af4-f3efac80f041/variables?environmentId=8191156f-0889-4eac-b9ef-3872603d7832">Operator variables</a></details>'}
   ${q.invoices.map(i=>'<article><strong>'+escape(i.slug)+' · '+money(i.amount_kobo)+'</strong><p>'+escape(i.id)+'</p>'+(i.reactivation?'<p>Reactivation quote: the hospital administrator must use its current in-app payment link for a fresh paid month.</p>':gateway?'<form method="post" action="/sandbox"><input type="hidden" name="hospital" value="'+escape(i.hospital_id)+'"><input type="hidden" name="invoice" value="'+escape(i.id)+'"><button name="operation" value="initialize">Start test checkout</button><button name="operation" value="verify">Verify payment</button></form>':'')+'</article>').join('')||'<p>No outstanding operator-owned invoices.</p>'}
   <p>Sandbox results are separate from subscription receipts. No live charges.</p></section>`);
  }catch(e){return page('Operator request rejected. Verify your session and permissions.',[400,401,403,404,409,502].includes(e.status)?e.status:500)}
 };
}
module.exports={dashboard};
