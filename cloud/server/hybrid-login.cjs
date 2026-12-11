// Isolated server-only Keycloak OIDC adapter candidate. Do not expose before real realm validation.
// The broker owns password/reset/MFA and Google federation; the EMR owns memberships and sessions.
const jwt=require("jsonwebtoken");
const {randomBytes,createHash,createPublicKey,createPrivateKey,timingSafeEqual}=require("node:crypto");
const {CloudError}=require("./tenant-context.cjs");
const {EXCHANGE_AUDIENCE}=require("./authentication.cjs");
const random=()=>randomBytes(32).toString("base64url");
const digest=v=>createHash("sha256").update(v).digest();
const validToken=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v);
function safeEqual(a,b){return a.length===b.length&&timingSafeEqual(a,b);}
function httpsUrl(v){const u=new URL(v);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash)throw Error("Trusted HTTPS URL required");return u;}
function createHybridLogin({issuer,clientId,clientSecret,redirectUri,brokerPublicKey,brokerKeyId,bridgeIssuer,bridgePrivateKey,bridgeKeyId,operatorAcr,exchange,fetchImpl=fetch}){
 const broker=httpsUrl(issuer),redirect=httpsUrl(redirectUri);httpsUrl(bridgeIssuer);
 if(broker.href.replace(/\/$/,"")!==issuer||!broker.pathname.includes("/realms/")||issuer===bridgeIssuer||typeof clientId!=="string"||!clientId||clientId.length>128||typeof clientSecret!=="string"||clientSecret.length<32||typeof brokerKeyId!=="string"||!brokerKeyId||typeof bridgeKeyId!=="string"||!bridgeKeyId||typeof operatorAcr!=="string"||!operatorAcr||operatorAcr.length>128||typeof exchange?.exchange!=="function")throw Error("Explicit broker, client, bridge and assurance configuration required");
 const key=createPublicKey(brokerPublicKey),signingKey=createPrivateKey(bridgePrivateKey);
 if(key.asymmetricKeyType!=="rsa"||signingKey.asymmetricKeyType!=="rsa"||(key.asymmetricKeyDetails?.modulusLength??0)<2048||(signingKey.asymmetricKeyDetails?.modulusLength??0)<2048)throw Error("Distinct trusted RSA keys required");
 if(key.export({type:"spki",format:"pem"})===createPublicKey(signingKey).export({type:"spki",format:"pem"}))throw Error("Broker and bridge signing keys must differ");
 const pending=new Map(),lifetime=300000,limit=512;
 function invalid(){return new CloudError(401,"Login request rejected");}
 function start({kind,method,browserBinding,invitation=null}){
  if(!validToken(browserBinding)||!["TENANT","OPERATOR"].includes(kind)||!["GOOGLE","STAFF"].includes(method)||(kind==="OPERATOR"&&(method!=="GOOGLE"||invitation!==null))||(invitation!==null&&!validToken(invitation)))throw new CloudError(400,"Invalid login request");
  const now=Date.now();for(const [s,p] of pending)if(p.expires<=now)pending.delete(s);
  if(pending.size>=limit)throw new CloudError(429,"Login capacity reached");
  const state=random(),nonce=random(),verifier=random();
  pending.set(state,{kind,method,binding:digest(browserBinding),nonce,verifier,invitation,expires:now+lifetime});
  const u=new URL(issuer+"/protocol/openid-connect/auth");
  u.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect.href,response_type:"code",scope:"openid email",state,nonce,code_challenge:digest(verifier).toString("base64url"),code_challenge_method:"S256",prompt:"login",max_age:"300"}).toString();
  if(method==="GOOGLE")u.searchParams.set("kc_idp_hint","google");
  if(kind==="OPERATOR"){u.searchParams.set("acr_values",operatorAcr);u.searchParams.set("claims",JSON.stringify({id_token:{acr:{essential:true,values:[operatorAcr]}}}));}
  return {authorizationUrl:u.href,expiresIn:300};
 }
 async function complete({state,code,browserBinding}){
  if(!validToken(state)||!validToken(browserBinding)||typeof code!=="string"||!code||code.length>4096)throw invalid();
  const p=pending.get(state);
  if(!p||p.expires<=Date.now()||!safeEqual(p.binding,digest(browserBinding)))throw invalid();
  // Consume before network I/O, preventing races and authorization-code reuse.
  pending.delete(state);
  let claims;
  try{
   const response=await fetchImpl(issuer+"/protocol/openid-connect/token",{method:"POST",redirect:"error",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:new URLSearchParams({grant_type:"authorization_code",client_id:clientId,client_secret:clientSecret,redirect_uri:redirect.href,code,code_verifier:p.verifier}),signal:AbortSignal.timeout(10000)});
   if(!response.ok)throw Error("Exchange rejected");
   const reader=response.body.getReader();let size=0;const chunks=[];
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw Error("Oversized response");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
   const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   if(typeof payload.id_token!=="string"||payload.id_token.length>16384)throw Error("Missing ID token");
   const verified=jwt.verify(payload.id_token,key,{algorithms:["RS256"],issuer,audience:clientId,maxAge:"5m",clockTolerance:0,complete:true});
   claims=verified.payload;const now=Math.floor(Date.now()/1000);
   if(verified.header.kid!==brokerKeyId||!claims||claims.aud!==clientId||(claims.azp!==undefined&&claims.azp!==clientId)||claims.nonce!==p.nonce||typeof claims.sub!=="string"||!claims.sub.trim()||claims.sub.length>250||claims.email_verified!==true||typeof claims.email!=="string"||claims.email!==claims.email.toLowerCase().trim()||claims.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)||!Number.isInteger(claims.iat)||!Number.isInteger(claims.exp)||claims.iat>now||claims.exp<=claims.iat||!Number.isInteger(claims.auth_time)||claims.auth_time>now||now-claims.auth_time>300)throw Error("Invalid ID token");
   // This claim MUST be emitted by a reviewed broker authentication-flow mapper, not a user-editable profile attribute.
   if(claims.zakatech_login_method!==p.method)throw Error("Wrong login method");
   if(p.kind==="OPERATOR"&&(claims.acr!==operatorAcr||!Array.isArray(claims.amr)||!claims.amr.some(x=>x==="otp"||x==="hwk")))throw Error("Verified step-up required");
  }catch{throw invalid();}
  // No raw provider access or refresh tokens are retained. Never accept a client-supplied assertion or MFA flag.
  const assertion=jwt.sign({sub:claims.sub,email:claims.email,email_verified:true,jti:state,purpose:"zakatech-login-exchange",amr:p.kind==="OPERATOR"?["mfa"]:[]},signingKey,{algorithm:"RS256",keyid:bridgeKeyId,issuer:bridgeIssuer,audience:EXCHANGE_AUDIENCE,expiresIn:120});
  return exchange.exchange(assertion,p.kind,p.invitation);
 }
 return Object.freeze({start,complete});
}
module.exports={createHybridLogin};
