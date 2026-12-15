// Use the compiled middleware with a deterministic query result. No network or real credentials.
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
const {subscriptionGate,socketAllowed} = require("../../packages/emr-backend/dist/lib/subscriptionGate");
function request(path) {
  return runInHospital(id, () => new Promise(resolve => {
    const res = {status(n){this.n=n;return this},set(){return this},append(){return this},
      json(){resolve(this.n)}};
    subscriptionGate({path},res,()=>resolve(200));
  }));
}
(async()=>{
  assert.equal(await request("/auth/login"),200);
  assert.equal(await socketAllowed(id),true);
  status="CANCELLED";
  for(const path of ["/auth/login","/auth/refresh","/patients","/billing","/users"]) {
    assert.equal(await request(path),cloud?402:200);
  }
  for(const path of ["/auth/logout","/verify/receipt","/cloud/admin-setup","/cloud/hospital"]) {
    assert.equal(await request(path),200);
  }
  assert.equal(await socketAllowed(id),!cloud);
  status="ERROR";
  assert.equal(await request("/patients"),cloud?503:200);
  assert.equal(await socketAllowed(id),!cloud);
  status="ACTIVE";
  assert.equal(await request("/patients"),200);
  if(!cloud) assert.equal(calls,0);
  console.log("PASS subscription middleware",cloud?"Cloud":"Enterprise");
})().catch(e=>{console.error(e);process.exitCode=1});
