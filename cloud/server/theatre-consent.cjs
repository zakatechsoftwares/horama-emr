const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createTheatreConsent(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid consent field");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Unexpected consent fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Consent permission denied");if(c==="P0002")throw new CloudError(404,"Eligible case or consent not found");if(["22023","23514"].includes(c))throw new CloudError(400,"Invalid consent input");if(c==="23505")throw new CloudError(409,"Consent decision conflict");}throw e;}}
 return Object.freeze({
 draft(auth,c,d){return ctx.run(auth,tx=>{shape(d,["details","risks","alternatives","patientName","witnessName"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.draft_theatre_consent(${field(c,128)},${field(d.details,12000)},${field(d.risks,12000)},${field(d.alternatives,12000)},${field(d.patientName,250)},${d.witnessName==null?null:field(d.witnessName,250)}::text) AS result`);});},
 decide(auth,c,d){return ctx.run(auth,tx=>{shape(d,["decision","reference","notes"]);return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_theatre_consent_decision(${field(c,128)},${field(d.decision,30)},${d.reference==null?null:field(d.reference,250)}::text,${field(d.notes,4000)}) AS result`);});},
 read(auth,c){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_theatre_consent(${field(c,128)}) AS result`));}
 });
}
module.exports={createTheatreConsent};
