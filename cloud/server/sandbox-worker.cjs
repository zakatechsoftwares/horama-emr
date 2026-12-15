const crypto=require('node:crypto');
const {createMonnifySandbox}=require('./monnify-sandbox.cjs');
function worker(db,config,onPayment=null){
 const secret=config.secretKey.trim();
 let busy=false,last=0;
 async function scan(ref=null){
  if(busy)return;
  busy=true;
  try{
   const v2=process.env.CLOUD_SANDBOX_RECONCILIATION==="on";
   const rows=v2 ? await db.$queryRaw`SELECT cloud_core.horama_sbx_pending(${ref}::text) AS item` : await db.$queryRaw`SELECT cloud_core.sbx_pending(${ref}::text) AS item`;
   for(const {item} of rows){
    try{
     const gateway=createMonnifySandbox({...config,provisioning:{
      sandboxRead:async()=>item,
      sandboxVerified:async(_,h,i,r,t,a)=>{
       const [p]=v2 ? await db.$queryRaw`SELECT cloud_core.horama_sbx_paid(${h}::uuid,${i}::uuid,${r},${t},${a}::bigint) AS ok` : await db.$queryRaw`SELECT cloud_core.sbx_paid(${h}::uuid,${i}::uuid,${r},${t},${a}::bigint) AS ok`;
       if(p.ok)console.log('Sandbox test period activated');
       return {sandboxVerified:true,subscriptionActivated:false};
      }
     }});
     await gateway.verify(null,item.hospitalId,item.invoiceId);
    }catch{console.warn('Sandbox invoice requires retry or review')}
   }
  }catch{console.warn('Sandbox scan unavailable')}finally{busy=false}
 }
 function webhook(raw,sig){
  if(typeof sig!=='string'||!/^[a-f0-9]{128}$/i.test(sig)||!crypto.timingSafeEqual(Buffer.from(sig,'hex'),crypto.createHmac('sha512',secret).update(raw).digest()))return 401;
  let event;try{event=JSON.parse(raw.toString('utf8'))}catch{return 400}
  const ref=event?.eventData?.paymentReference;
  if(event?.eventType==='SUCCESSFUL_TRANSACTION'&&typeof ref==='string'&&/^ZC-SBX-[0-9a-f-]{36}$/.test(ref)&&Date.now()-last>3000){last=Date.now();void scan(ref)}
  else if(onPayment&&event?.eventType==='SUCCESSFUL_TRANSACTION'&&typeof ref==='string'&&/^ZC-PAY-[0-9a-f-]{36}$/.test(ref))void onPayment(ref);
  return 200;
 }
 return {scan,webhook};
}
module.exports={worker};
