// Review C1 and C3 regressions. No database: a fake transaction answers the queries the scope code makes,
// so the staging branch (which CI's database name can never reach) is exercised directly.
const assert=require("node:assert/strict");
const path=require("node:path");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on"});
require("ts-node/register/transpile-only");
const root="../../packages/emr-backend/src/";
const {runInHospital}=require(root+"lib/tenant");
const scope=require(root+"services/cloudPilotScope");
const hospital="10000000-0000-4000-8000-000000000001";
const patient="patient-1",markedAt=new Date("2027-01-01T10:00:00Z");

const dbName=(db)=>db==="staging"?"zakatech_cloud_staging":db==="ci"?"zakatech_cloud_ci":"some_other_database";
// db: "staging" | "ci" | "other"; enabled: hospital switched on; mark: Date | null for the patient's test mark.
function fakeTx({db="staging",enabled=true,mark=markedAt,login="zak_horama_api"}={}){
  return {$queryRaw:async(strings,...values)=>{
    const sql=strings.join("?");
    if(sql.includes("current_database()::text AS name,session_user"))
      return [{name:dbName(db),login,api:true}];
    if(sql.includes("current_database()::text AS name"))return [{name:dbName(db)}];
    if(sql.includes("horama_paystack_test_hospitals"))return [{on:enabled}];
    if(sql.includes("horama_paystack_test_patients")){
      const [id,created]=values;
      return [{ok:!!mark&&id===patient&&mark<=created}];
    }
    throw new Error("unexpected query: "+sql);
  }};
}
const at=(t)=>new Date(t);
const bill=(tx,opts={})=>runInHospital(hospital,()=>scope.fixtureBill(tx,opts.no??"INV-0001",opts.hn??"HRM-001",opts.patient??patient,opts.created??at("2027-01-01T11:00:00Z")));

(async()=>{
  // C1: an ordinary staging bill in a switched-on hospital is refused unless its patient is marked.
  assert.equal(await bill(fakeTx({mark:null})),false,"C1: unmarked patient's bill accepted");
  // Marked patient, bill created after the mark: accepted.
  assert.equal(await bill(fakeTx()),true);
  // Bill created before the mark (an existing real-looking bill): refused.
  assert.equal(await bill(fakeTx(),{created:at("2027-01-01T09:59:59Z")}),false,"C1: bill older than the mark accepted");
  // Another patient's bill: refused.
  assert.equal(await bill(fakeTx(),{patient:"patient-2"}),false);
  // Missing patient id or creation time (an old caller): refused, never assumed.
  assert.equal(await runInHospital(hospital,()=>scope.fixtureBill(fakeTx(),"INV-1","HRM-1")),false);
  // Hospital switched off: refused even for a marked patient.
  assert.equal(await bill(fakeTx({enabled:false})),false);
  // Second recheck: on staging a "CI-" invoice and hospital number prove nothing; the mark is still required.
  assert.equal(await bill(fakeTx({mark:null}),{no:"CI-1",hn:"CI-1"}),false,"C1: CI- prefixed staging bill accepted without a mark");
  assert.equal(await bill(fakeTx(),{no:"CI-1",hn:"CI-1",created:at("2027-01-01T09:00:00Z")}),false,"C1: CI- prefixed staging bill from before the mark accepted");
  assert.equal(await bill(fakeTx(),{no:"CI-1",hn:"CI-1"}),true,"a marked patient's later bill is fine whatever its number");
  // CI fixture bills still work by their CI- markers.
  assert.equal(await bill(fakeTx({db:"ci"}),{no:"CI-1",hn:"CI-1"}),true);
  assert.equal(await bill(fakeTx({db:"ci"})),false);
  assert.equal(await bill(fakeTx({db:"other"}),{no:"CI-1",hn:"CI-1"}),false,"CI- bills work only in the disposable CI database");
  console.log("PASS C1 Paystack TEST settles only marked fictional patients' bills created after the mark");

  // C3: checkout needs both switches; one alone offers nothing. Reconciliation is unaffected.
  const cases=[["on","on",true],["on","off",false],["off","on",false],["off","off",false]];
  for(const [auto,posting,expected] of cases){
    process.env.CLOUD_AUTO_PILOT=auto;process.env.CLOUD_TEST_INVOICE_POSTING=posting;
    assert.equal(scope.paystackFlags().complete,expected);
    assert.equal(scope.paystackFlags().partial,auto!==posting);
    assert.equal(await runInHospital(hospital,()=>scope.paystackTestHere(fakeTx())),expected,`C3: ${auto}/${posting}`);
    assert.equal(await runInHospital(hospital,()=>scope.paystackReconciliationHere(fakeTx())),true);
  }
  console.log("PASS C3 Paystack TEST switch combinations agree");
})().catch(e=>{console.error(e);process.exit(1);});
