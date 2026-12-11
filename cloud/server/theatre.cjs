const {CloudError,createTenantContext}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createTheatre(db,options){
 const ctx=createTenantContext(db,options);
 function text(v,max){if(typeof v!=="string"||!v.trim()||v.length>max)throw new CloudError(400,"Invalid field");return v;}
 function id(v){return text(v,128);}
 function date(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new CloudError(400,"Explicit timezone-qualified time required");return v;}
 function shape(v,keys){if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new CloudError(400,"Unexpected theatre fields");}
 async function execute(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"Theatre permission denied");if(c==="P0002")throw new CloudError(404,"Eligible record not found");if(["22023","22007","22008","22P02"].includes(c))throw new CloudError(400,"Invalid input");if(c==="23505")throw new CloudError(409,"Theatre scheduling or documentation conflict");}throw e;}}
 return Object.freeze({
 book(auth,e,d){return ctx.run(auth,tx=>{shape(d,["roomId","serviceId","startAt","endAt","anaesthetistId","scrubNurseId","circulatingNurseId","requestId"]);if(typeof d.requestId!=="string"||!UUID.test(d.requestId))throw new CloudError(400,"Request UUID required");return execute(()=>tx.$queryRaw`SELECT cloud_emr.book_theatre(${id(e)},${id(d.roomId)},${id(d.serviceId)},${date(d.startAt)}::timestamptz,${date(d.endAt)}::timestamptz,${id(d.anaesthetistId)},${id(d.scrubNurseId)},${id(d.circulatingNurseId)},${d.requestId}::uuid) AS result`);});},
 preop(auth,c,d){return ctx.run(auth,tx=>{shape(d,["asaGrade","notes"]);if(d.asaGrade!=null)text(d.asaGrade,10);return execute(()=>tx.$queryRaw`SELECT cloud_emr.record_theatre_preop(${id(c)},${d.asaGrade??null}::text,${text(d.notes,12000)}) AS result`);});},
 read(auth,c){return ctx.run(auth,tx=>execute(()=>tx.$queryRaw`SELECT cloud_emr.read_theatre_case(${id(c)}) AS result`));}
 });
}
module.exports={createTheatre};
