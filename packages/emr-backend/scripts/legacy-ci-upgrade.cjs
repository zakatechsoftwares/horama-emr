// This file is for GitHub Actions only. Never use to upgrade a hospital database.
const fs=require("node:fs");
const {execFileSync}=require("node:child_process");
const assert=require("node:assert/strict");
const path=require("node:path");
const root=process.cwd();
const u=new URL(process.env.DATABASE_URL||"");
assert.ok(process.env.GITHUB_ACTIONS==="true"&&process.env.EMR_DISPOSABLE_CI==="true"&&u.hostname==="127.0.0.1"&&u.port==="5432"&&u.pathname==="/emr_ci"&&u.searchParams.get("schema")==="public","Disposable database only");
const kind=process.env.LEGACY_SCHEMA_KIND;
assert.ok(["standard","specialist"].includes(kind));
const legacy=path.join(root,"packages/emr-backend/prisma/legacy-fixtures/"+kind+".prisma");
const target=path.join(root,"packages/emr-backend/prisma/schema.prisma");
const output=path.join(root,"audit-output");
fs.mkdirSync(output,{recursive:true});
const env={...process.env,PGPASSWORD:decodeURIComponent(u.password)};
function prisma(args){return execFileSync("npx",["--no-install","prisma",...args],{encoding:"utf8",env,maxBuffer:20*1024*1024});}
function sql(s){execFileSync("psql",["-X","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p","5432","-U",decodeURIComponent(u.username),"-d","emr_ci"],{input:s,encoding:"utf8",env,stdio:["pipe","inherit","inherit"]});}
const initial=prisma(["migrate","diff","--from-empty","--to-schema-datamodel",legacy,"--script"]);
sql(initial);
sql(fs.readFileSync("packages/emr-backend/scripts/legacy-ci-fixture.sql","utf8"));
const upgrade=prisma(["migrate","diff","--from-schema-datamodel",legacy,"--to-schema-datamodel",target,"--script"]);
fs.writeFileSync(path.join(output,kind+"-schema-upgrade.sql"),upgrade);
// Review destructive or data-dependent changes rather than executing automatically.
const risky=/\bDROP\s+(TABLE|COLUMN|TYPE|SCHEMA)\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bALTER\s+COLUMN\b[\s\S]*?\bTYPE\b/i;
if(risky.test(upgrade)){
 console.log("[legacy] REVIEW REQUIRED: generated upgrade contains potentially destructive or type-changing DDL");
 throw Error("Unsafe automatic upgrade candidate; inspect artifact");
}
sql("BEGIN;\n"+upgrade+"\nCOMMIT;");
console.log("[legacy] PASS non-destructive schema transition for "+kind);
// The two schema snapshots already contain these tables. Emulate older missing
// data backfills by running only the historical DML against synthetic rows.
const claim=fs.readFileSync("packages/emr-backend/prisma/migrations/20260915185946_add_insurance_claim_lines/migration.sql","utf8");
const image=fs.readFileSync("packages/emr-backend/prisma/migrations/20261203120000_investigation_images/migration.sql","utf8");
const claims=claim.slice(claim.indexOf('INSERT INTO "insurance_claim_lines"'));
const images=image.slice(image.indexOf('INSERT INTO "investigation_images"'));
assert.ok(claims.startsWith("INSERT INTO")&&images.startsWith("INSERT INTO"));
sql("BEGIN;\n"+claims+"\n"+images+"\nCOMMIT;");
sql("BEGIN;\n"+claims+"\n"+images+"\nCOMMIT;");
sql(fs.readFileSync("packages/emr-backend/scripts/legacy-ci-verify.sql","utf8"));
console.log("[legacy] PASS repeat backfill, patient/encounter, invoice balance, claim uniqueness and image preservation");
prisma(["migrate","diff","--from-schema-datasource",target,"--to-schema-datamodel",target,"--exit-code"]);
console.log("[legacy] PASS zero Prisma-detectable schema drift");
