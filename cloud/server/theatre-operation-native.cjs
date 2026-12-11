const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createNativeOperation(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid case");return v;}
 function json(d){if(!d||typeof d!=="object"||Array.isArray(d))throw new CloudError(400,"Documentation object required");const s=JSON.stringify(d);if(Buffer.byteLength(s)>60000)throw new CloudError(400,"Documentation too large");return s;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre permission denied");if(c==="P0002")throw new CloudError(404,"Assigned case not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Operative documentation conflict");}throw e;}}
 return Object.freeze({
 outcome(auth,c,d){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_native_operative_outcome(${id(c)},${json(d)}::jsonb) AS result`));},
 signOut(auth,c,d){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.native_theatre_sign_out(${id(c)},${json(d)}::jsonb) AS result`));},
 read(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_operative_outcome(${id(c)}) AS result`));}
 });
}
module.exports={createNativeOperation};
