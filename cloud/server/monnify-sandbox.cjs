// Monnify sandbox ONLY. No live endpoint, webhook, card data or commercial receipt mutation.
const {CloudError}=require("./tenant-context.cjs");
const HOST="https://sandbox.monnify.com";
function kobo(v){
 const s=typeof v==="number"&&Number.isFinite(v)?String(v):v;
 if(typeof s!=="string"||!/^\d{1,10}(\.\d{1,2})?$/.test(s))throw new CloudError(502,"Invalid provider amount");
 const [whole,fraction=""]=s.split(".");return (BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"))).toString();
}
function createMonnifySandbox({apiKey,secretKey,contractCode,redirectUrl,provisioning,fetchImpl=fetch}){
 secretKey=typeof secretKey==="string"?secretKey.trim():"";
 const redirect=new URL(redirectUrl);
 if(!/^MK_TEST_[A-Za-z0-9_-]{4,100}$/.test(apiKey||"")||!/^(?!.*LIVE)[!-~]{12,256}$/i.test(secretKey)||secretKey===apiKey||secretKey.includes("${{")||!/^\d{1,30}$/.test(contractCode||"")||redirect.protocol!=="https:"||redirect.username||redirect.password||redirect.hash||redirect.search||!provisioning)throw Error("Explicit sandbox merchant configuration required");
 async function call(path,options){
  try{
   const r=await fetchImpl(HOST+path,{...options,redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!r.ok||!r.body)throw Error("Provider HTTP failure");
   const reader=r.body.getReader();let bytes=0;const chunks=[];
   try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>131072)throw Error("Oversized response");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
   const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   if(body.requestSuccessful!==true||String(body.responseCode)!=="0"||!body.responseBody||typeof body.responseBody!=="object")throw Error("Provider rejected request");
   return body.responseBody;
  }catch{throw new CloudError(502,"Monnify sandbox request failed; reconciliation may be required");}
 }
 async function auth(){
  const r=await call("/api/v1/auth/login",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(apiKey+":"+secretKey).toString("base64"),"Content-Type":"application/json"}});
  if(typeof r.accessToken!=="string"||!r.accessToken||r.accessToken.length>8192||/\s/.test(r.accessToken))throw new CloudError(502,"Invalid provider token");
  return {Authorization:"Bearer "+r.accessToken,"Content-Type":"application/json"};
 }
 function ngn(body){return (body.currencyCode??body.currency)==="NGN"&&[body.currencyCode,body.currency].every(v=>v===undefined||v==="NGN");}
 function checkoutUrl(v){
  try{const u=new URL(v);if(u.origin!=="https://sandbox.sdk.monnify.com"||u.username||u.password||!u.pathname.startsWith("/checkout/")||u.hash||v.length>2048)throw Error();return u.href;}catch{throw new CloudError(502,"Invalid sandbox checkout URL");}
 }
 function transaction(v){if(typeof v!=="string"||!/^MNFY\|[A-Za-z0-9|_-]{1,220}$/.test(v))throw new CloudError(502,"Invalid transaction reference");return v;}
 return Object.freeze({
  async initialize(header,hospital,invoice){
   const intent=await provisioning.sandboxPrepare(header,hospital,invoice);
   if(!intent.newIntent){
    if(!intent.checkoutUrl)throw new CloudError(409,"Existing sandbox intent requires reconciliation or has expired");
    return {...intent,checkoutUrl:checkoutUrl(intent.checkoutUrl)};
   }
   const amount=Number(intent.amountKobo)/100;
   if(!Number.isFinite(amount)||amount<=0||kobo(amount)!==intent.amountKobo)throw new CloudError(400,"Invalid invoice amount");
   const headers=await auth();
   const body=await call("/api/v1/merchant/transactions/init-transaction",{method:"POST",headers,body:JSON.stringify({amount,customerName:"Fictional Zakatech sandbox hospital",customerEmail:"sandbox-test@example.invalid",paymentReference:intent.reference,paymentDescription:"Zakatech EMR Cloud sandbox subscription",currencyCode:"NGN",contractCode,redirectUrl:redirect.href,paymentMethods:["CARD","ACCOUNT_TRANSFER"]})});
   if(body.paymentReference!==intent.reference||(body.amount!==undefined&&kobo(body.amount)!==intent.amountKobo)||((body.currencyCode!==undefined||body.currency!==undefined)&&!ngn(body)))throw new CloudError(502,"Provider initialization mismatch");
   return provisioning.sandboxConfirm(header,hospital,invoice,intent.reference,transaction(body.transactionReference),checkoutUrl(body.checkoutUrl));
  },
  async verify(header,hospital,invoice){
   const intent=await provisioning.sandboxRead(header,hospital,invoice),headers=await auth();
   const body=await call("/api/v2/merchant/transactions/query?transactionReference="+encodeURIComponent(intent.transactionReference),{method:"GET",headers});
   if(body.paymentReference!==intent.reference||body.transactionReference!==intent.transactionReference||!ngn(body))throw new CloudError(409,"Provider transaction identity or currency mismatch");
   if(body.paymentStatus!=="PAID")return {invoiceId:invoice,sandboxVerified:false,subscriptionActivated:false,reviewRequired:true};
   if(kobo(body.amountPaid)!==intent.amountKobo||kobo(body.totalPayable)!==intent.amountKobo)throw new CloudError(409,"Exact invoice amount not received");
   return provisioning.sandboxVerified(header,hospital,invoice,intent.reference,intent.transactionReference,intent.amountKobo);
  }
 });
}
module.exports={createMonnifySandbox,kobo};
