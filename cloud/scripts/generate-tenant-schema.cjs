// Generate a fresh candidate only; never apply it to an existing hospital DB.
const fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const baseline="cloud/prisma/enterprise-reference/baseline-v1/migrations/20261210000000_baseline_v1/migration.sql";
const original=fs.readFileSync(baseline,"utf8");
assert.equal(crypto.createHash("sha256").update(original).digest("hex"),"85db1ed9073a1149efe1f01e11ebb31d33c3e1e9a197f2b02f86974e021a34f5");
const inventory=require("../model-ownership.json");
const tables=new Set(),counts={tables:0,legacyForeignKeys:0,scopedUniqueIndexes:0,extraForeignKeys:0};
const q=s=>'"'+s.replaceAll('"','""')+'"';
let sql=original.replace(/CREATE TABLE "([^"]+)" \(([\s\S]*?)\n\);/g,(_,table,body)=>{
 assert.ok(!tables.has(table)&&!body.includes('"hospital_id"'));
 assert.ok(/PRIMARY KEY \("id"\)\s*$/.test(body));
 tables.add(table);counts.tables++;
 return 'CREATE TABLE '+q(table)+' (\n    "hospital_id" UUID NOT NULL,'+body+',\n    UNIQUE ("hospital_id", "id"),\n    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT\n);';
});
assert.equal(counts.tables,103);
assert.deepEqual([...tables].sort(),inventory.models.map(m=>m.table).sort());
sql=sql.replace(/^CREATE UNIQUE INDEX "([^"]+)" ON "([^"]+)"\(("[^"]+"(?:, "[^"]+")*)\);$/gm,(_,name,table,cols)=>{
 assert.ok(tables.has(table));counts.scopedUniqueIndexes++;
 return 'CREATE UNIQUE INDEX '+q(name)+' ON '+q(table)+'("hospital_id", '+cols+');';
});
assert.equal(counts.scopedUniqueIndexes,54);
sql=sql.replace(/^ALTER TABLE "([^"]+)" ADD CONSTRAINT "([^"]+)" FOREIGN KEY \("([^"]+)"\) REFERENCES "([^"]+)"\("id"\) ON DELETE (CASCADE|SET NULL|RESTRICT) ON UPDATE CASCADE;$/gm,(_,table,name,col,target,action)=>{
 assert.ok(tables.has(table)&&tables.has(target));counts.legacyForeignKeys++;
 // PostgreSQL 18 supports SET NULL of only the nullable legacy reference.
 // Never cascade changes to a tenant identifier.
 return 'ALTER TABLE '+q(table)+' ADD CONSTRAINT '+q(name)+' FOREIGN KEY ("hospital_id", '+q(col)+') REFERENCES '+q(target)+'("hospital_id", "id") ON DELETE '+action+(action==="SET NULL"?' ('+q(col)+')':'')+' ON UPDATE RESTRICT;';
});
assert.equal(counts.legacyForeignKeys,222);
// Additional known unmodeled scalar references. Review remaining JSON/array references separately.
for(const [table,col,target] of [["admissions","encounterId","encounters"],["investigation_images","investigationId","investigations"],["voluson_scans","matchedInvestigationId","investigations"],["lab_report_prints","patientId","patients"],["lab_report_prints","printedById","users"]]){
 sql+='\nALTER TABLE '+q(table)+' ADD FOREIGN KEY ("hospital_id", '+q(col)+') REFERENCES '+q(target)+'("hospital_id","id") ON DELETE RESTRICT ON UPDATE RESTRICT;';
 counts.extraForeignKeys++;
}
sql+='\nALTER TABLE "visits" ADD UNIQUE ("hospital_id","id","patientId");\nALTER TABLE "encounters" ADD UNIQUE ("hospital_id","id","patientId");\nALTER TABLE "encounters" ADD FOREIGN KEY ("hospital_id","visitId","patientId") REFERENCES "visits"("hospital_id","id","patientId") ON DELETE SET NULL ("visitId") ON UPDATE RESTRICT;\nALTER TABLE "admissions" ADD FOREIGN KEY ("hospital_id","encounterId","patientId") REFERENCES "encounters"("hospital_id","id","patientId") ON DELETE RESTRICT ON UPDATE RESTRICT;\n';
counts.extraForeignKeys+=2;
// No application access by default. Only an explicit CI read-only pilot projection.
for(const table of tables){
 sql+='\nALTER TABLE '+q(table)+' ENABLE ROW LEVEL SECURITY;\nALTER TABLE '+q(table)+' FORCE ROW LEVEL SECURITY;\nREVOKE ALL ON '+q(table)+' FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;\n';
}
for(const [table,cols,role] of [["patients",'"id","hospitalNumber","firstName","lastName"',null],["visits",'"id","patientId","queueNumber"',null],["encounters",'"id","patientId","visitId","status"',"CLINICIAN"]]){
 sql+='\nCREATE POLICY candidate_read ON '+q(table)+' FOR SELECT TO zak_cloud_runtime USING ("hospital_id"=cloud_core.context_hospital() AND cloud_core.clinical_access('+(role?"'"+role+"'":"") +'));\nGRANT SELECT('+cols+') ON '+q(table)+' TO zak_cloud_runtime;\n';
}
const out='-- GENERATED: disposable candidate only. No live migration.\nBEGIN;\nCREATE SCHEMA cloud_emr AUTHORIZATION zak_cloud_owner;\nSET LOCAL ROLE zak_cloud_owner;\nSET LOCAL search_path=cloud_emr,pg_catalog;\nREVOKE ALL ON SCHEMA cloud_emr FROM PUBLIC;\nGRANT USAGE ON SCHEMA cloud_emr TO zak_cloud_runtime;\n'+sql+'\nCOMMIT;\n';
fs.mkdirSync("audit-output",{recursive:true});
fs.writeFileSync("audit-output/cloud-emr-candidate.sql",out);
fs.writeFileSync("audit-output/cloud-emr-candidate-counts.json",JSON.stringify(counts,null,2)+"\n");
console.log("[cloud-schema] generated "+JSON.stringify(counts));
