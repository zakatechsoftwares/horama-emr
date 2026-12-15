// Isolated initial ANC assessment, actual-schema records, no automated clinical risk decision.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createAncAssessment(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid booking identifier");return v;}
 function object(v){return v&&typeof v==="object"&&!Array.isArray(v);}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"ANC assessment permission denied");if(c==="P0002")throw new CloudError(404,"Eligible ANC booking not found");if(["22023","22003","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid assessment field");if(c==="23505")throw new CloudError(409,"Initial assessment already recorded");}throw e;}}
 return Object.freeze({
 record(auth,b,d){return ctx.run(auth,tx=>{if(!object(d)||Object.keys(d).some(k=>!["medicalHistory","previousPregnancies","primaryAssessment"].includes(k))||!object(d.medicalHistory)||!Array.isArray(d.previousPregnancies)||d.previousPregnancies.length>100||!object(d.primaryAssessment))throw new CloudError(400,"History and primary assessment required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_anc_assessment(${id(b)},${JSON.stringify(d.medicalHistory)}::jsonb,${JSON.stringify(d.previousPregnancies)}::jsonb,${JSON.stringify(d.primaryAssessment)}::jsonb) AS result`);});},
 read(auth,b){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_anc_assessment(${id(b)}) AS result`));}
 });
}
module.exports={createAncAssessment};
