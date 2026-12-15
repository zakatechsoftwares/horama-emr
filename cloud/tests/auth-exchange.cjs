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
async function main(){
 const a=token(1),h=(await app.overview(a)).hospitals.find(x=>x.slug==="fictional-hardening-76").id;
 await app.link(a,h,identity(177),{email:"auth-test@example.invalid",firstName:"Synthetic",lastName:"Auth",role:"RECEPTIONIST",reference:"SYN-77"},randomUUID());
 const old=await app.invite(a,h,identity(177),issuer,"Synthetic verified invitation"),fresh=await app.invite(a,h,identity(177),issuer,"Synthetic replacement invitation");
 const good=assertion("synthetic-user-177","auth-test@example.invalid");
 await assert.rejects(()=>auth.exchange(good,"TENANT",old.invitationToken),e=>e.status===401);
 await assert.rejects(()=>auth.exchange(assertion("synthetic-user-177","wrong@example.invalid"),"TENANT",fresh.invitationToken),e=>e.status===401);
 await assert.rejects(()=>auth.exchange(assertion("synthetic-user-177","auth-test@example.invalid",{email_verified:false}),"TENANT",fresh.invitationToken),e=>e.status===401);
 const login=await auth.exchange(good,"TENANT",fresh.invitationToken);const session={hospitalId:h,authorization:"Bearer "+login.accessToken};
 assert.equal(await tenant.run(session,async(tx,scope)=>scope.role),"STAFF");
 await assert.rejects(()=>auth.exchange(good,"TENANT"),e=>e.status===409);
 await assert.rejects(()=>auth.exchange(assertion("synthetic-user-177","auth-test@example.invalid"),"TENANT",fresh.invitationToken),e=>e.status===401);
 await assert.rejects(()=>app.invite(a,h,identity(177),issuer,"Synthetic"),e=>e.status===409);
 const next=await auth.exchange(assertion("synthetic-user-177","auth-test@example.invalid"),"TENANT");
 assert.equal((await auth.logout(session.authorization,"TENANT")).revoked,true);
 assert.equal((await auth.logout(session.authorization,"TENANT")).revoked,false);
 await assert.rejects(()=>tenant.run(session,()=>true),e=>e.status===401);
 assert.equal(await tenant.run({hospitalId:h,authorization:"Bearer "+next.accessToken},async(tx,scope)=>scope.role),"STAFF");
 await assert.rejects(()=>auth.exchange(assertion("synthetic-operator-1","operator-a@example.invalid"),"OPERATOR"),e=>e.status===401);
 const opLogin=await auth.exchange(assertion("synthetic-operator-1","operator-a@example.invalid",{amr:["pwd","mfa"]}),"OPERATOR");
 const opHeader="Bearer "+opLogin.accessToken;assert.ok((await app.overview(opHeader)).total>=4);
 await assert.rejects(()=>auth.logout(opHeader,"TENANT"),e=>e.status===401);
 await auth.logout(opHeader,"OPERATOR");await assert.rejects(()=>app.overview(opHeader),e=>e.status===401);
 await assert.rejects(()=>adb.$queryRaw`SELECT * FROM cloud_core.auth_bindings`,denied);
 await assert.rejects(()=>adb.$queryRaw`SELECT * FROM cloud_emr.patients`,denied);
 await assert.rejects(()=>runtime.$queryRaw`SELECT cloud_core.exchange_verified_assertion('x','x','x','x','TENANT',false,NULL)`,denied);
 console.log("[cloud-auth] PASS invitation rotation, verified subject binding, single-use assertion, MFA and session revocation");
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>Promise.all([adb.$disconnect(),db.$disconnect(),runtime.$disconnect(),control.$disconnect()]));
