// Cloud operator process only. No commercial or clinical mutations.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slugPattern=/^[a-z0-9][a-z0-9-]{1,62}$/;
const emailPattern=/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
const kinds=Object.freeze({
 DUE_7:'Renewal due within 7 days',
 DUE_3:'Renewal due within 3 days',
 DUE_NOW:'Your monthly subscription payment is due',
 GRACE_END_SOON:'Your renewal grace period ends within 24 hours',
 PAST_GRACE:'Your renewal grace period has ended',
 SUSPENDED:'Hospital access has been suspended',
 RENEWED:'Monthly subscription payment recorded'
});
const wat=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})+' WAT';
function configuration(env){
 if(env.CLOUD_RENEWAL_EMAIL_MODE!=='send')return 'off';
 return env.RESEND_API_KEY&&String(env.CLOUD_RENEWAL_FROM||env.CLOUD_INVITE_FROM||'').trim()?'ready':'unconfigured';
}
function message(item,signInOrigin){
 if(!item||!UUID.test(item.id)||!slugPattern.test(item.slug)||!emailPattern.test(item.recipient)||item.recipient.length>254||!Object.hasOwn(kinds,item.kind))throw Error('Invalid renewal message');
 const base=new URL(signInOrigin);
 if(base.protocol!=='https:'||base.origin!==signInOrigin)throw Error('Invalid sign-in origin');
 const link=base.origin+'/h/'+item.slug;
 const validDate=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
 if(item.kind!=='SUSPENDED'&&!validDate(item.dueAt))throw Error('Invalid subscription date');
 let detail;
 switch(item.kind){
  case 'SUSPENDED':
   detail='Your hospital access has been suspended by the platform operator. Please contact Zakatech to discuss reinstatement. Clinical information and billing records have not been deleted.';break;
  case 'RENEWED':
   detail='Your monthly subscription payment has been recorded. The current paid period ends '+wat(item.dueAt)+'. Check your subscription and receipts in your administrator account.';break;
  default:{
   const grace=new Date(Date.parse(item.dueAt)+7*86400000).toISOString();
   detail='Your monthly subscription payment date is '+wat(item.dueAt)+'. The seven-day grace period ends '+wat(grace)+'.';
   if(validDate(item.courtesyUntil)&&Date.parse(item.courtesyUntil)>Date.parse(item.dueAt))detail+=' An approved complimentary extension may permit full access until '+wat(item.courtesyUntil)+'. It does not settle your invoice or change your payment date.';
   detail+=' Without a valid subscription or complimentary entitlement, staff can view and print records but cannot create or change them.';
   if(item.kind==='PAST_GRACE')detail+=' If you renew after the grace period, a fresh paid month starts on verified reactivation; inactive time is not charged.';
   detail+=' Sign in as your hospital administrator and use the current in-app payment link. If you already paid, check your account before making another payment.';break;
  }
 }
 return {to:[item.recipient],subject:'Zakatech EMR Cloud · '+kinds[item.kind],text:'Hospital: '+item.slug+'\n\n'+detail+'\n\nHospital sign-in: '+link+'\n\nThis is a subscription notification from Zakatech EMR Cloud staging. Only use the payment link inside your signed-in account.'};
}
function worker(db,{env=process.env,signInOrigin,send=fetch,log=console}){
 let busy=false;
 async function scan(){
  if(busy||configuration(env)!=='ready')return;
  busy=true;
  try{
   // During code-first deploy, absence of the explicit migration must not affect the existing operator.
   const [ready]=await db.$queryRaw`SELECT to_regprocedure('cloud_core.horama_reminder_claim()') IS NOT NULL AS ready`;
   if(!ready?.ready)return;
   for(let n=0;n<20;n++){
    const [claim]=await db.$queryRaw`SELECT cloud_core.horama_reminder_claim() AS item`;
    const item=claim?.item;
    if(!item)break;
    let state='FAILED',payload;
    try{payload=message(item,signInOrigin)}catch{log.warn('Renewal reminder payload rejected')}
    if(payload){
     // No raw response, email address, token, payment reference, or patient data in logs.
     // Never retry an ambiguous attempt: the provider may have accepted it.
     try{
      const r=await send('https://api.resend.com/emails',{
       method:'POST',signal:AbortSignal.timeout(8000),
       headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'cloud-renewal-'+item.id},
       body:JSON.stringify({from:env.CLOUD_RENEWAL_FROM||env.CLOUD_INVITE_FROM,...payload})
      });
      state=r.ok?'ACCEPTED':r.status>=400&&r.status<500&&r.status!==408?'FAILED':'UNKNOWN';
     }catch{state='UNKNOWN'}
    }
    const [result]=await db.$queryRaw`SELECT cloud_core.horama_reminder_finish(${item.id}::uuid,${state}) AS ok`;
    if(!result?.ok)log.warn('Renewal reminder result requires review');
   }
  }catch{log.warn('Renewal reminder check unavailable; retrying schedule without replaying claimed notices')}
  finally{busy=false}
 }
 return {scan};
}
module.exports={worker,configuration,message,kinds};
