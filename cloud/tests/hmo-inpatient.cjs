const assert=require("node:assert/strict"),{randomBytes,randomUUID}=require("node:crypto"),jwt=require("jsonwebtoken");
const {PrismaClient}=require("../prisma/generated"),{createFrontDesk}=require("../server/front-desk.cjs"),{createRegistrationBilling}=require("../server/registration-billing.cjs"),{ISSUER,AUDIENCE}=require("../server/tenant-context.cjs");
const runtime=new URL(process.env.CLOUD_PRISMA_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true"||runtime.hostname!=="127.0.0.1"||runtime.port!=="5432"||runtime.pathname!=="/zakatech_cloud_ci"||runtime.username!=="zak_ci_runtime"||runtime.searchParams.get("schema")!=="cloud_emr")throw Error("Disposable Cloud CI only");
const db=new PrismaClient({datasourceUrl:runtime.toString()}),secret=randomBytes(48).toString("hex"),desk=createFrontDesk(db,{secret}),billing=createRegistrationBilling(db,{secret});
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
function actor(n,hospitalId){const sub="20000000-0000-4000-8000-0000000000"+n,jti="30000000-0000-4000-8000-0000000000"+n;return {hospitalId,sub,jti,authorization:"Bearer "+jwt.sign({sub,jti},secret,{algorithm:"HS256",issuer:ISSUER,audience:AUDIENCE,expiresIn:600})};}
async function direct(a,fn){return db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('zakatech.hospital_id',${a.hospitalId},true),set_config('zakatech.identity_id',${a.sub},true),set_config('zakatech.session_id',${a.jti},true)`;return fn(tx);});}
const {createClinicalWorkflow}=require("../server/clinical-workflow.cjs"),clinical=createClinicalWorkflow(db,{secret});
const {createDraftOrders}=require("../server/draft-orders.cjs"),orders=createDraftOrders(db,{secret});
const {createConsultationBilling}=require("../server/consultation-billing.cjs"),consult=createConsultationBilling(db,{secret});
const {createLabWorkflow}=require("../server/lab-workflow.cjs"),lab=createLabWorkflow(db,{secret});
const {createPharmacy}=require("../server/pharmacy-workflow.cjs"),pharm=createPharmacy(db,{secret});
const {createOutpatientCompletion}=require("../server/outpatient-completion.cjs"),close=createOutpatientCompletion(db,{secret});
const {createInpatient}=require("../server/inpatient.cjs"),ward=createInpatient(db,{secret});
const {createWardRounds}=require("../server/ward-rounds.cjs"),rounds=createWardRounds(db,{secret});
const {createInpatientMedication}=require("../server/inpatient-medication.cjs"),ip=createInpatientMedication(db,{secret});
const {createMAR}=require("../server/mar.cjs"),mar=createMAR(db,{secret});
const {createInpatientLifecycle}=require("../server/inpatient-lifecycle.cjs"),life=createInpatientLifecycle(db,{secret});
const {createDischargeReconciliation}=require("../server/discharge-reconciliation.cjs"),reconcile=createDischargeReconciliation(db,{secret});
const {createANC}=require("../server/anc.cjs"),anc=createANC(db,{secret});
const {createAncAssessment}=require("../server/anc-assessment.cjs"),assessment=createAncAssessment(db,{secret});
const {createAncExtras}=require("../server/anc-extras.cjs"),extra=createAncExtras(db,{secret});
const {createLabour}=require("../server/labour.cjs"),labour=createLabour(db,{secret});
const {createTheatre}=require("../server/theatre.cjs"),theatre=createTheatre(db,{secret});
const {createHmoConfiguration}=require("../server/hmo-configuration.cjs"),hmo=createHmoConfiguration(db,{secret});
const {createHmoEligibility}=require("../server/hmo-eligibility.cjs"),elig=createHmoEligibility(db,{secret});
const {createHmoTariffs}=require("../server/hmo-tariffs.cjs"),tariff=createHmoTariffs(db,{secret});
const {createHmoClaims}=require("../server/hmo-claims.cjs"),claims=createHmoClaims(db,{secret});
const {createHmoInpatient}=require("../server/hmo-inpatient.cjs"),insured=createHmoInpatient(db,{secret});
const {createTheatreConsent}=require("../server/theatre-consent.cjs"),consent=createTheatreConsent(db,{secret});
const {createNativeChecklist}=require("../server/theatre-checklist-native.cjs"),check=createNativeChecklist(db,{secret});
const {createNativeAnaesthesia}=require("../server/theatre-anaesthesia-native.cjs"),ana=createNativeAnaesthesia(db,{secret});
const {createNativeOperation}=require("../server/theatre-operation-native.cjs"),op=createNativeOperation(db,{secret});
const {createTheatreCompletion}=require("../server/theatre-completion.cjs"),finish=createTheatreCompletion(db,{secret});
const {createDeliveryBilling}=require("../server/delivery-billing.cjs"),deliveryBill=createDeliveryBilling(db,{secret});
async function main(){
 const staff=actor(81,A),na=actor(90,A),doc=actor(92,A),an=actor(94,A),receiving=actor(95,A),cash=actor(86,A),admin=actor(96,A),adminB=actor(82,B);
 const plan=(await hmo.list(admin)).plans[0],date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 await tariff.configure(admin,plan.id,"delivery-a",{effectiveFrom:date(-1),effectiveUntil:date(15),gross:"2500.00",covered:"2000.00",copay:"500.00",authorizationRequired:true,contractReference:"SYN-58-D"});
 async function enrol(p,tag){const e=await elig.enrol(staff,p,plan.id,{membershipNo:"SYN-58-"+tag,memberSuffix:"",relationship:"PRINCIPAL",principalId:null,validFrom:date(-2),validUntil:date(30)});await elig.verify(staff,e.id,{decision:"VERIFIED",source:"MANUAL",reference:"SYN-58-V-"+tag,notes:"Synthetic",validUntil:date(5)});return e.id;}
 async function auth(e,s,tag){const a=await elig.request(staff,e,s,"Synthetic",randomUUID());await elig.decision(admin,a.id,{decision:"APPROVED",reference:"SYN-58-A-"+tag,notes:"Synthetic",expiresAt:new Date(Date.now()+86400000).toISOString()});return a.id;}
 async function setup(maternity,bed){const p=await desk.register(staff,{firstName:"Fictional",lastName:"InsuredInpatient",gender:"FEMALE"}),v=await desk.checkIn(staff,{patientId:p.id,registrationServiceId:"free-a"});await clinical.triage(na,v.id,{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98});const e=(await clinical.start(doc,v.id)).encounterId;await clinical.save(doc,e,{history:"Synthetic",plan:"Synthetic"});let bk=null;if(maternity){bk=await anc.book(doc,e,{gravida:1,para:0,miscarriages:0,livingChildren:0});await assessment.record(doc,bk.id,{medicalHistory:{},previousPregnancies:[],primaryAssessment:{noOfFetuses:1,managementPlan:"Synthetic"}});}const adm=await ward.request(doc,e,{wardId:maternity?"maternity-a":"ward-a",diagnosis:"Synthetic"});await ward.allocate(na,adm.admissionId,{bedId:bed});return {p:p.id,admissionId:adm.admissionId,bookingId:bk?.id};}
 async function settle(source,e,a,copay,covered,tag){const i=await insured.issue(admin,source,e,a,true);assert.equal(i.covered,covered);await assert.rejects(()=>insured.issue(admin,source,e,a,true),x=>x.status===409);await insured.copay(cash,i.invoiceId,copay,randomUUID());const c=await claims.draft(admin,i.invoiceId,e,"Synthetic "+tag,"Synthetic");await claims.stage(admin,c.id,"SUBMITTED","SYN-58-S-"+tag,"Synthetic");await claims.stage(admin,c.id,"APPROVED","SYN-58-APP-"+tag,"Synthetic",covered);await claims.settle(cash,c.id,covered,"SYN-58-BANK-"+tag,"Synthetic",randomUUID());assert.equal((await claims.read(staff,c.id)).status,"PAID");return i;}
 const x=await setup(false,"bed-hmo-58"),e=await enrol(x.p,"IP"),wa=await auth(e,"consult-a","ROUND"),sa=await auth(e,"surgery-a","SURGERY");
 const round=await rounds.round(doc,x.admissionId,{intervalEvents:"Synthetic",managementPlan:"Synthetic",requestId:randomUUID()});
 const rs=await insured.source(doc,"WARD_REVIEW",round.id,"consult-a","Synthetic professional review");await assert.rejects(()=>insured.issue(adminB,rs.id,e,wa,true),x=>x.status===404);await settle(rs.id,e,wa,"100.00","400.00","ROUND");
 const surgRound=await rounds.round(doc,x.admissionId,{intervalEvents:"Synthetic",managementPlan:"Synthetic",requestId:randomUUID()});
 const start=Date.now()+14*86400000,c=await theatre.book(doc,surgRound.id,{roomId:"theatre-a1",serviceId:"surgery-a",startAt:new Date(start).toISOString(),endAt:new Date(start+3600000).toISOString(),anaesthetistId:"clinical-94",scrubNurseId:"clinical-90",circulatingNurseId:"clinical-95",requestId:randomUUID()});
 await theatre.preop(an,c.id,{asaGrade:"II",notes:"Synthetic"});await consent.draft(doc,c.id,{details:"Synthetic",risks:"Synthetic",alternatives:"Synthetic",patientName:"Fictional"});await consent.decide(doc,c.id,{decision:"PAPER_VERIFIED",reference:"SYN-58-CONSENT",notes:"Synthetic"});await check.review(an,c.id,"SYN-58-CONSENT","Synthetic");
 await check.signIn(doc,c.id,{identitySiteProcedureConsent:true,siteMarking:true,anaesthesiaSafetyAndOximetry:true,allergyReview:true,airwayAspirationReview:true,bloodLossRiskReview:true,notes:"Synthetic"});
 await ana.start(an,c.id,{techniques:["SPINAL"],monitors:["ECG","SpO2"],airway:"Synthetic",notes:"Synthetic",actualStartConfirmed:true});
 await ana.timeOut(receiving,c.id,{teamIntroductions:true,teamIdentitySiteProcedure:true,criticalEventsReview:true,antibioticReview:true,imagingReview:true,notes:"Synthetic"});
 await op.outcome(doc,c.id,{outcome:"PERFORMED",notes:"Synthetic",preOpDiagnosis:"Synthetic",postOpDiagnosis:"Synthetic",procedure:"Synthetic",findings:"Synthetic",details:"Synthetic",specimen:"None",bloodLossMl:0});
 await op.signOut(receiving,c.id,{procedureRecorded:true,counts:"CORRECT",specimens:"Synthetic",equipment:"Synthetic",recoveryConcerns:"Synthetic",actualTransferConfirmed:true,notes:"Synthetic"});
 await finish.recovery(an,c.id,"ANAESTHESIA_END",{actualEndConfirmed:true,condition:"Synthetic",instructions:"Synthetic"},randomUUID());
 await finish.recovery(doc,c.id,"PLAN",{monitoring:"Synthetic",analgesiaPlan:"Synthetic",fluidsAndDiet:"Synthetic",woundCare:"Synthetic",followUp:"Synthetic",medicationOrdersRequired:false},randomUUID());
 await finish.recovery(na,c.id,"HANDOVER",{actualHandoverConfirmed:true,condition:"Synthetic",notes:"Synthetic"},randomUUID());await finish.complete(doc,c.id,true);
 const ss=await insured.source(doc,"THEATRE",c.id,"surgery-a","Synthetic performed service");await settle(ss.id,e,sa,"200.00","800.00","SURGERY");
 await assert.rejects(()=>finish.issue(doc,c.id,true),x=>x.status===409);
 const y=await setup(true,"maternity-hmo-58"),m=await enrol(y.p,"MAT"),ma=await auth(m,"delivery-a","DELIVERY");
 const now=Date.now(),r=await labour.start(doc,y.admissionId,{bookingId:y.bookingId,onsetAt:new Date(now-7200000).toISOString(),activeAt:new Date(now-3600000).toISOString(),onsetType:"Synthetic",parity:"0",riskFactors:"Synthetic",fetusCount:1});
 await labour.deliver(doc,r.id,[{deliveryDatetime:new Date().toISOString(),modeOfDelivery:"Spontaneous Vaginal Delivery",babyOutcome:"LIVE_BIRTH",babyBirthWeightG:2500,babyApgar1Min:8,babyApgar5Min:9,babyResuscitation:false,babyNumber:1}]);
 const ds=await insured.source(doc,"DELIVERY",r.id,"delivery-a","Synthetic completed delivery");await settle(ds.id,m,ma,"500.00","2000.00","DELIVERY");
 await assert.rejects(()=>deliveryBill.issue(doc,r.id,true),x=>x.status===409);
 console.log("[cloud-hmo-ip] PASS ward review, surgical case, delivery, cash/insurance uniqueness and claim reconciliation");
}
main().catch(e=>{console.error("[cloud-hmo-ip] FAIL:",e.stack);process.exitCode=1;}).finally(()=>db.$disconnect());
