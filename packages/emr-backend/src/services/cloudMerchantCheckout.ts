// Hosted checkout and independent reconciliation for FICTIONAL Cloud transactions only.
// The separate sandbox ledger must never be used as an invoice/wallet payment source.
export const onlineProviders = ["PAYSTACK", "FLUTTERWAVE", "MONNIFY"] as const;
export type OnlineProvider = typeof onlineProviders[number];
export const paymentPurposes = ["INVOICE", "FAMILY_DEPOSIT", "WALLET_DEPOSIT"] as const;
export type PaymentPurpose = typeof paymentPurposes[number];
export const isOnlineProvider = (value: unknown): value is OnlineProvider =>
  value === "PAYSTACK" && onlineProviders.some(p => p === value);
export const isPaymentPurpose = (value: unknown): value is PaymentPurpose =>
  typeof value === "string" && paymentPurposes.some(p => p === value);
export const sandboxReference = (id: string) => "ZAK-TEST-" + id;
export const isUuid = (x: unknown): x is string =>
  typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);

export function nairaToKobo(value: unknown): number | null {
  // Parse exact cents instead of using floating-point multiplication.
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function sandboxAmount(value: unknown) {
  if (typeof value !== "string") return null;
  const kobo = nairaToKobo(value);
  return kobo !== null && kobo >= 10000 && kobo <= 1000000 ? kobo : null;
}

export class SandboxCheckoutError extends Error {
  constructor() { super("Sandbox provider request could not be confirmed. Check the test connection and reconcile this reference before retrying."); }
}
const reject = (): never => { throw new SandboxCheckoutError(); };
function exactUrl(raw: unknown, hostname: string) {
  if(typeof raw !== "string" || raw.length > 2048) return reject();
  try {
    const u = new URL(raw);
    if(u.protocol !== "https:" || u.hostname !== hostname || u.port || u.username || u.password || u.hash) return reject();
    return u.toString();
  } catch { return reject(); }
}
export function sandboxCheckoutConfig(email = process.env.CLOUD_MERCHANT_TEST_EMAIL, redirect = process.env.CLOUD_MERCHANT_TEST_RETURN_URL) {
  // Only platform-configured fictional email and trusted HTTPS return page; no client-supplied contact or URL.
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !redirect) return null;
  try {
    const u = new URL(redirect);
    if(u.protocol !== "https:" || u.username || u.password || u.hash || u.search || u.port) return null;
    return {email, redirect:u.toString()};
  } catch { return null; }
}
type Config = NonNullable<ReturnType<typeof sandboxCheckoutConfig>>;
type Intent = {reference:string; amountKobo:number};
type Verification = {state:"PENDING"|"REVIEW"} | {state:"VERIFIED"; transactionId:string};
type Initialized = {url:string; transactionId:string|null};
const validId = (x:unknown):x is string|number =>
  (typeof x==="number" && Number.isSafeInteger(x) && x>0) ||
  (typeof x==="string" && /^[A-Za-z0-9_.|=-]{1,160}$/.test(x));

