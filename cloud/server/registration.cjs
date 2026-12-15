// Actual EMR candidate registration only. No legacy endpoint or global Prisma singleton.
const {randomUUID}=require("node:crypto");
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createRegistration(db,options){
 const context=createTenantContext(db,options);
 function field(value,max){if(typeof value!=="string"||!value.trim()||value.trim().length>max)throw new CloudError(400,"Invalid registration field");return value.trim();}
 return Object.freeze({
  register(auth,input){
   return context.run(auth,async(tx,scope)=>{
    if(!["STAFF","HOSPITAL_ADMIN"].includes(scope.role))throw new CloudError(403,"Insufficient registration permissions");
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["hospitalNumber","firstName","lastName"].includes(k)))throw new CloudError(400,"Invalid registration fields");
    const hospitalNumber=field(input.hospitalNumber,40).toUpperCase();
    if(!/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(hospitalNumber))throw new CloudError(400,"Invalid hospital number");
    const firstName=field(input.firstName,100),lastName=field(input.lastName,100);
    const [actor]=await tx.$queryRaw`SELECT cloud_core.registration_staff() AS id`;
    if(!actor?.id)throw new CloudError(403,"Active registration staff record required");
    try{
     return await tx.patient.create({data:{id:randomUUID(),hospitalId:scope.hospitalId,hospitalNumber,firstName,lastName,registeredById:actor.id},select:{id:true,hospitalNumber:true,firstName:true,lastName:true}});
    }catch(e){if(e.code==="P2002")throw new CloudError(409,"Hospital number already registered");throw e;}
   });
  }
 });
}
module.exports={createRegistration};
