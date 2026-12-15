// Isolated ANC candidate, using existing clinical records and explicit dating.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createANC(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function date(v){if(v==null)return null;if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new CloudError(400,"Calendar date required");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Unexpected ANC fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"ANC permission denied");if(c==="P0002")throw new CloudError(404,"Eligible ANC record not found");if(["22023","22003","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid ANC input");if(c==="23505")throw new CloudError(409,"Duplicate ANC booking or follow-up");}throw e;}}
 return Object.freeze({
 book(auth,enc,d){return ctx.run(auth,tx=>{shape(d,["gravida","para","miscarriages","livingChildren","lmp","edd","egaAtBooking"]);for(const k of ["gravida","para","miscarriages","livingChildren"])if(!Number.isInteger(d[k])||d[k]<0||d[k]>200)throw new CloudError(400,"Explicit obstetric counts required");if(d.egaAtBooking!=null&&(typeof d.egaAtBooking!=="string"||d.egaAtBooking.length>100))throw new CloudError(400,"Invalid documented gestation");return execute(()=>tx.$queryRaw`SELECT cloud_emr.book_anc(${id(enc)},${d.gravida}::int,${d.para}::int,${d.miscarriages}::int,${d.livingChildren}::int,${date(d.lmp)}::date,${date(d.edd)}::date,${d.egaAtBooking??null}::text) AS result`);});},
 followup(auth,b,d,requestId){return ctx.run(auth,tx=>{if(!d||typeof d!=="object"||Array.isArray(d)||typeof requestId!=="string"||!UUID.test(requestId))throw new CloudError(400,"Invalid follow-up request");return execute(()=>tx.$queryRaw`SELECT cloud_emr.add_anc_followup(${id(b)},${JSON.stringify(d)}::jsonb,${requestId}::uuid) AS result`);});},
 read(auth,b){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_anc(${id(b)}) AS result`));}
 });
}
module.exports={createANC};
