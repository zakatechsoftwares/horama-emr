// Self-service sign-up and payments (Cloud staging; Monnify sandbox only — no live charges).
//  /apply                 a hospital signs up: created at once with a free trial; its administrator is emailed a set-up link.
//  /pay/<token>           the hospital's payment page (setup fee or a monthly invoice). The link is the only credential:
//                         it can pay that one amount, nothing else.
//  /pay/<token>/checkout  starts (or resumes) the Monnify checkout.
//  /pay/<token>/done      Monnify returns here; the payment is confirmed with Monnify at once and the plan switched on.
// Monnify is always asked directly whether a transaction was paid, for the exact amount. Redirects and webhooks
// only trigger that check; a background scan repeats it every minute for anything still open.
const {createMonnifySandbox}=require('./monnify-sandbox.cjs');

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const naira=k=>'₦'+(Number(BigInt(k)/100n)).toLocaleString('en-NG')+(BigInt(k)%100n?'.'+String(BigInt(k)%100n).padStart(2,'0'):'');
const day=v=>v?new Date(v).toLocaleDateString('en-GB',{timeZone:'Africa/Lagos',day:'numeric',month:'long',year:'numeric'}):'';
const TOKEN=/^\/pay\/([a-f0-9]{64})(\/checkout|\/done)?\/?$/;

