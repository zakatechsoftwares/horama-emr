const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createHmoConfiguration(db,options){
 const ctx=createTenantContext(db,options);
 function id(v){if(typeof v!=="string"||!v.trim()||v.length>128)throw new CloudError(400,"Invalid identifier");return v;}
 function revision(v){if(!Number.isInteger(v)||v<0||v>2147483646)throw new CloudError(400,"Valid revision required");return v;}
 function json(v){if(!v||typeof v!=="object"||Array.isArray(v))throw new CloudError(400,"Configuration object required");const s=JSON.stringify(v);if(Buffer.byteLength(s)>10000)throw new CloudError(400,"Configuration too large");return s;}
 async function run(op){try{return (await op())[0].result;}catch(e){if(e.code==="P2010"){const c=String(e.meta?.code);if(c==="42501")throw new CloudError(403,"HMO administration denied");if(c==="P0002")throw new CloudError(404,"Configuration not found");if(["22023","22003","22P02","23514"].includes(c))throw new CloudError(400,"Invalid configuration");if(c==="23505")throw new CloudError(409,"Configuration conflict");}throw e;}}
 const authz=(auth,write)=>({...auth,role:"HOSPITAL_ADMIN",write});
 return Object.freeze({
 company(auth,c,r,d){return ctx.run(authz(auth,true),tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.configure_hmo_company(${c===null?null:id(c)}::text,${revision(r)}::int,${json(d)}::jsonb) AS result`));},
 plan(auth,c,p,r,d){return ctx.run(authz(auth,true),tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.configure_hmo_plan(${id(c)},${p===null?null:id(p)}::text,${revision(r)}::int,${json(d)}::jsonb) AS result`));},
 list(auth){return ctx.run(authz(auth,false),tx=>run(()=>tx.$queryRaw`SELECT cloud_emr.list_hmo_configuration() AS result`));}
 });
}
module.exports={createHmoConfiguration};
