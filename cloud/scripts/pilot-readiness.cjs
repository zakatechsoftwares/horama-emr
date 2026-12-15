// 085: status report only, not a deployment command or a substitute for sign-off.
const fs=require("node:fs"),path=require("node:path");
const required=["isolatedStaging","realOAuth","adminMfa","externalPayments","clinicalCompleteness","tenantSecurity","backupRecovery","clinicalExport","pilotConsent"];
function evaluate(doc){
 if(!doc||doc.version!==1||doc.phase!==85||!Array.isArray(doc.checks)||doc.checks.length!==required.length||new Set(doc.checks.map(x=>x.id)).size!==required.length||required.some(id=>!doc.checks.some(x=>x.id===id)))throw Error("Invalid pilot checklist");
 const missing=doc.checks.filter(c=>c.state!=="VERIFIED"||typeof c.evidence!=="string"||!c.evidence.trim()).map(x=>x.id);
 if(typeof doc.pilotHospital!=="string"||!doc.pilotHospital.trim())missing.push("namedHospital");
 if(typeof doc.releaseCommit!=="string"||!(/^[a-f0-9]{40}$/).test(doc.releaseCommit))missing.push("releaseCommit");
 return {status:missing.length?"BLOCKED":"REVIEW_REQUIRED",missing,deployAuthorized:false};
}
if(require.main===module){const doc=JSON.parse(fs.readFileSync(path.join(__dirname,"../pilot-readiness.json"),"utf8"));const result=evaluate(doc);console.log(JSON.stringify(result));if(process.argv.includes("--require-release")||result.status!=="BLOCKED")process.exitCode=1;}
module.exports={evaluate};
