// Actual tenant/JWT middleware + restricted Prisma/Postgres + loopback HTTP; no real payment or email.
const assert=require("node:assert/strict"),{randomUUID,randomBytes}=require("node:crypto"),{once}=require("node:events"),path=require("node:path");
assert.equal(process.env.CLOUD_DISPOSABLE_CI,"true");
assert.equal(process.env.DATABASE_URL,"postgresql://zak_ci_horama:ci-horama-disposable-only@127.0.0.1:5432/zakatech_cloud_ci?schema=cloud_emr");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off",
 JWT_SECRET:randomBytes(32).toString("hex"),CLOUD_MERCHANT_SANDBOX_MODE:"on",CLOUD_MERCHANT_ENCRYPTION_KEY:randomBytes(32).toString("hex")});
require("ts-node/register/transpile-only");
const auto=process.env.CLOUD_AUTO_PILOT==="on";
if(auto)Object.assign(process.env,{CLOUD_MERCHANT_TEST_CHECKOUT:"on",CLOUD_MERCHANT_TEST_WEBHOOKS:"on",
 CLOUD_MERCHANT_TEST_EMAIL:"fixture@example.test",CLOUD_MERCHANT_TEST_RETURN_URL:"https://example.test/",
 CLOUD_MERCHANT_TEST_WEBHOOK_ORIGIN:"https://example.test"});
