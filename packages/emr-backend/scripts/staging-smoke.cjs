// Run only in the private staging project against staging_runtime.
// Uses actual HTTP middleware and synthetic identities, without exposing credentials.
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { randomUUID, randomBytes } = require("node:crypto");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const url = new URL(process.env.DATABASE_URL || "");
if (process.env.STAGING_MODE !== "true" ||
    process.env.RAILWAY_PROJECT_ID !== "352c0475-0844-49d9-8e2f-a7130cfa86c5" ||
    process.env.RAILWAY_ENVIRONMENT_ID !== "8191156f-0889-4eac-b9ef-3872603d7832" ||
    url.hostname !== "postgres.railway.internal" || url.searchParams.get("schema") !== "staging_runtime") {
  throw new Error("Refusing smoke test outside staging_runtime");
}
const prisma = new PrismaClient();
const suffix = randomUUID();
const password = randomBytes(32).toString("hex");
const ids = [];
const port = 4012;
const base = "http://127.0.0.1:" + port;
let child;
async function request(path, status, token, method = "GET", body) {
  const response = await fetch(base + path, { method, headers: {
    ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(body ? { "Content-Type": "application/json" } : {})
  }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000) });
  assert.equal(response.status, status, method + " " + path);
  return response.json();
}
async function login(role) {
  const email = "smoke-" + role.toLowerCase() + "-" + suffix + "@example.invalid";
  const user = await prisma.user.create({ data: {
    staffId: "SMOKE-" + role + "-" + suffix, email, firstName: "Synthetic", lastName: "Smoke", role,
    passwordHash: await bcrypt.hash(password, 10)
  }});
  ids.push(user.id);
  const result = await request("/api/auth/login", 200, null, "POST", { email, password });
  assert.equal(result.user.role, role);
  assert.ok(result.accessToken);
  return result.accessToken;
}
async function main() {
  child = spawn(process.execPath, ["dist/index.js"], { env: {...process.env, PORT: String(port)}, stdio: ["ignore","inherit","inherit"] });
  let ready = false;
  for (let n=0;n<30;n++) {
    try { await request("/health",200); ready=true; break; } catch {}
    await new Promise(r=>setTimeout(r,500));
  }
  assert.ok(ready,"Test API did not start");
  const doctor=await login("DOCTOR"), physio=await login("PHYSIOTHERAPIST"), admin=await login("ADMIN"), cashier=await login("CASHIER");
  const missing="smoke-absent-"+suffix;
  for (const path of ["/api/fractures/patient/"+missing,"/api/physio/patient/"+missing,"/api/ortho-assessments/"+missing,"/api/implants/items"]) {
    await request(path,401);
    await request(path,403,cashier);
  }
  await request("/api/fractures/patient/"+missing,200,doctor);
  await request("/api/physio/patient/"+missing,200,physio);
  await request("/api/ortho-assessments/"+missing,404,doctor);
  await request("/api/implants/items",200,admin);
  await request("/api/implants/alerts",200,admin);
  await request("/api/implants/alerts",403,doctor);
  await request("/api/fractures/",403,cashier,"POST",{});
  await request("/api/fractures/",400,doctor,"POST",{});
  await request("/api/physio/",400,physio,"POST",{});
  await request("/api/ortho-assessments/",400,doctor,"POST",{});
  await request("/api/implants/items",403,doctor,"POST",{});
  await request("/api/implants/items",400,admin,"POST",{});
  console.log("[staging smoke] PASS: health, four role logins, specialist route access, denied access, invalid input");
}
main().catch(err=>{ console.error("[staging smoke] FAIL:",err.message);process.exitCode=1; }).finally(async()=>{
  if(child) child.kill("SIGTERM");
  try {
    await prisma.refreshToken.deleteMany({where:{userId:{in:ids}}});
    await prisma.auditLog.deleteMany({where:{userId:{in:ids}}});
    await prisma.user.deleteMany({where:{id:{in:ids}}});
  } catch(err) {console.error("[staging smoke] cleanup failed",err.message);process.exitCode=1;}
  await prisma.$disconnect();
});
