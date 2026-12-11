// Read-only inventory of migration SQL. Flags candidates for manual review,
// not a complete SQL parser or proof of equivalence.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve("packages/emr-backend/prisma/migrations");
const rules = {
  extension: /\b(?:CREATE|ALTER|DROP)\s+EXTENSION\b/i,
  trigger: /\b(?:CREATE|ALTER|DROP)\s+(?:CONSTRAINT\s+)?TRIGGER\b/i,
  routine: /\b(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b/i,
  view: /\b(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\b/i,
  rls: /\b(?:CREATE|ALTER|DROP)\s+POLICY\b|\bROW\s+LEVEL\s+SECURITY\b/i,
  privileges: /\b(?:GRANT|REVOKE)\s+/i,
  dataChange: /\bINSERT\s+INTO\b|\bUPDATE\s+(?:"[^"]+"|[a-z_][a-z0-9_]*)\s+SET\b|\bDELETE\s+FROM\b|\bTRUNCATE\b/i,
  checkConstraint: /\bCHECK\s*\(/i,
  customIndex: /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b[\s\S]*?\bWHERE\b[^;]*;/i,
  dynamicSql: /\bDO\s+\$|\bEXECUTE\s+/i,
  destructiveDDL: /\bDROP\s+(?:TABLE|TYPE|COLUMN)\b/i,
};
const files = fs.readdirSync(root).sort().map(name=>path.join(root,name,"migration.sql")).filter(p=>fs.existsSync(p));
const report = { migrationCount: files.length, candidates: [] };
for(const file of files){
 const sql=fs.readFileSync(file,"utf8").replace(/--[^\n]*|\/\*[\s\S]*?\*\//g," ");
 const flags=Object.entries(rules).filter(([,re])=>re.test(sql)).map(([name])=>name);
 if(flags.length) report.candidates.push({migration:path.basename(path.dirname(file)),flags});
}
console.log(JSON.stringify(report,null,2));
fs.mkdirSync("audit-output",{recursive:true});
fs.writeFileSync("audit-output/legacy-inventory.json",JSON.stringify(report,null,2)+"\n");