const root="../../packages/emr-backend/src/",prisma=require(root+"lib/prisma").default,{runInHospital,tenantMiddleware}=require(root+"lib/tenant");
const jwt=require("jsonwebtoken"),express=require("express"),bcrypt=require("bcryptjs");
const hA="10000000-0000-4000-8000-000000000001",hB="10000000-0000-4000-8000-000000000002";
const makeActor=(h,role,suffix)=>({h,role,id:"ci-pay-security-"+suffix,email:"ci-pay-security-"+suffix+"@example.test"});
const a=makeActor(hA,"CASHIER","cash-a"),b=makeActor(hB,"CASHIER","cash-b"),inactive=makeActor(hA,"CASHIER","inactive"),admin=makeActor(hA,"ADMIN","admin");
const fixturePassword=randomBytes(32).toString("hex");
async function actor(s,active=true){
 await runInHospital(s.h,()=>prisma.user.create({data:{id:s.id,staffId:s.id,email:s.email,passwordHash:bcrypt.hashSync(fixturePassword,4),firstName:"Fictional",lastName:"Test",role:s.role,isActive:active}}));
}
async function fixture(s){
 const ids={patientId:randomUUID(),familyId:randomUUID(),invoiceId:randomUUID()};
 await runInHospital(s.h,async()=>{
  await prisma.patient.create({data:{id:ids.patientId,hospitalNumber:"CI-PAY-"+ids.patientId,firstName:"Fictional",lastName:"Patient",paymentType:"OUT_OF_POCKET",registeredById:s.id,walletBalance:"0.00"}});
  await prisma.familyProfile.create({data:{id:ids.familyId,familyName:"Fictional Payment "+ids.familyId,accountBalance:"0.00"}});
  await prisma.invoice.create({data:{id:ids.invoiceId,invoiceNo:"CI-PAY-"+ids.invoiceId,patientId:ids.patientId,totalAmount:"1000.00",netAmount:"1000.00",balanceDue:"1000.00",paymentType:"OUT_OF_POCKET",status:"ISSUED"}});
 });
 return ids;
}
async function snapshot(s,f){
 return runInHospital(s.h,async()=>{
  const [i,p,fa,count]=await Promise.all([prisma.invoice.findUnique({where:{id:f.invoiceId}}),prisma.patient.findUnique({where:{id:f.patientId}}),prisma.familyProfile.findUnique({where:{id:f.familyId}}),prisma.payment.count({where:{invoiceId:f.invoiceId}})]);
  return {paid:i.paidAmount.toString(),balance:i.balanceDue.toString(),wallet:p.walletBalance.toString(),family:fa.accountBalance.toString(),count};
 });
}
const ref=()=> "CI-PAY-"+randomUUID();
(async()=>{
 await actor(a);await actor(b);await actor(inactive,false);await actor(admin);
 const fa=await fixture(a),fb=await fixture(b);
 const app=express();app.use(express.json(),tenantMiddleware);
 app.use("/payments",require(root+"controllers/paymentsController").default);
 app.use("/family",require(root+"controllers/familyController").default);
 app.use("/patient-wallet",require(root+"controllers/patientWalletController").default);
 app.use("/merchant",require(root+"controllers/cloudMerchantController").default);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 const call=async(s,route,body,role=s.role)=>{
  const token=jwt.sign({sub:s.id,hid:s.h,role,email:s.email,firstName:"Fictional",lastName:"Test"},process.env.JWT_SECRET,{expiresIn:"20m"});
  const r=await fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  const data=await r.json();return {status:r.status,data};
 };
 const pay=(s,f,amount,reference,method="BANK_TRANSFER")=>call(s,"/payments",{invoiceId:f.invoiceId,amount,reference,method});
 const wallet=(s,f,amount,reference,method="POS")=>call(s,"/patient-wallet/"+f.patientId+"/deposit",{amount,reference,method});
 const family=(s,f,amount,reference,method="BANK_TRANSFER")=>call(s,"/family/"+f.familyId+"/deposit",{amount,reference,method});
 try {
  if(auto){
    // Provider payments can never be typed in by a cashier. Ordinary methods follow the normal checks
    // below; they are held only while a Paystack TEST link is open for the bill (merchant-webhook-http).
    for(const method of ["PAYMENT_LINK","PAYSTACK_EXTERNAL"]){
      const result=await pay(a,fa,"10.00",ref(),method);
      assert.ok([400,403].includes(result.status),method+" "+result.status);
    }
    assert.deepEqual(await snapshot(a,fa),{paid:"0",balance:"1000",wallet:"0",family:"0",count:0});
  }
  {
  assert.equal((await pay(inactive,fa,"10.00",ref())).status,403);
  assert.equal((await pay(b,fa,"10.00",ref())).status,404);
  assert.equal((await wallet(a,fa,"10.001",ref())).status,400);
  assert.equal((await family(a,fa,"5.00",undefined,"BANK_TRANSFER")).status,400);
  const same=ref();
  const first=await pay(a,fa,"200.00",same);assert.equal(first.status,201,JSON.stringify(first.data));
  assert.equal((await wallet(a,fa,"200.00",same.toUpperCase())).status,409);
  assert.equal((await family(a,fa,"200.00"," "+same.toLowerCase()+" ")).status,409);
  assert.deepEqual(await snapshot(a,fa),{paid:"200",balance:"800",wallet:"0",family:"0",count:1});
  assert.equal((await wallet(b,fb,"200.00",same)).status,201); // same reference in a separate hospital
  const raced=ref(),race=await Promise.all([wallet(a,fa,"100.00",raced),family(a,fa,"100.00",raced)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409],JSON.stringify(race));
  const after=await snapshot(a,fa);assert.equal(Number(after.wallet)+Number(after.family),100);
  const retry=ref();assert.equal((await pay(a,fa,"900.00",retry)).status,409);
  assert.equal((await pay(a,fa,"300.00",retry)).status,201);
  const r1=ref(),r2=ref(),over=await Promise.all([pay(a,fa,"400.00",r1),pay(a,fa,"400.00",r2)]);
  assert.deepEqual(over.map(r=>r.status).sort(),[201,409],JSON.stringify(over));
  assert.equal((await snapshot(a,fa)).balance,"100");
  // A rolled-back reservation did not consume a reference or alter another ledger.
  const unused=over[0].status===409?r1:r2;
  assert.equal((await wallet(a,fa,"30.00",unused)).status,201);
  const beforeRefund=Number((await snapshot(a,fa)).wallet);
  const refund=(amount,reference)=>call(a,"/patient-wallet/"+fa.patientId+"/refund",{amount,reference,cashReturned:true});
  const rr=await Promise.all([refund(beforeRefund,ref()),refund(beforeRefund,ref())]);
  assert.deepEqual(rr.map(r=>r.status).sort(),[201,400],JSON.stringify(rr));
  assert.equal((await snapshot(a,fa)).wallet,"0");
  // No provider request can occur for wrong-password attempts.
  const readBill=f=>runInHospital(a.h,()=>prisma.invoice.findUniqueOrThrow({where:{id:f.invoiceId}}));
  assert.equal((await readBill(fa)).isClearedToQueue,false);
  assert.equal((await pay(a,fa,"100.00",ref())).status,201);
  assert.equal((await readBill(fa)).isClearedToQueue,true);

  const insured=await fixture(a);
  await runInHospital(a.h,async()=>{
    const company=await prisma.hmoCompany.create({data:{name:"Fictional "+randomUUID()}});
    const auth=await prisma.hmoAuthorization.create({data:{patientId:insured.patientId,
      hmoCompanyId:company.id,membershipNo:randomUUID(),status:"PENDING"}});
    await prisma.invoice.update({where:{id:insured.invoiceId},data:{paymentType:"INSURANCE"}});
    for(const [price,authorization] of [["700.00",auth.id],["300.00",null]]){
      await prisma.invoiceLine.create({data:{invoiceId:insured.invoiceId,description:"Fictional test service",
        hmoAuthorizationId:authorization,unitPrice:price,totalPrice:price}});
    }
  });
  assert.equal((await pay(a,insured,"300.01",ref())).status,409);
  assert.equal((await pay(a,insured,"300.00",ref())).status,201);
  const held=await readBill(insured);
  assert.equal(held.status,"PARTIAL");
  assert.equal(held.balanceDue.toFixed(2),"700.00");
  assert.equal(held.isClearedToQueue,false);
  assert.equal(held.isClearedForInpatient,false);
  assert.equal((await pay(a,insured,"0.01",ref())).status,409);
  }
  const original=global.fetch;
  global.fetch=async(url,opts)=>{assert(String(url).startsWith(base),"unexpected provider network call");return original(url,opts);};
  // Review C8: a form error is reported before the password or code is checked, spends nothing and does not count.
  for(let n=0;n<12;n++){
    const early=await call(admin,"/merchant/PAYSTACK/verify",{password:"wrong"});
    assert.equal(early.status,400);
    assert.equal(early.data.codeUsed,false);
  }
  for(let n=0;n<10;n++)assert.equal((await call(admin,"/merchant/sandbox/webhooks/PAYSTACK/revoke",{password:"wrong"})).status,403);
  assert.equal((await call(admin,"/merchant/sandbox/webhooks/PAYSTACK/revoke",{password:"fictional-test-password"})).status,429);
  global.fetch=original;
  // Ephemeral fixture. Never persist or print the factor or its code.
  const {Secret,TOTP}=require("otpauth");
  const {consumeMerchantCode,enrollmentState}=require(root+"services/cloudMerchantMfa");
  const factor=new Secret({size:20}),totp=new TOTP({secret:factor});
  const fs=require("node:fs"),file=path.join(require("node:os").tmpdir(),randomUUID());
  process.env.CLOUD_FACTOR_KEY_FILE=file;
  fs.writeFileSync(file,JSON.stringify([randomBytes(32).toString("hex")]),{mode:0o600});
  process.on("exit",()=>fs.rmSync(file,{force:true}));
  const {factorKey,encryptMerchantSecret}=require(root+"services/cloudMerchantCredentials");
  const owner=sql=>require("node:child_process").execFileSync("psql",["-XAtq","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-U","ci","-d","zakatech_cloud_ci"],{input:sql,stdio:["pipe","pipe","ignore"]}).toString().trim();
  const binding=require("crypto").createHash("sha256").update(factor.base32).digest("hex");
  const encrypted=encryptMerchantSecret(factorKey(),admin.h,admin.id+":"+binding,factor.base32,"factor");
  owner(`INSERT INTO cloud_core.merchant_factors VALUES('${admin.h}','${admin.id}','${binding}','${encrypted}')`);
  await runInHospital(admin.h,async()=>{
    // Avoid racing a period boundary on a slow runner.
    if(Date.now()%30000>25000)await new Promise(resolve=>setTimeout(resolve,5100));
    const code=totp.generate();
    const consume=()=>prisma.$transaction(tx=>consumeMerchantCode(tx,admin.h,admin.id,code));
    const state=()=>prisma.$transaction(tx=>enrollmentState(tx,admin.h,admin.id));
    assert.equal(await state(),"PENDING");
    assert.equal(await consume(),false);
    const activate=()=>prisma.$transaction(tx=>consumeMerchantCode(tx,admin.h,admin.id,code,true));
    const results=await Promise.all([activate(),activate()]);
    assert.equal(await state(),"ACTIVE");
    assert.equal(await consume(),false);
    owner(`DELETE FROM cloud_core.merchant_factors WHERE actor_id='${admin.id}'`);
    assert.equal(await state(),"UNAVAILABLE");
    assert.equal(owner(`SELECT string_agg(action,',' ORDER BY occurred_at) FROM cloud_core.merchant_factor_history WHERE actor_id='${admin.id}'`),"PROVISION,ACTIVATE,REVOKE");
    assert.equal(results.filter(Boolean).length,1);
  });

  if(auto){
    const factor=new Secret({size:20}),totp=new TOTP({secret:factor});
    const binding=require("node:crypto").createHash("sha256").update(factor.base32).digest("hex");
    const setup=makeActor(hA,"ADMIN","automatic");
    await actor(setup);
    const code="sandbox-ci-a";
    require(root+"lib/tenant").setHospitalCodeResolver(async value=>value===code?{id:hA,name:"Fictional"}:null);
    const ciphertext=encryptMerchantSecret(factorKey(),hA,setup.id+":"+binding,factor.base32,"factor");
    owner(`INSERT INTO cloud_core.merchant_factors VALUES('${hA}','${setup.id}','${binding}','${ciphertext}');
      INSERT INTO cloud_core.horama_merchant_reconfirm_limits(hospital_id,actor_id,factor_binding,enrolled_at)
      VALUES('${hA}','${setup.id}','${binding}',now())`);
    const credential="sk_test_"+randomBytes(20).toString("hex");
    let proofs=0;
    global.fetch=async(url,opts)=>{
      if(String(url).startsWith(base+"/"))return original(url,opts);
      // Key-only connection: one read-only listing call, no proof reference.
      assert.equal(String(url),"https://api.paystack.co/transaction?perPage=1");
      assert(opts.headers.Authorization==="Bearer "+credential);
      proofs++;
      return Response.json({status:true,data:[]});
    };
    try{
      if(Date.now()%30000>26000)await new Promise(resolve=>setTimeout(resolve,4100));
      process.env.CLOUD_DISPOSABLE_CI="false";
      try{
        const blocked=await call(setup,"/merchant/PAYSTACK/verify",{hospitalCode:code,credential,
          sandboxOnly:true,password:fixturePassword,factor:totp.generate()});
        assert.equal(blocked.status,503);
        assert.equal(proofs,0);
      }finally{process.env.CLOUD_DISPOSABLE_CI="true"}
      const verified=await call(setup,"/merchant/PAYSTACK/verify",{hospitalCode:code,credential,
        sandboxOnly:true,password:fixturePassword,factor:totp.generate()});
      assert.equal(verified.status,200);
      assert.equal(proofs,1);
      assert(!JSON.stringify(verified.data).includes(credential));
      const [registered]=await runInHospital(hA,()=>prisma.$queryRaw`SELECT webhook_endpoint_id,webhook_hospital_code,webhook_encrypted_secret
        FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK' AND updated_by=${setup.id}`);
      assert(registered.webhook_endpoint_id);
      assert.equal(registered.webhook_hospital_code,code);
      const keys=require(root+"services/cloudMerchantCredentials");
      assert(keys.decryptMerchantSecret(keys.merchantEncryptionKey(),hA,"PAYSTACK",registered.webhook_encrypted_secret,"webhook")==="PAYSTACK_TEST_HMAC");
    }finally{global.fetch=original}
  }
  const accountant=makeActor(hA,"ACCOUNTANT","finance-a"),foreign=makeActor(hB,"ACCOUNTANT","finance-b");
  await actor(accountant);await actor(foreign);
  process.env.CLOUD_TEST_INVOICE_POSTING="on";
  const [posted]=await runInHospital(hA,()=>prisma.$queryRaw`SELECT intent_id FROM cloud_core.horama_merchant_sandbox_receipts
    WHERE transaction_id='704' AND provider='PAYSTACK'`);
  process.env.CLOUD_TEST_INVOICE_POSTING="off";
  const paused=await call(admin,"/merchant/sandbox/intents/"+posted.intent_id+"/check",{});
  assert.equal(paused.status,409);
  assert.match(paused.data.error,/signed provider notification/);
  process.env.CLOUD_TEST_INVOICE_POSTING="on";
  const finance=(s,body)=>call(s,"/payments/pilot-finance/"+posted.intent_id,{sandboxOnly:true,...body});
  const statement={revision:0,kind:"STATEMENT",transactionId:"704",gross:12345,fee:125,expectedFee:125,net:12220,returned:0};
  assert.equal((await finance(a,statement)).status,403);
  for(const kind of ["REFUND","REVERSAL","STATEMENT"]){
    assert.equal((await finance(accountant,{...statement,kind})).status,410);
  }
  const request=(who)=>call(who,"/payments/pilot-finance/"+posted.intent_id+"/returns",
    {sandboxOnly:true,kind:"REFUND",refundId:"908",amount:100});
  assert.equal((await request(a)).status,403);
  assert.equal((await request(foreign)).status,409);
  console.log(auto?"PASS automatic HTTP: manual payment block, MFA, verified endpoint registration and marker, finance roles":"PASS payment security HTTP: role/tenant isolation, normalized cross-ledger replay, concurrent invoice/ledger/refund guards, rollback, durable merchant rate limit");
 }finally{server.close();}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
