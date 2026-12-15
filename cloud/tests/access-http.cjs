// Use the compiled middleware with a deterministic query result. No network or real credentials.
// Cloud: FULL (trial/paid/grace) → everything; READ_ONLY (plan ended) → reads, sign-in and printing only;
// BLOCKED (suspended) → nothing but sign-out. Enterprise: never consulted.
const assert = require("node:assert/strict");
const cloud = process.argv[2] !== "enterprise";
process.env.CLOUD_TENANT_MODE = cloud ? "on" : "off";
process.env.CLOUD_SUBSCRIPTION_MODE = "enforce";
const {runInHospital,currentHospital} = require("../../packages/emr-backend/dist/lib/tenant");
const id = "10000000-0000-4000-8000-000000000001";
let status = "ACTIVE", calls = 0;
const key = require.resolve("../../packages/emr-backend/dist/lib/prisma");
require.cache[key] = {loaded:true, exports:{__esModule:true, default:{
  async $queryRaw() {
    calls++;
    assert.equal(currentHospital(),id);
    if (status === "ERROR") throw Error("unavailable");
    return [{period:{status, asOf:"2026-12-15T00:00:00Z",end:"2026-12-16T00:00:00Z"}}];
  }
}}};
const {subscriptionGate,socketAllowed,resetAccessCache} = require("../../packages/emr-backend/dist/lib/subscriptionGate");
function request(method, path) {
  return runInHospital(id, () => new Promise(resolve => {
    const headers = {};
    const res = {status(n){this.n=n;return this},set(k,v){if(typeof k==="string")headers[k]=v;return this},append(){return this},
      json(){resolve({code:this.n,headers})}};
    subscriptionGate({method,path},res,()=>resolve({code:200,headers}));
  }));
}
const code = async (m,p) => (await request(m,p)).code;
const as = s => { status = s; resetAccessCache(); };
(async()=>{
  as("ACTIVE");
  assert.equal(await code("POST","/patients"),200);
  assert.equal(await socketAllowed(id),true);
  // Remembered for a minute: a second request does not query again.
  const before = calls; await code("GET","/patients"); await code("POST","/billing");
  if (cloud) assert.equal(calls,before);

  as("CANCELLED");
  for (const path of ["/cloud/administration/export","/cloud/administration/offboarding"])
    assert.equal(await code("POST",path),200);
  assert.equal(await code("POST","/cloud/administration/offboarding/other"),cloud?402:200);
  for (const [m,p] of [["GET","/patients"],["GET","/investigations"],["POST","/auth/login"],["POST","/auth/refresh"],
    ["POST","/auth/heartbeat"],["POST","/auth/change-password"],["POST","/investigations/report-prints"],["POST","/auth/logout"]])
    assert.equal(await code(m,p),200,`${m} ${p} stays open in read-only`);
  for (const [m,p] of [["POST","/patients"],["PUT","/billing/x"],["PATCH","/users/x"],["DELETE","/wards/x"]])
    assert.equal(await code(m,p),cloud?402:200,`${m} ${p} refused in read-only`);
  if (cloud) assert.equal((await request("GET","/patients")).headers["X-Hospital-Access"],"read-only");
  assert.equal(await socketAllowed(id),true);

  as("UNAVAILABLE");
  assert.equal(await code("POST","/cloud/administration/export"),cloud?402:200);
  for (const [m,p] of [["GET","/patients"],["POST","/auth/login"],["POST","/patients"]])
    assert.equal(await code(m,p),cloud?402:200);
  for (const [m,p] of [["POST","/auth/logout"],["GET","/verify/receipt"],["POST","/cloud/admin-setup"],["GET","/cloud/hospital"]])
    assert.equal(await code(m,p),200);
  assert.equal(await socketAllowed(id),!cloud);

  as("ERROR");
  assert.equal(await code("GET","/patients"),cloud?503:200);
  assert.equal(await socketAllowed(id),!cloud);

  as("ACTIVE");
  assert.equal(await code("POST","/patients"),200);
  if(!cloud) assert.equal(calls,0);
  console.log("PASS subscription middleware",cloud?"Cloud":"Enterprise");
})().catch(e=>{console.error(e);process.exitCode=1});

const {cloudFilePolicy}=require("../../packages/emr-backend/dist/lib/cloudFiles");
function fileCheck(path,type="application/json"){
 let result=0;
 cloudFilePolicy({path,headers:{"content-type":type}},{status(n){result=n;return this},json(){}},()=>{result=200});
 return result;
}
for(const path of ["/patient-documents","/PATIENT-DOCUMENTS/patient/x","/operation-notes/x/images/","/requisitions/123/upload-receipt","/investigations/x/upload-image","/investigations/x/inline-image/y"])
 assert.equal(fileCheck(path),cloud?403:200,path);
assert.equal(fileCheck("/other","multipart/form-data; boundary=test"),cloud?403:200);
for(const path of ["/operation-notes","/requisitions","/investigations/report-prints","/patients","/certificates"])
 assert.equal(fileCheck(path),200,path);
console.log("PASS file policy",cloud?"Cloud":"Enterprise");