async function requestJson(request:typeof fetch,url:string,authorization:string,body?:unknown):Promise<any> {
  try {
    const response=await request(url,{method:body===undefined?"GET":"POST",headers:{Authorization:authorization,Accept:"application/json",...(body===undefined?{}:{"Content-Type":"application/json"})},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!response.ok) return reject();
    return await response.json();
  } catch { return reject(); }
}
function paystackCredential(envelope:string,auto:boolean) {
  try {
    const c=JSON.parse(envelope);
    if(typeof c.key!=="string"||!(auto ? /^sk_test_[a-zA-Z0-9]{32,128}$/ : /^rk_[A-Za-z0-9_.-]{9,509}$/).test(c.key)) return reject();
    // Automatic TEST pilot stores the key alone; older envelopes may still carry a reference, which is ignored.
    if(auto) return {key:c.key as string,proofReference:""};
    if(typeof c.proofReference!=="string"||!/^[A-Za-z0-9_.-]{1,128}$/.test(c.proofReference)) return reject();
    return c as {key:string;proofReference:string};
  }catch{return reject();}
}
async function paystackAuth(secret:string, request:typeof fetch,auto:boolean) {
  const c=paystackCredential(secret,auto);
  const authorization="Bearer "+c.key;
  // A sk_test_ key can only act in test mode; every verify, refund and settlement response still checks domain "test".
  if(auto) return authorization;
  // Restricted keys have no test/live prefix. Re-prove the test domain before every provider call.
  const proof=await requestJson(request,"https://api.paystack.co/transaction/verify/"+encodeURIComponent(c.proofReference),authorization);
  if(proof?.status!==true||proof.data?.domain!=="test"||proof.data.reference!==c.proofReference||
     proof.data.currency!=="NGN"||proof.data.status!=="success") return reject();
  return authorization;
}
function flutterwaveAuth(secret:string) {
  if(!/^FLWSECK_TEST-[A-Za-z0-9_.-]{1,498}$/.test(secret)) return reject();
  return "Bearer "+secret;
}
async function monnifyAuth(secret:string,request:typeof fetch) {
  try {
    const c=JSON.parse(secret);
    if(typeof c.apiKey!=="string"||!/^MK_TEST_[A-Za-z0-9_-]{4,248}$/.test(c.apiKey)||
       typeof c.secretKey!=="string"||!/^[A-Za-z0-9_./+=-]{8,256}$/.test(c.secretKey)||
       typeof c.contractCode!=="string"||!/^\d{6,20}$/.test(c.contractCode)) return reject();
    const auth=await requestJson(request,"https://sandbox.monnify.com/api/v1/auth/login","Basic "+Buffer.from(c.apiKey+":"+c.secretKey).toString("base64"),{});
    const token=auth?.responseBody?.accessToken;
    if(auth?.requestSuccessful!==true||auth.responseCode!=="0"||typeof token!=="string"||!token||token.length>8192||/\s/.test(token)) return reject();
    return {authorization:"Bearer "+token,contractCode:c.contractCode,apiKey:c.apiKey as string};
  }catch{return reject();}
}
function validateIntent(intent:Intent) {
  if(!intent.reference.startsWith("ZAK-TEST-")||!isUuid(intent.reference.slice(9))||
     !Number.isSafeInteger(intent.amountKobo)||intent.amountKobo<10000||intent.amountKobo>1000000) return reject();
}
export async function initializeSandboxCheckout(provider:OnlineProvider,secret:string,intent:Intent,config:Config,request:typeof fetch=fetch,auto=false):Promise<Initialized> {
  validateIntent(intent);
  if (!sandboxCheckoutConfig(config.email,config.redirect)) return reject();
  const {reference,amountKobo}=intent;
  if(provider==="PAYSTACK") {
    const authorization=await paystackAuth(secret,request,auto);
    const p=await requestJson(request,"https://api.paystack.co/transaction/initialize",authorization,
      {amount:String(amountKobo),currency:"NGN",email:config.email,reference,callback_url:config.redirect,channels:["card"]});
    if(p?.status!==true||p.data?.reference!==reference) return reject();
    return {url:exactUrl(p.data.authorization_url,"checkout.paystack.com"),transactionId:null};
  }
  if(provider==="FLUTTERWAVE"){
    const p=await requestJson(request,"https://api.flutterwave.com/v3/payments",flutterwaveAuth(secret),
      {amount:amountKobo/100,currency:"NGN",tx_ref:reference,redirect_url:config.redirect,customer:{email:config.email},payment_options:"card",
       customizations:{title:"Zakatech sandbox",description:"Fictional payment — not a patient payment"}});
    if(p?.status!=="success") return reject();
    return {url:exactUrl(p.data?.link,"checkout.flutterwave.com"),transactionId:null};
  }
  if(provider==="MONNIFY"){
    const c=await monnifyAuth(secret,request);
    const p=await requestJson(request,"https://sandbox.monnify.com/api/v1/merchant/transactions/init-transaction",c.authorization,
      {amount:amountKobo/100,currencyCode:"NGN",customerName:"Sandbox Tester",customerEmail:config.email,
       paymentReference:reference,paymentDescription:"Zakatech sandbox test — not a patient payment",contractCode:c.contractCode,
       redirectUrl:config.redirect,paymentMethods:["CARD"]});
    const d=p?.responseBody;
    if(p?.requestSuccessful!==true||p.responseCode!=="0"||d?.paymentReference!==reference||!validId(d.transactionReference)||
       d.apiKey!==c.apiKey) return reject();
    return {url:exactUrl(d.checkoutUrl,"sandbox.sdk.monnify.com"),transactionId:String(d.transactionReference)};
  }
  return reject();
}

export async function verifySandboxCheckout(provider:OnlineProvider,secret:string,intent:Intent,initializedTransactionId:string|null,request:typeof fetch=fetch,auto=false):Promise<Verification> {
  validateIntent(intent);
  const {reference,amountKobo}=intent;
  if(provider==="PAYSTACK"){
    const auth=await paystackAuth(secret,request,auto);
    const p=await requestJson(request,"https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),auth);
    const d=p?.data;
    if(p?.status!==true||d?.domain!=="test"||d.reference!==reference||d.currency!=="NGN") return {state:"REVIEW"};
    if(d.status!=="success") return {state:"PENDING"};
    if(!Number.isSafeInteger(d.amount)||d.amount!==amountKobo||!validId(d.id)) return {state:"REVIEW"};
    return {state:"VERIFIED",transactionId:String(d.id)};
  }
  if(provider==="FLUTTERWAVE"){
    const p=await requestJson(request,"https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref="+encodeURIComponent(reference),flutterwaveAuth(secret));
    const d=p?.data;
    if(p?.status!=="success"||d?.tx_ref!==reference||d.currency!=="NGN") return {state:"REVIEW"};
    if(d.status!=="successful") return {state:"PENDING"};
    if(nairaToKobo(d.amount)!==amountKobo||nairaToKobo(d.charged_amount)!==amountKobo||!validId(d.id)) return {state:"REVIEW"};
    return {state:"VERIFIED",transactionId:String(d.id)};
  }
  if(provider==="MONNIFY"){
    const c=await monnifyAuth(secret,request);
    const p=await requestJson(request,"https://sandbox.monnify.com/api/v2/merchant/transactions/query?paymentReference="+encodeURIComponent(reference),c.authorization);
    const d=p?.responseBody;
    if(p?.requestSuccessful!==true||p.responseCode!=="0"||d?.paymentReference!==reference||d.currencyCode!=="NGN") return {state:"REVIEW"};
    if(d.paymentStatus!=="PAID") return {state:"PENDING"};
    // Only accept the provider's own transaction ID saved during initialization with this contract.
    // A timeout during initialization is deliberately held for manual review, not guessed.
    if(!initializedTransactionId||d.transactionReference!==initializedTransactionId||
       nairaToKobo(d.amountPaid)!==amountKobo||nairaToKobo(d.totalPayable)!==amountKobo) return {state:"REVIEW"};
    return {state:"VERIFIED",transactionId:initializedTransactionId};
  }
  return reject();
}

// Read-only evidence. Never initiate transfers, refunds or disbursements.
export async function verifyPaystackRefund(secret:string,id:string,transaction:string,amount:number,request=fetch,auto=false){
  if(!/^[1-9][0-9]{0,29}$/.test(id)||!Number.isSafeInteger(amount)||amount<=0)return reject();
  const auth=await paystackAuth(secret,request,auto);
  const result=await requestJson(request,"https://api.paystack.co/refund/"+id,auth);
  const r=result?.data,original=r?.transaction?.id??r?.transaction;
  if(result?.status!==true||r?.domain!=="test"||r.status!=="processed"||r.currency!=="NGN"||
    !validId(r.id)||String(r.id)!==id||!validId(original)||String(original)!==transaction||r.amount!==amount)return reject();
  return true;
}

// Strict single-transaction report. Larger batches need their own allocation rules.
export async function paystackSettlement(secret:string,id:string,transaction:string,reference:string,gross:number,request=fetch,auto=false){
  if(!/^[1-9][0-9]{0,29}$/.test(id))return reject();
  const reports=await requestJson(request,"https://api.paystack.co/settlement?status=success&perPage=100",await paystackAuth(secret,request,auto));
  if(reports?.status!==true||!Array.isArray(reports.data))return reject();
  const matches=reports.data.filter((s:any)=>validId(s?.id)&&String(s.id)===id);
  const [s]=matches;
  if(matches.length!==1||s.domain!=="test"||s.status!=="success"||s.currency!=="NGN"||
    s.total_processed!==gross||s.total_processed_count!==1||!Number.isSafeInteger(s.total_fees)||s.total_fees<0||
    s.total_fees>gross||s.total_amount!==gross-s.total_fees)return reject();
  const result=await requestJson(request,"https://api.paystack.co/settlement/"+id+"/transactions",await paystackAuth(secret,request,auto));
  if(result?.status!==true||result.meta?.total!==1||!Array.isArray(result.data)||result.data.length!==1)return reject();
  const [t]=result.data;
  if(!validId(t?.id)||String(t.id)!==transaction||t.reference!==reference||t.currency!=="NGN"||
    t.domain!=="test"||t.status!=="success"||t.amount!==gross||t.fees!==s.total_fees)return reject();
  return {settlementId:id,grossKobo:gross,feeKobo:t.fees as number,netKobo:s.total_amount as number};
}
