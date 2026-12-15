// Disposable scheduled whole-unit MAR; no medication advice or automatic administration.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createMAR(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid MAR fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"MAR permission denied");if(c==="P0002")throw new CloudError(404,"Eligible MAR record not found");if(["22023","22003","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid MAR input");if(c==="23505")throw new CloudError(409,"Duplicate or insufficient supply");}throw e;}}
 return Object.freeze({
 schedule(auth,line,d){return ctx.run(auth,tx=>{shape(d,["doses"]);if(!Array.isArray(d.doses)||d.doses.length<1||d.doses.length>100)throw new CloudError(400,"Explicit schedule required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.schedule_mar(${id(line)},${JSON.stringify(d.doses)}::jsonb) AS result`);});},
 receive(auth,dispense){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.receive_mar_supply(${id(dispense)}) AS result`));},
 record(auth,dose,d){return ctx.run(auth,tx=>{shape(d,["status","dispenseId","note"]);if(!["GIVEN","MISSED","REFUSED"].includes(d.status)||typeof d.note!=="string"||d.note.length>4000)throw new CloudError(400,"Invalid MAR documentation");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_mar_dose(${id(dose)},${d.status},${d.dispenseId==null?null:id(d.dispenseId)}::text,${d.note}) AS result`);});},
 read(auth,admission){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_mar(${id(admission)}) AS result`));}
 });
}
module.exports={createMAR};
