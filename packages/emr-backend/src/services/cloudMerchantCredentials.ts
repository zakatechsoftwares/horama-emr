import {readFileSync} from "node:fs";
import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const providers = ["PAYSTACK", "FLUTTERWAVE", "MONIEPOINT_POS", "MONNIFY"] as const;
export type MerchantProvider = typeof providers[number];
// No provider supplies durable, independently verified collection-only scopes.
export const collectionPolicy:Record<MerchantProvider,"SANDBOX_ONLY">={
  PAYSTACK:"SANDBOX_ONLY", FLUTTERWAVE:"SANDBOX_ONLY", MONNIFY:"SANDBOX_ONLY", MONIEPOINT_POS:"SANDBOX_ONLY"
};
export function permitsMerchantUse(provider:MerchantProvider,environment:unknown){
  return provider==="PAYSTACK"&&collectionPolicy[provider]==="SANDBOX_ONLY"&&environment==="SANDBOX";
}
export function isMerchantProvider(value: unknown): value is MerchantProvider {
  return value === "PAYSTACK" && providers.includes(value as MerchantProvider);
}

// Secret-manager mounts contain active first, followed by decrypt-only keys.
type Purpose="credential"|"webhook"|"factor";
const kid=(key:Buffer)=>createHash("sha256").update(key).digest("hex").slice(0,24);
function ring(factor:boolean){
  const path=process.env[factor?"CLOUD_FACTOR_KEY_FILE":"CLOUD_MERCHANT_KEY_FILE"];
  const values:unknown=path?JSON.parse(readFileSync(path,"utf8")):
    (factor?process.env.CLOUD_MERCHANT_FACTOR_KEY:process.env.CLOUD_MERCHANT_ENCRYPTION_KEY)?
      [factor?process.env.CLOUD_MERCHANT_FACTOR_KEY:process.env.CLOUD_MERCHANT_ENCRYPTION_KEY]:[];
  if(!Array.isArray(values)||values.some(v=>typeof v!=="string"||!/^[a-f0-9]{64}$/i.test(v)))throw Error("Invalid key mount");
  return values.map(v=>Buffer.from(v,"hex"));
}
export function merchantEncryptionKey(value?:string):Buffer|null{
  if(value!==undefined)return /^[a-f0-9]{64}$/i.test(value)?Buffer.from(value,"hex"):null;
  try{return ring(false)[0]??null;}catch{return null;}
}
export function factorKey(){
  const factors=ring(true),credentials=ring(false);
  if(!factors.length||!credentials.length||factors.some(f=>credentials.some(c=>c.equals(f))))throw Error("Separate factor keys required");
  return factors[0];
}
function context(id:string,hospital:string,subject:string,purpose:Purpose){
  return Buffer.from(JSON.stringify(["zakatech:merchant:v2",id,hospital,subject,"sandbox",purpose]));
}
export function encryptMerchantSecret(key:Buffer,hospital:string,subject:string,value:string,purpose:Purpose="credential"){
  const id=kid(key),iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(context(id,hospital,subject,purpose));
  const data=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]);
  return ["v2",id,iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),data.toString("base64url")].join(".");
}
export function decryptMerchantSecret(key:Buffer,hospital:string,subject:string,envelope:string,purpose:Purpose="credential"){
  const parts=envelope.split("."),version=parts.shift();
  const legacy=version==="v1"&&purpose!=="factor";
  const id=legacy?process.env.CLOUD_MERCHANT_LEGACY_ID:parts.shift();
  const [iv,tag,data]=parts;
  if((!legacy&&version!=="v2")||!id||parts.length!==3||iv.length!==16||tag.length!==22||!data||
     parts.some(v=>Buffer.from(v,"base64url").toString("base64url")!==v))throw Error("Invalid envelope");
  const keys=ring(purpose==="factor");
  const selected=kid(key)===id?key:keys[0]?.equals(key)&&keys.find(k=>kid(k)===id);
  if(!selected)throw Error("Unknown key");
  const decipher=createDecipheriv("aes-256-gcm",selected,Buffer.from(iv,"base64url"));
  decipher.setAAD(legacy?Buffer.from(`zakatech:merchant:v1:${hospital}:${subject}:sandbox${purpose==="webhook"?":webhook":""}`):context(id,hospital,subject,purpose));
  decipher.setAuthTag(Buffer.from(tag,"base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data,"base64url")),decipher.final()]).toString("utf8");
}

export class MerchantConnectionError extends Error {}
function reject(reason?:string): never { if(reason)throw new MerchantConnectionError(reason); throw new MerchantConnectionError("Sandbox connection could not be verified. Check the test credentials, permissions and reference with your provider."); }
type MonnifyCredentials = {apiKey: string; secretKey: string; contractCode: string};
function monnifyCredentials(value: unknown): MonnifyCredentials {
  if (typeof value !== "object" || !value || Array.isArray(value)) reject();
  const {apiKey,secretKey,contractCode}=value as Record<string,unknown>;
  // The sandbox API key is distinct from the live key. No caller can choose the API origin.
  if (typeof apiKey!=="string" || !/^MK_TEST_[A-Za-z0-9_-]{4,248}$/.test(apiKey) ||
      typeof secretKey!=="string" || !/^[A-Za-z0-9_./+=-]{8,256}$/.test(secretKey) ||
      typeof contractCode!=="string" || !/^\d{6,20}$/.test(contractCode)) reject();
  return {apiKey,secretKey,contractCode};
}
export function serializeMerchantCredential(provider: MerchantProvider, value: unknown, ref: unknown, auto=false): string {
  if(provider==="MONNIFY") return JSON.stringify(monnifyCredentials(value));
  const checked=validateCredential(provider,value,ref,auto);
  // Automatic TEST pilot: the sk_test_ prefix already limits the key to test mode, so only the key is stored.
  if(provider==="PAYSTACK") return JSON.stringify(auto?{key:checked.credential}:{key:checked.credential,proofReference:checked.reference});
  return checked.credential;
}
async function proveMonnifySandbox(credential: unknown, reference: unknown, request: typeof fetch) {
  const {apiKey,secretKey}=monnifyCredentials(credential);
  if(typeof reference!=="string"||!/^[A-Za-z0-9_.-]{1,128}$/.test(reference)) reject();
  const origin="https://sandbox.monnify.com";
  try {
    const auth=await request(origin+"/api/v1/auth/login",{
      method:"POST",headers:{Authorization:"Basic "+Buffer.from(apiKey+":"+secretKey).toString("base64"),"Content-Type":"application/json",Accept:"application/json"},
      redirect:"error",signal:AbortSignal.timeout(10000)
    });
    if(!auth.ok) reject();
    const login:any=await auth.json();
    const token=login?.responseBody?.accessToken;
    if(login?.requestSuccessful!==true||login?.responseCode!=="0"||typeof token!=="string"||!token||token.length>8192||/\s/.test(token)) reject();
    const response=await request(origin+"/api/v2/merchant/transactions/query?paymentReference="+encodeURIComponent(reference),{
      method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)
    });
    if(!response.ok) reject();
    const payload:any=await response.json();
    const tx=payload?.responseBody;
    if(payload?.requestSuccessful!==true||payload?.responseCode!=="0"||tx?.paymentReference!==reference||tx.paymentStatus!=="PAID"||tx.currencyCode!=="NGN") reject();
    // The read-only proof checks the merchant's sandbox credentials and transaction.
    // The contract code is stored but its association needs sandbox checkout validation later.
    return {verified:true as const,environment:"SANDBOX" as const};
  }catch{reject();}
}
/** Plain reasons for a Paystack TEST key that cannot be right. Never echoes the key. */
export function paystackKeyShape(credential:unknown){
  if(typeof credential!=="string"||!credential)reject("Enter the Paystack Test Secret Key.");
  if(/\s/.test(credential))reject("The key contains a space or line break. Copy it again without extra spaces.");
  if(credential.startsWith("pk_"))reject("That is the Public Key. Use the Test Secret Key, which starts with sk_test_.");
  if(credential.startsWith("sk_live_"))reject("That is a Live Secret Key. Only the Test Secret Key (sk_test_…) is allowed here.");
  if(!credential.startsWith("sk_test_"))reject("This is not a Paystack Test Secret Key. It should start with sk_test_.");
  if(!/^sk_test_[a-zA-Z0-9]{32,128}$/.test(credential))reject("The key looks incomplete. Copy the whole Test Secret Key from Paystack again.");
}
export function validateCredential(provider: MerchantProvider, credential: unknown, reference: unknown, auto=false): {credential: string; reference: string} {
  if (provider === "PAYSTACK" && auto) paystackKeyShape(credential);
  if (typeof credential !== "string" || credential.length > 512 || credential.length < 12 || !/^[A-Za-z0-9_\-.]+$/.test(credential)) reject();
  if (provider === "PAYSTACK" && !(auto
    ? /^sk_test_[a-zA-Z0-9]{32,128}$/.test(credential) : credential.startsWith("rk_"))) reject();
  if (provider === "PAYSTACK" && auto) return { credential, reference: "" };
  // Flutterwave V3 test keys only: never accept a live secret key.
  if (provider === "FLUTTERWAVE" && !credential.startsWith("FLWSECK_TEST-")) reject();
  if (provider === "MONIEPOINT_POS") return { credential, reference: "" };
  if (typeof reference !== "string" || !/^[A-Za-z0-9_.-]{1,128}$/.test(reference)) reject();
  return {credential, reference};
}

// Sandbox authentication and read-only transaction proof; fixed provider hosts, no redirects or PII returned.
// Real collection, settlement, payout, refund and webhook endpoints are intentionally absent.
export async function proveSandboxConnection(provider: MerchantProvider, credential: unknown, ref: unknown, request: typeof fetch = fetch, auto=false) {
  if(provider==="MONNIFY") return proveMonnifySandbox(credential,ref,request);
  const {credential: token, reference} = validateCredential(provider, credential, ref,auto);
  const keyOnly = provider === "PAYSTACK" && auto;
  const url = keyOnly
    ? "https://api.paystack.co/transaction?perPage=1"
    : provider === "PAYSTACK"
    ? "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference)
    : provider === "FLUTTERWAVE"
    ? "https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=" + encodeURIComponent(reference)
    : "https://api.pos.moniepoint.com/v1/introspect";
  let payload: any;
  try {
    const response = await request(url, {method: "GET", headers: {Authorization: "Bearer " + token, Accept: "application/json"}, redirect: "error", signal: AbortSignal.timeout(10000)});
    if (!response.ok) {
      if (keyOnly && (response.status === 401 || response.status === 403)) reject("Paystack did not accept this key. Check that you copied the current Test Secret Key from Settings → API Keys & Webhooks.");
      if (keyOnly) reject("Paystack returned an error (" + response.status + "). Try again in a few minutes.");
      reject();
    }
    payload = await response.json();
  } catch (e) {
    if (e instanceof MerchantConnectionError) throw e;
    if (keyOnly) reject("Could not reach Paystack. Try again in a few minutes.");
    reject();
  }
  if (keyOnly) {
    // Read-only check that the TEST key is accepted; any transaction listed must be from test mode.
    if (payload?.status !== true || !Array.isArray(payload?.data)) reject("Paystack gave an unexpected answer. Try again in a few minutes.");
    if (payload.data.some((t: any) => t?.domain !== "test")) reject("This key lists live transactions. Use a Paystack Test Secret Key.");
  } else if (provider === "PAYSTACK") {
    // The reference must previously have been created using the hospital's own TEST dashboard.
    if (payload?.status !== true || payload?.data?.domain !== "test" || payload.data.reference !== reference || payload.data.status !== "success" || payload.data.currency !== "NGN") reject();
  } else if (provider === "FLUTTERWAVE") {
    if (payload?.status !== "success" || payload?.data?.tx_ref !== reference || payload.data.status !== "successful" || payload.data.currency !== "NGN") reject();
  } else {
    const allowed = new Set(["transaction:read"]);
    if (payload?.environment !== "SANDBOX" || payload.authMethod !== "API_KEY" || !Array.isArray(payload.scopes) ||
        !payload.scopes.includes("transaction:read") || payload.scopes.some((x: unknown) => typeof x !== "string" || !allowed.has(x)) ||
        !Array.isArray(payload.businesses) || payload.businesses.length !== 1 || !payload.businesses[0]?.id || !payload.businesses[0]?.businessName) reject();
  }
  return { verified: true as const, environment: "SANDBOX" as const };
}

