// New candidate registration workflow. Deliberately free check-in only; no financial mutation.
const {randomUUID}=require("node:crypto");
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createFrontDesk(db,options){
 const ctx=createTenantContext(db,options);
 const strings={firstName:100,lastName:100,phone:40,email:254,address:500,city:100,state:100,nextOfKinFirstName:100,nextOfKinLastName:100,nextOfKinPhone:40,nextOfKinRelationship:100};
 const keys=Object.keys(strings).concat(["dob","dobEstimated","gender"]);
 function validateObject(input,allowed){if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))throw new CloudError(400,"Invalid request fields");}
 function optionalText(v,max){if(v===undefined||v===null||v==="")return null;if(typeof v!=="string"||v.trim().length>max)throw new CloudError(400,"Invalid demographic field");return v.trim()||null;}
 function demographics(input){
  validateObject(input,keys);
  const v=Object.fromEntries(Object.entries(strings).map(([k,max])=>[k,optionalText(input[k],max)]));
  if(!v.firstName||!v.lastName)throw new CloudError(400,"Patient names required");
  if(v.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))throw new CloudError(400,"Invalid email");
  if(input.gender!=null&&!["MALE","FEMALE","OTHER"].includes(input.gender))throw new CloudError(400,"Invalid recorded gender");
  if(input.dobEstimated!==undefined&&typeof input.dobEstimated!=="boolean")throw new CloudError(400,"Invalid estimated-date flag");
  let dob=null;
  if(input.dob!=null){if(typeof input.dob!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(input.dob))throw new CloudError(400,"Invalid date of birth");dob=new Date(input.dob+"T00:00:00Z");if(!Number.isFinite(dob.getTime())||dob.toISOString().slice(0,10)!==input.dob||dob>new Date())throw new CloudError(400,"Invalid date of birth");}
  if(input.dobEstimated&&!dob)throw new CloudError(400,"Estimated date required");
  return {...v,dob,dobEstimated:input.dobEstimated===true,gender:input.gender??null};
 }
 async function actor(tx,s){if(!["STAFF","HOSPITAL_ADMIN"].includes(s.role))throw new CloudError(403,"Insufficient front-desk permissions");const [r]=await tx.$queryRaw`SELECT cloud_core.registration_staff() AS id`;if(!r?.id)throw new CloudError(403,"Active registration staff required");return r.id;}
 async function next(tx,hospitalId,key){
  const [r]=await tx.$queryRaw`INSERT INTO cloud_core.registration_counters(hospital_id,counter_key,last_number) VALUES (${hospitalId}::uuid,${key},1) ON CONFLICT(hospital_id,counter_key) DO UPDATE SET last_number=cloud_core.registration_counters.last_number+1 RETURNING last_number`;
  return r.last_number;
 }
 return Object.freeze({
  register(auth,input){
   return ctx.run(auth,async(tx,s)=>{
    const staff=await actor(tx,s),v=demographics(input);
    // Reserved auto-number namespace. Imports/manual numbering require a separate reviewed procedure.
    const n=await next(tx,s.hospitalId,"PATIENT"),number="ZC-"+String(n).padStart(8,"0");
    const rows=await tx.$queryRaw`INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName",dob,"dobEstimated",gender,phone,email,address,city,state,"nextOfKinFirstName","nextOfKinLastName","nextOfKinPhone","nextOfKinRelationship","registeredById","updatedAt") VALUES (${s.hospitalId}::uuid,${randomUUID()},${number},${v.firstName},${v.lastName},${v.dob}::timestamp,${v.dobEstimated},${v.gender}::cloud_emr."Gender",${v.phone},${v.email},${v.address},${v.city},${v.state},${v.nextOfKinFirstName},${v.nextOfKinLastName},${v.nextOfKinPhone},${v.nextOfKinRelationship},${staff},now() AT TIME ZONE 'UTC') RETURNING id,"hospitalNumber","firstName","lastName"`;
    return rows[0];
   });
  },
  checkIn(auth,input){
   return ctx.run(auth,async(tx,s)=>{
    const staff=await actor(tx,s);
    validateObject(input,["patientId","registrationServiceId"]);
    const patientId=optionalText(input.patientId,128),serviceId=optionalText(input.registrationServiceId,128);
    if(!patientId||!serviceId)throw new CloudError(400,"Patient and explicit registration service required");
    const patient=await tx.patient.findUnique({where:{hospitalId_id:{hospitalId:s.hospitalId,id:patientId}},select:{id:true}});
    if(!patient)throw new CloudError(404,"Patient not found");
    const [service]=await tx.$queryRaw`SELECT id,price FROM cloud_emr.services WHERE hospital_id=${s.hospitalId}::uuid AND id=${serviceId}`;
    if(!service)throw new CloudError(400,"Active registration service required");
    if(!service.price.equals(0))throw new CloudError(409,"Registration billing is not enabled for fee-bearing services");
    const [day]=await tx.$queryRaw`SELECT to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM-DD') AS day`;
    const queue=await next(tx,s.hospitalId,"VISIT:"+day.day);
    try{
     return (await tx.$queryRaw`INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","checkedInById","queueNumber","visitDate","updatedAt",registration_service_id) VALUES (${s.hospitalId}::uuid,${randomUUID()},${patientId},${staff},${queue},now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC',${serviceId}) RETURNING id,"patientId","queueNumber"`)[0];
    }catch(e){if(e.code==="P2010"&&String(e.meta?.code)==="23505")throw new CloudError(409,"Active check-in or queue number already exists");throw e;}
   });
  }
 });
}
module.exports={createFrontDesk};
