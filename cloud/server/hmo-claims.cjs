const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createHmoClaims(db,options){
 const ctx=createTenantContext(db,options);
 function field(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Invalid documentation");const s=JSON.stringify(v);if(Buffer.byteLength(s)>16000)throw new CloudError(400,"Documentation too large");return s;}
 function uuid(v){if(typeof v!=="string"||!UUID.test(v))throw new CloudError(400,"Request UUID required");return v;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"HMO permission denied");if(c==="P0002")throw new CloudError(404,"HMO record not found");if(["22023","22003","22007","22008","22P02","23514"].includes(c))throw new CloudError(400,"Invalid HMO documentation");if(c==="23505")throw new CloudError(409,"HMO record conflict");}throw e;}}
 function money(v){if(typeof v!=="string"||!/^\d{1,10}(?:\.\d{1,2})?$/.test(v))throw new CloudError(400,"Exact decimal required");return v;}
 function attemptNumber(v){if(!Number.isInteger(v)||v<1||v>100)throw new CloudError(400,"Valid current attempt required");return v;}
 return Object.freeze({
 stageAttempt(auth,c,attempt,s,r,n,amount=null){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.attest_hmo_claim_stage_attempt(${field(c,128)},${attemptNumber(attempt)}::int,${field(s,30)},${field(r,250)},${field(n,4000)},${amount===null?null:money(amount)}::numeric) AS result`));},
 partialApprovalAttempt(auth,c,attempt,amount,r,n){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.attest_hmo_partial_approval_attempt(${field(c,128)},${attemptNumber(attempt)}::int,${money(amount)}::numeric,${field(r,250)},${field(n,4000)}) AS result`));},
 partialApproval(auth,c,amount,r,n){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.attest_hmo_partial_approval(${field(c,128)},${money(amount)}::numeric,${field(r,250)},${field(n,4000)}) AS result`));},
 installment(auth,c,amount,r,n,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.record_hmo_installment(${field(c,128)},${money(amount)}::numeric,${field(r,250)},${field(n,4000)},${uuid(req)}::uuid) AS result`));},
 resubmit(auth,c,attempt,r,n,s){return ctx.run(auth,tx=>{if(!Number.isInteger(attempt)||attempt<1||attempt>99)throw new CloudError(400,"Current attempt required");return run(()=>tx.$queryRaw`SELECT cloud_emr.resubmit_hmo_claim(${field(c,128)},${attempt}::int,${field(r,250)},${field(n,4000)},${field(s,250)}) AS result`);});},
 revisions(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_hmo_claim_revisions(${field(c,128)}) AS result`));},
 draft(auth,i,e,r,n){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.draft_hmo_claim(${field(i,128)},${field(e,128)},${field(r,250)},${field(n,4000)}) AS result`));},
 stage(auth,c,s,r,n,amount=null){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.attest_hmo_claim_stage(${field(c,128)},${field(s,30)},${field(r,250)},${field(n,4000)},${amount===null?null:money(amount)}::numeric) AS result`));},
 read(auth,c){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.read_hmo_claim(${field(c,128)}) AS result`));},
 settle(auth,c,amount,r,n,req){return ctx.run(auth,tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.settle_hmo_claim(${field(c,128)},${money(amount)}::numeric,${field(r,250)},${field(n,4000)},${uuid(req)}::uuid) AS result`));},
 batch(auth,c,ids,req){return ctx.run(auth,tx=>{if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(v=>typeof v!=="string"||v.length<1||v.length>128))throw new CloudError(400,"Explicit claim IDs required");return run(()=>tx.$queryRaw`SELECT cloud_emr.prepare_hmo_claim_batch(${field(c,128)},${JSON.stringify(ids)}::jsonb,${uuid(req)}::uuid) AS result`);});}
 });
}
module.exports={createHmoClaims};
