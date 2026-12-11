const assert=require("node:assert/strict"),fs=require("node:fs");
const inventory=require("../model-ownership.json");
const schema=fs.readFileSync(inventory.source,"utf8");
const names=[...schema.matchAll(/^model (\w+) \{/gm)].map(m=>m[1]);
assert.equal(names.length,103);
assert.deepEqual(inventory.models.map(m=>m.model).sort(),names.sort());
assert.ok(inventory.models.every(m=>m.ownership==="HOSPITAL"&&m.status==="UNMIGRATED"));
console.log("[cloud-models] PASS inventory covers all 103 models; none claimed migrated");
