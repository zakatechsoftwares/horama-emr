const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createTheatreRehearsal(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre rehearsal permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22P02","23514"].includes(c))throw new CloudError(400,"Invalid rehearsal fields");if(c==="23505")throw new CloudError(409,"Theatre rehearsal stage conflict");}throw e;}}
 return Object.freeze({
 record(auth,c,stage,payload,requestId){return ctx.run(auth,tx=>{if(!payload||typeof payload!=="object"||Array.isArray(payload)||typeof requestId!=="string"||!UUID.test(requestId))throw new CloudError(400,"Invalid payload or request ID");const json=JSON.stringify(payload);if(Buffer.byteLength(json)>50000)throw new CloudError(400,"Payload too large");return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_theatre_rehearsal(${text(c,128)},${text(stage,32)},${json}::jsonb,${requestId}::uuid) AS result`);});},
 read(auth,c){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_theatre_rehearsal(${text(c,128)}) AS result`));}
 });
}
module.exports={createTheatreRehearsal};