function selfService({origin,provision,monnify,apiOrigin,signInOrigin,log=console,verificationOptions={}}){
 const signup = require('./signup-verification.cjs').signupVerification({db:provision,...verificationOptions,log,renderForm:signUpForm});
 const one=async q=>(await q)[0]?.result;
 const view=t=>one(provision.$queryRaw`SELECT cloud_core.horama_pay_view(${t}) AS result`);

 function gateway(token){
  if(!monnify)return null;
  return createMonnifySandbox({...monnify,redirectUrl:origin+'/pay/'+token+'/done',provisioning:{
   sandboxPrepare:()=>one(provision.$queryRaw`SELECT cloud_core.horama_pay_prepare(${token}) AS result`),
   sandboxConfirm:(_h,_x,_i,r,t,u)=>one(provision.$queryRaw`SELECT cloud_core.horama_pay_confirm(${token},${r},${t},${u}) AS result`),
  }});
 }

 // Ask Monnify about one attempt; if paid in full, switch the plan on.
 async function settle(item){
  if(!monnify)return null;
  const g=createMonnifySandbox({...monnify,redirectUrl:origin+'/',provisioning:{
   sandboxRead:async()=>item,
   sandboxVerified:(_h,_x,_i,r,t,a)=>one(provision.$queryRaw`SELECT cloud_core.horama_pay_settle(${r},${t},${BigInt(a)}::bigint) AS result`),
  }});
  const out=await g.verify(null,null,null);
  if(out?.settled)log.log('Payment settled automatically: '+out.kind);
  return out;
 }
 async function check(token,ref){
  const rows=await provision.$queryRaw`SELECT cloud_core.horama_pay_pending(${token},${ref}) AS item`;
  let settled=false;
  for(const {item} of rows){
   try{const r=await settle(item);if(r?.settled||r?.alreadyPaid)settled=true;}
   catch{log.warn('Payment requires retry or review')}
  }
  return settled;
 }
 let busy=false;
 async function scan(ref=null){
  if(busy)return;busy=true;
  try{await check(null,ref)}catch{log.warn('Payment scan unavailable')}finally{busy=false}
 }

 async function emailSetupLink(slug,email){
  try{
   const r=await fetch(apiOrigin+'/api/cloud/admin-setup/request',{method:'POST',signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json','X-Hospital-Code':slug},body:JSON.stringify({hospital:slug,email})});
   return r.ok;
  }catch{return false}
 }

 function signUpForm(fields={},message=''){
  const value=(k,max)=>escape(String(fields[k]??'').slice(0,max));
  const allowed=['BASIC_V1','STANDARD_V1','PREMIUM_V1'];
  const plan=allowed.includes(fields.plan)?fields.plan:'STANDARD_V1';
  const selected=k=>plan===k?' selected':'';
  return '<h1>Start your hospital on Zakatech EMR Cloud</h1><p>Verify your administrator email before starting your 14-day trial. Once your hospital is created, we will email a password setup link. Staging: use fictional details only, never patient information.</p>'+
   (message?'<p role="alert"><strong>'+escape(message)+'</strong></p>':'')+
   '<form method="post" action="/apply"><label>Hospital name<input name="name" required minlength="3" maxlength="120" value="'+value('name',120)+'"></label>'+
   '<label>Hospital code (used in your sign-in link)<input name="slug" required minlength="3" maxlength="40" autocapitalize="none" spellcheck="false" placeholder="unity-hospital" value="'+value('slug',40)+'" aria-describedby="slug-help"></label>'+
   '<p id="slug-help">Start with a letter; use 3–40 letters, numbers or hyphens. Uppercase letters and spaces will be converted to lowercase and hyphens, for example Unity Hospital becomes unity-hospital.</p>'+
   '<label>Administrator first name<input name="first" required maxlength="80" value="'+value('first',80)+'"></label><label>Administrator last name<input name="last" required maxlength="80" value="'+value('last',80)+'"></label>'+
   '<label>Administrator email<input name="email" type="email" required maxlength="200" autocomplete="email" value="'+value('email',200)+'"></label>'+
   '<label>Plan<select name="plan"><option value="BASIC_V1"'+selected('BASIC_V1')+'>Basic · outpatient clinic · ₦100,000 a month</option><option value="STANDARD_V1"'+selected('STANDARD_V1')+'>Standard · whole hospital · ₦150,000 a month</option><option value="PREMIUM_V1"'+selected('PREMIUM_V1')+'>Premium · + theatre, duty roster, payroll · ₦200,000 a month</option></select></label>'+
   '<p>Your 14-day free trial includes your plan’s modules. When it ends, a one-time setup fee keeps your hospital fully active (Basic ₦300,000, Standard ₦400,000, Premium ₦500,000), then monthly billing follows. You can change plan later from your hospital’s settings.</p><button>Email my verification code</button></form>';
 }

 async function handle(req,page){
  const url=new URL(req.url),path=url.pathname,post=req.method==='POST';
  if(path==='/apply'){
   if(!post)return page(signUpForm());
   const verified=await signup.verify(req,await req.formData(),page);
   if(verified.response)return verified.response;
   const v=k=>verified.fields[k],different=verified.different;
   let made;
   try{made=await one(provision.$queryRaw`SELECT cloud_core.horama_signup(${v('name')},${v('slug')},${v('email').toLowerCase()},${v('plan')},${v('first')},${v('last')},${different}::boolean) AS result`);}
   catch(e){
    const code=String(e?.meta?.code||'');
    return page(code==='23505'?'<h1>That hospital code or email is already in use</h1><p>Choose another hospital code, or sign in to your existing hospital.</p><a href="/apply">Back</a>':
     code==='53400'?'<h1>Too many sign-ups right now</h1><p>Please try again in an hour.</p>':'<h1>Check the details</h1><p>Some details were not accepted. Check them and try again.</p><a href="/apply">Back</a>',400);
   }
   if(made.lookalike){
    const keep=await signup.review(verified.fields);
    const existing=signInOrigin+'/h/'+made.slug;
    return page('<h1>This looks like a hospital already on Zakatech EMR</h1><p><strong>'+escape(made.hospital)+'</strong> is already registered'+(made.ownerHint?', owned by <strong>'+escape(made.ownerHint)+'</strong>':'')+'.</p>'+
     '<p>A hospital’s records stay with the email it first registered with. If this is your hospital, sign in with that email to continue where you left off — a new sign-up would start empty.</p>'+
     '<a href="'+escape(existing)+'">Sign in to '+escape(made.hospital)+'</a>'+
     '<form method="post" action="/apply">'+keep+'<p>Not the same hospital? Send your sign-up to Zakatech for a quick check instead.</p><button>This is a different hospital</button></form>');
   }
   if(made.review)return page('<h1>Thanks — we will check your sign-up</h1><p>Your hospital looks similar to one already registered, so Zakatech will confirm it before it is created. Once approved, the administrator set-up link is emailed to <strong>'+escape(v('email').toLowerCase())+'</strong>.</p>');
   const link=signInOrigin+'/h/'+made.slug,sent=await emailSetupLink(made.slug,made.email);
   return page('<h1>Your hospital is ready</h1><p><strong>'+escape(v('name'))+'</strong> is set up on a 14-day free trial.</p>'+
    (sent?'<p>We have emailed <strong>'+escape(made.email)+'</strong> a link to set the administrator password. It works once, within 24 hours.</p>':
     '<p>We could not send the set-up email just now. Open your sign-in link and choose “Send me a set-up link”.</p>')+
    '<p>Your hospital’s sign-in link (share it with your staff):</p><p><code>'+escape(link)+'</code></p><a href="'+escape(link)+'">Go to sign-in</a>');
  }
  const m=path.match(TOKEN);
  if(!m||post)return page('<h1>Page not found</h1>',404);
  const token=m[1],step=m[2]||'';
  const v=await view(token);
  if(!v)return page('<h1>Payment link not found</h1><p>Ask your hospital administrator for the current link from the Zakatech EMR banner.</p>',404);
  const description=p=>p.kind==='SETUP'?'One-time setup fee':p.reactivation
   ? (p.periodStart&&p.periodEnd?'Reactivated monthly subscription, '+day(p.periodStart)+' to '+day(p.periodEnd):'Reactivate for one month starting when payment is verified. No charge for inactive time.')
   : 'Monthly subscription, '+day(p.periodStart)+' to '+day(p.periodEnd);
  const what=description(v);
  const reviewNote='<p role="alert">A verified payment needs reconciliation by Zakatech. Please contact the operator and do not pay again for this link.</p>';
  const back='<a href="'+escape(signInOrigin+'/h/'+v.slug)+'">Back to '+escape(v.hospital)+'</a>';
  if(step==='/done'){
   let current=v;
   try{await check(token,null);current=await view(token)||v}catch{/* no success without a paid record */}
   if(current.paid)return page('<h1>Payment received</h1><p>'+escape(current.hospital)+': '+escape(description(current))+' — '+escape(naira(current.amountKobo))+'.</p>'+ (current.kind==='SETUP'?'<p>Your first monthly invoice will appear in the hospital banner.</p>':'<p>Your paid subscription period has been recorded. Access depends on the current hospital and subscription status.</p>')+(current.reviewRequired?reviewNote:'')+back);
   if(current.reviewRequired)return page('<h1>Payment requires review</h1>'+reviewNote+back,409);
   return page('<h1>Payment not confirmed yet</h1><p>Monnify has not confirmed this payment. If you completed it (for example by bank transfer), it is checked again automatically every minute — you can close this page.</p><a href="/pay/'+token+'">Return to payment</a>');
  }
  if(v.paid)return page('<h1>Already paid</h1><p>'+escape(v.hospital)+': '+escape(what)+' — '+escape(naira(v.amountKobo))+'.</p>'+(v.reviewRequired?reviewNote:'')+back);
  if(v.reviewRequired)return page('<h1>Payment requires review</h1>'+reviewNote+back,409);
  if(!v.payable)return page('<h1>This payment link has expired</h1><p>Sign in to Zakatech EMR and use the payment button in the banner for the current link.</p>'+back,410);
  if(step==='/checkout'){
   const g=gateway(token);
   if(!g)return page('<h1>Payments unavailable</h1><p>Please try again later.</p>',503);
   try{const r=await g.initialize(null,null,null);return new Response(null,{status:303,headers:{Location:r.checkoutUrl,'Cache-Control':'no-store'}});}
   catch(e){log.warn('Checkout start failed: '+(e?.message||e));return page('<h1>Could not start the payment</h1><p>Please try again in a few minutes.</p><a href="/pay/'+token+'">Back</a>',502)}
  }
  return page('<h1>Pay '+escape(naira(v.amountKobo))+'</h1><p><strong>'+escape(v.hospital)+'</strong><br>'+escape(what)+'</p><p>Test payments only (Monnify sandbox). Your plan switches on only after an exact payment is verified and recorded. If a payment is verified after the grace period, a fresh month starts at verification instead of the old due date.</p><a href="/pay/'+token+'/checkout" rel="nofollow">Pay with Monnify</a>'+back);
 }
 return {handle,scan,check,emailSetupLink};
}
module.exports={selfService};
