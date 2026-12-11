const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("@prisma/client");
const {createProvisioning,ISSUER,AUDIENCE}=require("../server/provisioning.cjs");
const {ISSUER:TI,AUDIENCE:TA}=require("../server/tenant-context.cjs");
const u=new URL(process.env.CLOUD_CI_PROVISION_URL||""),r=new URL(process.env.CLOUD_CI_RUNTIME_URL||""),c=new URL(process.env.CLOUD_CI_CONTROL_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||[u,r,c].some(x=>x.hostname!=="127.0.0.1"||x.port!=="5432"||x.pathname!=="/zakatech_cloud_ci")||u.username!=="zak_ci_provision"||r.username!=="zak_ci_runtime"||c.username!=="zak_ci_control")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:u.toString()}),runtime=new PrismaClient({datasourceUrl:r.toString()}),control=new PrismaClient({datasourceUrl:c.toString()});
const secret=randomBytes(48).toString("hex"),tenantSecret=randomBytes(48).toString("hex"),app=createProvisioning(db,{secret,tenantSecret});
const op=n=>"60000000-0000-4000-8000-00000000000"+n,sess=n=>"61000000-0000-4000-8000-00000000000"+n;
function token(n,s=n,key=secret,issuer=ISSUER,audience=AUDIENCE){return "Bearer "+jwt.sign({sub:op(n),jti:sess(s)},key,{algorithm:"HS256",issuer,audience,expiresIn:240});}
const denied=e=>e.code==="P2010"&&String(e.meta?.code)==="42501";
const {createTenantContext}=require("../server/tenant-context.cjs"),tenant=createTenantContext(runtime,{secret:tenantSecret});
const identity=n=>"20000000-0000-4000-8000-000000000"+n,tsession=n=>"30000000-0000-4000-8000-000000000"+n;
function tenantAuth(h,n){return {hospitalId:h,authorization:"Bearer "+jwt.sign({sub:identity(n),jti:tsession(n)},tenantSecret,{algorithm:"HS256",issuer:TI,audience:TA,expiresIn:240})};}
const {generateKeyPairSync}=require("node:crypto");
const {createAuthentication,EXCHANGE_AUDIENCE}=require("../server/authentication.cjs");
const aurl=new URL(process.env.CLOUD_CI_AUTH_URL||"");
if(aurl.hostname!=="127.0.0.1"||aurl.port!=="5432"||aurl.pathname!=="/zakatech_cloud_ci"||aurl.username!=="zak_ci_auth")throw Error("Disposable auth CI only");
const adb=new PrismaClient({datasourceUrl:aurl.toString()});
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const issuer="https://identity.example.invalid",keyId="synthetic-rsa",auth=createAuthentication(adb,{issuer,publicKey:publicKey.export({type:"spki",format:"pem"}),keyId,tenantSecret,operatorSecret:secret});
function assertion(subject,email,extra={}){return jwt.sign({sub:subject,email,email_verified:true,jti:randomUUID(),purpose:"zakatech-login-exchange",amr:["pwd"],...extra},privateKey,{algorithm:"RS256",keyid:keyId,issuer,audience:EXCHANGE_AUDIENCE,expiresIn:240});}
const {createHybridLogin}=require("../server/hybrid-login.cjs");
const brokerKeys=generateKeyPairSync("rsa",{modulusLength:2048});
const brokerIssuer="https://broker.example.invalid/realms/zakatech",clientId="synthetic-client",binding=randomBytes(32).toString("base64url");
let tokenClaims={},calls=0,challenge,nonce,authCode="fictional-code";
function startFor(kind="TENANT",method="STAFF"){
 const v=hybrid.start({kind,method,browserBinding:binding});const u=new URL(v.authorizationUrl);
 challenge=u.searchParams.get("code_challenge");nonce=u.searchParams.get("nonce");
 assert.equal(u.searchParams.get("code_challenge_method"),"S256");assert.equal(u.searchParams.get("response_type"),"code");
 assert.equal(u.searchParams.get("kc_idp_hint"),method==="GOOGLE"?"google":null);
 return u.searchParams.get("state");
}
const hybrid=createHybridLogin({issuer:brokerIssuer,clientId,clientSecret:randomBytes(32).toString("hex"),redirectUri:"https://staging.example.invalid/auth/callback",brokerPublicKey:brokerKeys.publicKey.export({type:"spki",format:"pem"}),brokerKeyId:"synthetic-broker",bridgeIssuer:issuer,bridgePrivateKey:privateKey.export({type:"pkcs8",format:"pem"}),bridgeKeyId:keyId,operatorAcr:"zakatech-step-up",exchange:auth,fetchImpl:async(url,options)=>{
 calls++;assert.equal(url,brokerIssuer+"/protocol/openid-connect/token");assert.equal(options.redirect,"error");
 assert.equal(options.body.get("code"),authCode);assert.equal(require("node:crypto").createHash("sha256").update(options.body.get("code_verifier")).digest("base64url"),challenge);
 const id=jwt.sign({sub:"synthetic-user-177",email:"auth-test@example.invalid",email_verified:true,nonce,auth_time:Math.floor(Date.now()/1000),zakatech_login_method:"STAFF",...tokenClaims},brokerKeys.privateKey,{algorithm:"RS256",keyid:"synthetic-broker",issuer:brokerIssuer,audience:clientId,expiresIn:240});
 return new Response(JSON.stringify({id_token:id,access_token:"not retained",refresh_token:"not retained"}),{status:200,headers:{"Content-Type":"application/json"}});
}});
async function main(){
 const h=(await app.overview(token(1))).hospitals.find(x=>x.slug==="fictional-hardening-76").id;
 assert.throws(()=>hybrid.start({kind:"OPERATOR",method:"STAFF",browserBinding:binding}),e=>e.status===400);
 let state=startFor();
 await assert.rejects(()=>hybrid.complete({state,code:authCode,browserBinding:randomBytes(32).toString("base64url")}),e=>e.status===401);
 assert.equal(calls,0);
 const login=await hybrid.complete({state,code:authCode,browserBinding:binding});
 assert.equal(await tenant.run({hospitalId:h,authorization:"Bearer "+login.accessToken},async(tx,scope)=>scope.role),"STAFF");
 await assert.rejects(()=>hybrid.complete({state,code:authCode,browserBinding:binding}),e=>e.status===401);
 assert.equal(calls,1);
 // Same broker subject uses the alternative Google login without a second EMR identity.
 tokenClaims={zakatech_login_method:"GOOGLE"};state=startFor("TENANT","GOOGLE");
 const alternate=await hybrid.complete({state,code:authCode,browserBinding:binding});
 assert.equal(jwt.decode(alternate.accessToken).sub,jwt.decode(login.accessToken).sub);
 for(const bad of [{nonce:"wrong"},{email_verified:false},{auth_time:Math.floor(Date.now()/1000)-301},{zakatech_login_method:"GOOGLE"}]){
  tokenClaims=bad;state=startFor();await assert.rejects(()=>hybrid.complete({state,code:authCode,browserBinding:binding}),e=>e.status===401);
 }
 tokenClaims={sub:"synthetic-operator-1",email:"operator-a@example.invalid",zakatech_login_method:"GOOGLE",acr:"zakatech-step-up",amr:["pwd"]};state=startFor("OPERATOR","GOOGLE");
 await assert.rejects(()=>hybrid.complete({state,code:authCode,browserBinding:binding}),e=>e.status===401);
 tokenClaims={...tokenClaims,amr:["otp"]};state=startFor("OPERATOR","GOOGLE");
 const opLogin=await hybrid.complete({state,code:authCode,browserBinding:binding});assert.ok((await app.overview("Bearer "+opLogin.accessToken)).total>=4);
 console.log("[hybrid-login] PASS browser binding, PKCE, one-use state, nonce, stable subject, operator step-up and native sessions (synthetic broker)");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([adb.$disconnect(),db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
