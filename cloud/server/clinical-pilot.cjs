// Minimal pilot, never mount in legacy EMR. Hospital identity comes from verified context only.
const {CloudError}=require("./tenant-context.cjs");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(value){if(typeof value!=="string"||!UUID.test(value))throw new CloudError(400,"Invalid record identifier");return value;}
function body(req,keys){
 if(!req.body||typeof req.body!=="object"||Array.isArray(req.body)||Object.keys(req.body).some(k=>!keys.includes(k)))throw new CloudError(400,"Invalid request fields");
 return req.body;
}
function text(v,max){if(typeof v!=="string"||v.trim().length===0||v.trim().length>max)throw new CloudError(400,"Invalid required text");return v.trim();}
function allow(scope,roles){if(!roles.includes(scope.role))throw new CloudError(403,"Insufficient clinical permissions");}
function installClinicalPilot(app,route){
 app.get("/patients",route({},async(tx)=>{
   return tx.$queryRaw`SELECT id,hospital_number,first_name,last_name FROM cloud_clinical.patients ORDER BY hospital_number LIMIT 100`;
 }));
 app.get("/patients/:id",route({},async(tx,scope,req)=>{
   const id=uuid(req.params.id);
   const rows=await tx.$queryRaw`SELECT id,hospital_number,first_name,last_name FROM cloud_clinical.patients WHERE id=${id}::uuid`;
   if(rows.length!==1)throw new CloudError(404,"Patient not found");
   return rows[0];
 }));
 app.post("/patients",route({status:201},async(tx,scope,req)=>{
   allow(scope,["STAFF","HOSPITAL_ADMIN"]);
   const b=body(req,["hospitalNumber","firstName","lastName"]);
   const number=text(b.hospitalNumber,40).toUpperCase();
   if(!/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(number))throw new CloudError(400,"Invalid hospital number");
   const first=text(b.firstName,100),last=text(b.lastName,100);
   const rows=await tx.$queryRaw`INSERT INTO cloud_clinical.patients(hospital_id,hospital_number,first_name,last_name,registered_by)
    VALUES (${scope.hospitalId}::uuid,${number},${first},${last},${scope.identityId}::uuid)
    ON CONFLICT(hospital_id,hospital_number) DO NOTHING RETURNING id,hospital_number,first_name,last_name`;
   if(!rows.length)throw new CloudError(409,"Hospital number already registered");
   return rows[0];
 }));
 app.get("/patients/:id/encounters",route({role:"CLINICIAN"},async(tx,scope,req)=>{
   const id=uuid(req.params.id);
   const p=await tx.$queryRaw`SELECT id FROM cloud_clinical.patients WHERE id=${id}::uuid`;
   if(!p.length)throw new CloudError(404,"Patient not found");
   return tx.$queryRaw`SELECT id,patient_id,presenting_complaint,status,created_at FROM cloud_clinical.encounters WHERE patient_id=${id}::uuid ORDER BY created_at DESC LIMIT 100`;
 }));
 app.post("/patients/:id/encounters",route({role:"CLINICIAN",status:201},async(tx,scope,req)=>{
   const id=uuid(req.params.id);
   const b=body(req,["presentingComplaint"]);
   const complaint=text(b.presentingComplaint,4000);
   const p=await tx.$queryRaw`SELECT id FROM cloud_clinical.patients WHERE id=${id}::uuid`;
   if(!p.length)throw new CloudError(404,"Patient not found");
   const rows=await tx.$queryRaw`INSERT INTO cloud_clinical.encounters(hospital_id,patient_id,clinician_id,presenting_complaint)
    VALUES (${scope.hospitalId}::uuid,${id}::uuid,${scope.identityId}::uuid,${complaint}) RETURNING id,patient_id,status`;
   return rows[0];
 }));
}
module.exports={installClinicalPilot,uuid,body,text,allow};
