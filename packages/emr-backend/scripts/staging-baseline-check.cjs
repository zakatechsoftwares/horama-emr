// Candidate baseline verification: private staging only; no production migration changes.
const { spawnSync } = require("node:child_process");
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { createHash } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const url = new URL(process.env.DATABASE_URL || "");
if (process.env.STAGING_MODE !== "true" ||
    process.env.DEPLOYMENT_MODE !== "SINGLE_TENANT" ||
    process.env.RAILWAY_PROJECT_ID !== "352c0475-0844-49d9-8e2f-a7130cfa86c5" ||
    process.env.RAILWAY_ENVIRONMENT_ID !== "8191156f-0889-4eac-b9ef-3872603d7832" ||
    url.hostname !== "postgres.railway.internal" ||
    url.searchParams.get("schema") !== "staging_runtime") {
  throw new Error("Refusing baseline verification outside the dedicated staging runtime");
}
url.searchParams.set("schema", "staging_baseline_v1");
const env = { ...process.env, DATABASE_URL: url.toString() };
const snapshot = resolve("prisma/baseline-v1/schema.prisma");
const activeSchema = resolve("prisma/schema.prisma");
const dir = mkdtempSync(join(tmpdir(), "emr-baseline-"));
const tempSchema = join(dir, "schema.prisma");
const migrationDir = join(dir, "migrations", "20261210000000_baseline_v1");
function cli(args, capture = false) {
  const result = spawnSync("npx", ["--no-install", "prisma", ...args], {
    env, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"], timeout: 90000
  });
  if (result.status !== 0) {
    // Do not echo connection strings or SQL values from failed subprocesses.
    const code = (result.stderr || "").match(/\bP\d{4}\b/)?.[0] || "unknown";
    throw new Error("Prisma " + args.slice(0,2).join(" ") + " failed: exit " + result.status + ", code " + code);
  }
  return capture ? result.stdout : undefined;
}
async function verify() {
  try {
    copyFileSync(snapshot, tempSchema);
    mkdirSync(migrationDir, { recursive: true });
    writeFileSync(join(dir, "migrations", "migration_lock.toml"), 'provider = "postgresql"\n');
    const sql = cli(["migrate", "diff", "--from-empty", "--to-schema-datamodel", tempSchema, "--script"], true);
    if (!sql.includes("CREATE TABLE") || !sql.includes("anc_pelvic_assessments") || !sql.includes("implant_items")) {
      throw new Error("Generated baseline is incomplete");
    }
    const digest = createHash("sha256").update(sql).digest("hex");
    writeFileSync(join(migrationDir, "migration.sql"), sql);
    console.log("[baseline] Generated candidate SQL SHA256=" + digest);
    cli(["migrate", "deploy", "--schema", tempSchema]);
    console.log("[baseline] Migration deploy succeeded in staging_baseline_v1");
    cli(["migrate", "deploy", "--schema", tempSchema]);
    cli(["migrate", "status", "--schema", tempSchema]);
    cli(["migrate", "diff", "--from-schema-datasource", tempSchema, "--to-schema-datamodel", activeSchema, "--exit-code"]);
    const client = new PrismaClient({datasources:{db:{url:env.DATABASE_URL}}});
    try {
      const names = await client.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema = 'staging_baseline_v1' AND table_type = 'BASE TABLE'`;
      const tables = new Set(names.map(x=>x.table_name));
      for (const name of ["users","patients","anc_pelvic_assessments","fracture_records","physio_sessions","ortho_assessments","implant_items","_prisma_migrations"]) {
        if (!tables.has(name)) throw new Error("Missing baseline table: " + name);
      }
      const ledger = await client.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "staging_baseline_v1"."_prisma_migrations"`;
      if (ledger.length !== 1 || ledger[0].migration_name !== "20261210000000_baseline_v1" ||
          ledger[0].checksum !== digest || !ledger[0].finished_at || ledger[0].rolled_back_at) {
        throw new Error("Unexpected baseline migration ledger");
      }
      console.log("[baseline] PASS: " + (tables.size - 1) + " application tables, repeat deploy, matching ledger checksum, zero Prisma schema drift");
    } finally { await client.$disconnect(); }
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
verify().catch(error=>{console.error("[baseline] FAIL:",error.message);process.exitCode=1;});
