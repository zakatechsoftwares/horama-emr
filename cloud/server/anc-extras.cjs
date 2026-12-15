const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createAncExtras(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Permission denied");if(c==="P0002")throw new CloudError(404,"Record not found");if(["22023","22003","22P02"].includes(c))throw new CloudError(400,"Invalid input");if(c==="23505")throw new CloudError(409,"Already recorded");}throw e;}}
 return Object.freeze({
 pelvic(auth,b,d){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.record_anc_pelvic(${id(b)},${JSON.stringify(d)}::jsonb) AS result`));},
 fetuses(auth,b,d){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.record_anc_fetuses(${id(b)},${JSON.stringify(d)}::jsonb) AS result`));},
 fee(auth,b,plan){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.issue_anc_booking_fee(${id(b)},${id(plan)}) AS result`));},
 read(auth,b){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_anc_extras(${id(b)}) AS result`));}
 });
}
module.exports={createAncExtras};
