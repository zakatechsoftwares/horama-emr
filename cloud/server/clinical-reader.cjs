// Candidate read repository; deliberately no write, raw query or unscoped delegate exports.
const {CloudError,createTenantContext}=require("./tenant-context.cjs");
function createClinicalReader(db,options){
 const context=createTenantContext(db,options);
 const patientFields={id:true,hospitalNumber:true,firstName:true,lastName:true};
 function input(id){if(typeof id!=="string"||id.length<1||id.length>128)throw new CloudError(400,"Invalid record ID");return id;}
 const findPatient=async(tx,scope,id)=>{
  const patient=await tx.patient.findUnique({where:{hospitalId_id:{hospitalId:scope.hospitalId,id:input(id)}},select:patientFields});
  if(!patient)throw new CloudError(404,"Patient not found");
  return patient;
 };
 return Object.freeze({
  listPatients(auth){
   return context.run(auth,(tx,s)=>tx.patient.findMany({where:{hospitalId:s.hospitalId},select:patientFields,orderBy:[{hospitalNumber:"asc"},{id:"asc"}],take:100}));
  },
  getPatient(auth,id){return context.run(auth,(tx,s)=>findPatient(tx,s,id));},
  findByHospitalNumber(auth,number){
   return context.run(auth,async(tx,s)=>{
    const p=await tx.patient.findUnique({where:{hospitalId_hospitalNumber:{hospitalId:s.hospitalId,hospitalNumber:input(number)}},select:patientFields});
    if(!p)throw new CloudError(404,"Patient not found");return p;
   });
  },
  listVisits(auth,id){
   return context.run(auth,async(tx,s)=>{
    await findPatient(tx,s,id);
    return tx.visit.findMany({where:{hospitalId:s.hospitalId,patientId:id},select:{id:true,patientId:true,queueNumber:true},orderBy:{id:"asc"},take:100});
   });
  },
  listEncounters(auth,id){
   return context.run({...auth,role:"CLINICIAN"},async(tx,s)=>{
    await findPatient(tx,s,id);
    return tx.encounter.findMany({where:{hospitalId:s.hospitalId,patientId:id},select:{id:true,patientId:true,visitId:true,status:true},orderBy:{id:"asc"},take:100});
   });
  }
 });
}
module.exports={createClinicalReader};
