// Server-only NextAuth bridge. No platform-operator sessions are issued by this adapter.
const jwt=require("jsonwebtoken"),{createPrivateKey,createPublicKey,randomUUID,randomBytes,scrypt,timingSafeEqual}=require("node:crypto");
const {promisify}=require("node:util"),derive=promisify(scrypt);
const {EXCHANGE_AUDIENCE}=require("./authentication.cjs");
const {CloudError}=require("./tenant-context.cjs");
const hashPattern=/^scrypt:([0-9a-f]{64}):([0-9a-f]{64})$/;
const dummy="scrypt:"+randomBytes(32).toString("hex")+":"+randomBytes(32).toString("hex");
const params={N:32768,r:8,p:1,maxmem:64*1024*1024};
async function passwordHash(password){
 if(typeof password!=="string"||Buffer.byteLength(password)<12||Buffer.byteLength(password)>128)throw Error("Password length must be 12–128 bytes");
 const salt=randomBytes(32),hash=await derive(password,salt,32,params);
 return "scrypt:"+salt.toString("hex")+":"+hash.toString("hex");
}
async function passwordMatches(password,stored){
 const match=hashPattern.exec(stored||"");if(!match)return false;
 const result=await derive(password,Buffer.from(match[1],"hex"),32,params);
 return timingSafeEqual(result,Buffer.from(match[2],"hex"));
}
function createNextAuthBridge({db,exchange,issuer,privateKey,keyId}){
 const u=new URL(issuer);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||typeof keyId!=="string"||!keyId||keyId.length>128||typeof exchange?.exchange!=="function")throw Error("Trusted bridge configuration required");
 const key=createPrivateKey(privateKey);if(key.asymmetricKeyType!=="rsa"||(key.asymmetricKeyDetails?.modulusLength??0)<2048)throw Error("RSA bridge key required");
 async function issue(subject,email,method,invite=null){
  const a=jwt.sign({sub:subject,email,email_verified:true,jti:randomUUID(),purpose:"zakatech-login-exchange",amr:[]},key,{algorithm:"RS256",keyid:keyId,issuer,audience:EXCHANGE_AUDIENCE,expiresIn:120});
  const r=await exchange.exchange(a,"TENANT",invite);
  return {id:jwt.decode(r.accessToken).sub,cloudAccessToken:r.accessToken,cloudExpiresAt:jwt.decode(r.accessToken).exp,method};
 }
 function googleProfile(account,profile){
  if(account?.provider!=="google"||typeof profile?.sub!=="string"||!/^\d{1,128}$/.test(profile.sub)||account.providerAccountId!==profile.sub||profile.email_verified!==true||typeof profile.email!=="string"||profile.email!==profile.email.toLowerCase().trim()||profile.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email))return null;
  // Google is authoritative for Gmail and Workspace accounts only. Other emails need reviewed migration.
  if(!profile.email.endsWith("@gmail.com")&&!(typeof profile.hd==="string"&&profile.hd.toLowerCase()===profile.email.split("@")[1]))return null;
  return {subject:"google:"+profile.sub,email:profile.email};
 }
 let active=0;
 return Object.freeze({
  googleAllowed(account,profile){return !!googleProfile(account,profile);},
  async google(account,profile,invite=null){const p=googleProfile(account,profile);if(!p)throw new CloudError(401,"Google sign-in rejected");return issue(p.subject,p.email,"GOOGLE",invite);},
  async staff(credentials){
   const slug=typeof credentials?.hospital==="string"?credentials.hospital.trim().toLowerCase():"",login=typeof credentials?.staffId==="string"?credentials.staffId.trim().toLowerCase():"",password=credentials?.password;
   if(typeof password!=="string"||Buffer.byteLength(password)<1||Buffer.byteLength(password)>128||slug.length>63||login.length>80)return null;
   if(active>=4)return null;active++;
   try{
    const rows=await db.$queryRaw`SELECT cloud_core.staff_password_lookup(${slug},${login},${issuer}) AS result`,r=rows[0]?.result;
    if(r?.limited)return null;
    const valid=await passwordMatches(password,r?.passwordHash||dummy);
    if(!r||!valid)return null;
    return await issue(r.subject,r.email,"STAFF");
   }catch{return null;}finally{active--;}
  },
  logout(accessToken){return exchange.logout("Bearer "+accessToken,"TENANT");}
 });
}
module.exports={createNextAuthBridge,passwordHash};
