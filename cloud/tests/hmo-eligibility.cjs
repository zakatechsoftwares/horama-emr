const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createHmoConfiguration}=require("../server/hmo-configuration.cjs"),hmo=createHmoConfiguration(db,{secret});
const {createHmoEligibility}=require("../server/hmo-eligibility.cjs"),elig=createHmoEligibility(db,{secret});
async function main(){
 const adminA=actor(96,A),adminB=actor(82,B),staff=actor(81,A),doc=actor(92,A);
 const c=(await hmo.list(adminA)).companies[0],p=(await hmo.list(adminA)).plans[0];
 await hmo.company(adminA,c.id,c.cloud_revision,{code:c.cloud_code,name:c.name,contactEmail:c.contactEmail,whatsappNumber:c.whatsappNumber,active:true});
 await hmo.plan(adminA,c.id,p.id,p.revision,{code:p.code,name:p.name,verificationMode:"MANUAL",authorizationRequired:true,active:true});
 const mother=await desk.register(staff,{firstName:"Fictional",lastName:"Principal",gender:"FEMALE"}),child=await desk.register(staff,{firstName:"Fictional",lastName:"Dependent",gender:"MALE"});
 const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const data={membershipNo:"SYN-48",memberSuffix:"",relationship:"PRINCIPAL",principalId:null,validFrom:date(-2),validUntil:date(30)};
 await assert.rejects(()=>elig.enrol(doc,mother.id,p.id,data),e=>e.status===403);
 await assert.rejects(()=>elig.enrol(adminB,mother.id,p.id,data),e=>e.status===404);
 const e=await elig.enrol(staff,mother.id,p.id,data);assert.equal(e.status,"UNVERIFIED");
 await assert.rejects(()=>elig.enrol(staff,mother.id,p.id,data),e=>e.status===409);
 await assert.rejects(()=>elig.enrol(staff,child.id,p.id,{...data,relationship:"DEPENDANT",memberSuffix:"01",principalId:"wrong"}),e=>e.status===400);
 const dependent=await elig.enrol(staff,child.id,p.id,{...data,relationship:"DEPENDANT",memberSuffix:"01",principalId:e.id});
 assert.equal((await elig.read(staff,dependent.id)).currentAttestedEligibility,false);
 await assert.rejects(()=>elig.request(staff,e.id,"surgery-a","Synthetic request",randomUUID()),e=>e.status===409);
 const check={decision:"VERIFIED",source:"MANUAL",reference:"SYN-VERIFY-48",notes:"Synthetic external attestation",validUntil:date(5)};
 await assert.rejects(()=>elig.verify(staff,e.id,{...check,source:"PORTAL"}),e=>e.status===400);
 await elig.verify(staff,e.id,check);assert.equal((await elig.read(staff,e.id)).currentAttestedEligibility,true);
 await assert.rejects(()=>elig.verify(staff,e.id,check),e=>e.status===409);
 const req=randomUUID(),a=await elig.request(staff,e.id,"surgery-a","Synthetic request",req);assert.equal(a.status,"PENDING");
 await assert.rejects(()=>elig.request(staff,e.id,"surgery-a","Synthetic request",req),e=>e.status===409);
 const approved={decision:"APPROVED",reference:"SYN-AUTH-49",notes:"Synthetic external approval attestation",expiresAt:new Date(Date.now()+86400000).toISOString()};
 await assert.rejects(()=>elig.decision(staff,a.id,approved),e=>e.status===403);
 await assert.rejects(()=>elig.decision(adminB,a.id,approved),e=>e.status===404);
 await elig.decision(adminA,a.id,approved);assert.equal((await elig.authorization(staff,a.id)).currentAttestedApproval,true);
 await elig.verify(staff,e.id,{decision:"REVOKED",source:"MANUAL",reference:"SYN-REVOKE-48",notes:"Synthetic revoke",validUntil:null});
 assert.equal((await elig.authorization(staff,a.id)).currentAttestedApproval,false);
 await elig.decision(adminA,a.id,{decision:"REVOKED",reference:"SYN-REVOKE-49",notes:"Synthetic revoke",expiresAt:null});
 assert.equal((await elig.authorization(staff,a.id)).authorization.status,"REVOKED");
 await assert.rejects(()=>elig.read(adminB,e.id),e=>e.status===404);
 await assert.rejects(()=>direct(staff,tx=>tx.$executeRaw`DELETE FROM cloud_emr.cloud_hmo_eligibility_events WHERE enrolment_id=${e.id}`),e=>e.code==="P2010"&&String(e.meta?.code)==="42501");
 console.log("[cloud-hmo-eligibility] PASS enrolment, dependent linkage, verification, authorization, revocation and isolation");
}
main().catch(e=>{console.error("[cloud-hmo-eligibility] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
