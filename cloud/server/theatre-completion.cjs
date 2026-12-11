const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createTheatreCompletion(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>50000)throw new CloudError(400,"Documentation too large");return s;}
 function request(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 function yes(v){if(v!==true)throw new CloudError(400,"Explicit confirmation required");return v;}
 function money(v){if(typeof v!=="string"||!/^\d{1,10}(?:\.\d{1,2})?$/.test(v))throw new CloudError(400,"Exact decimal amount required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre permission denied");if(c==="P0002")throw new CloudError(404,"Eligible record not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid documentation");if(c==="23505")throw new CloudError(409,"Theatre reconciliation conflict");}throw e;}}
 return Object.freeze({
 recovery(auth,c,stage,d,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_theatre_recovery(${id(c)},${id(stage)},${json(d)}::jsonb,${request(r)}::uuid) AS result`));},
 complete(auth,c,confirmed){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.complete_native_theatre(${id(c)},${yes(confirmed)}::boolean) AS result`));},
 readRecovery(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_native_recovery(${id(c)}) AS result`));},
 issue(auth,c,confirmed){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.issue_theatre_invoice(${id(c)},${yes(confirmed)}::boolean) AS result`));},
 settle(auth,i,amount,r){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.settle_theatre_cash(${id(i)},${money(amount)}::numeric,${request(r)}::uuid) AS result`));},
 invoice(auth,i){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_theatre_invoice(${id(i)}) AS result`));}
 });
}
module.exports={createTheatreCompletion};
