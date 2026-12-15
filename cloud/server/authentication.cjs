// Isolated token-exchange service. Input is a dedicated one-use assertion from a trusted provider adapter,
// NOT a generic ID/access token. No public login endpoint or password storage.
const jwt=require("jsonwebtoken"),{createPublicKey,createHash}=require("node:crypto");
const {CloudError,ISSUER:TI,AUDIENCE:TA}=require("./tenant-context.cjs");
const {ISSUER:PI,AUDIENCE:PA}=require("./provisioning.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXCHANGE_AUDIENCE="zakatech-cloud-login-exchange";
function createAuthentication(db,{issuer,publicKey,keyId,tenantSecret,operatorSecret}){
 const url=new URL(issuer);
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||issuer.length>250||typeof keyId!=="string"||!keyId||keyId.length>128||typeof tenantSecret!=="string"||typeof operatorSecret!=="string"||tenantSecret===operatorSecret||Buffer.byteLength(tenantSecret)<32||Buffer.byteLength(operatorSecret)<32)throw Error("Explicit trusted issuer and distinct strong secrets required");
 const key=createPublicKey(publicKey);if(key.asymmetricKeyType!=="rsa"||(key.asymmetricKeyDetails?.modulusLength??0)<2048)throw Error("Trusted RSA verification key required");
 const scope=kind=>kind==="TENANT"?{secret:tenantSecret,iss:TI,aud:TA,seconds:900}:kind==="OPERATOR"?{secret:operatorSecret,iss:PI,aud:PA,seconds:300}:null;
 function verifyAssertion(token,kind){
  try{
   if(typeof token!=="string"||token.length>8192||!scope(kind))throw Error("invalid token");
   const v=jwt.verify(token,key,{algorithms:["RS256"],issuer,audience:EXCHANGE_AUDIENCE,maxAge:"5m",clockTolerance:0,complete:true}),p=v.payload,now=Math.floor(Date.now()/1000);
   if(v.header.kid!==keyId||typeof p!=="object"||p.aud!==EXCHANGE_AUDIENCE||typeof p.sub!=="string"||!p.sub.trim()||p.sub.length>250||typeof p.jti!=="string"||!p.jti.trim()||p.jti.length>250||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.iat>now||p.exp<=p.iat||p.exp-p.iat>300||p.email_verified!==true||typeof p.email!=="string"||p.email!==p.email.toLowerCase().trim()||p.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||p.purpose!=="zakatech-login-exchange")throw Error("invalid claims");
   const mfa=Array.isArray(p.amr)&&p.amr.includes("mfa");if(kind==="OPERATOR"&&!mfa)throw Error("MFA required");
   return {...p,mfa};
  }catch{throw new CloudError(401,"Authentication assertion rejected");}
 }
 async function run(fn){try{return (await fn())[0].result;}catch(e){if(e instanceof CloudError)throw e;const status=({"28000":401,"23505":409,"42501":403,"22023":400})[String(e.meta?.code||"")];if(status)throw new CloudError(status,"Authentication request rejected");throw new CloudError(500,"Authentication failed");}}
 return Object.freeze({
  async exchange(assertion,kind,invite=null){const p=verifyAssertion(assertion,kind),s=scope(kind);let hash=null;
   if(invite!==null){if(kind!=="TENANT"||typeof invite!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(invite))throw new CloudError(401,"Invitation rejected");hash=createHash("sha256").update(invite).digest("hex");}
   const r=await run(()=>db.$queryRaw`SELECT cloud_core.exchange_verified_assertion(${issuer},${p.sub},${p.email},${p.jti},${kind},${p.mfa}::boolean,${hash}::text) AS result`);
   const expires=Math.floor(Date.parse(r.expiresAt)/1000),iat=Math.floor(Date.now()/1000),ttl=Math.min(s.seconds,expires-iat);if(!UUID.test(r.principalId)||!UUID.test(r.sessionId)||ttl<=0)throw new CloudError(500,"Session issuance failed");
   return {accessToken:jwt.sign({sub:r.principalId,jti:r.sessionId,iat},s.secret,{algorithm:"HS256",issuer:s.iss,audience:s.aud,expiresIn:ttl}),expiresIn:ttl,kind};
  },
  async logout(header,kind){const s=scope(kind);let p;
   try{if(!s||typeof header!=="string"||!header.startsWith("Bearer ")||header.length>8192)throw Error("invalid token");p=jwt.verify(header.slice(7),s.secret,{algorithms:["HS256"],issuer:s.iss,audience:s.aud,maxAge:s.seconds,clockTolerance:0});if(!UUID.test(p.sub||"")||!UUID.test(p.jti||"")||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.iat>Math.floor(Date.now()/1000)||p.exp<=p.iat||p.exp-p.iat>s.seconds)throw Error("invalid token");}catch{throw new CloudError(401,"Invalid session");}
   return run(()=>db.$queryRaw`SELECT cloud_core.revoke_authenticated_session(${kind},${p.sub}::uuid,${p.jti}::uuid) AS result`);
  }
 });
}
module.exports={createAuthentication,EXCHANGE_AUDIENCE};
