// Disposable outpatient pilot; not mounted in the production EMR.
const {CloudError}=require("./tenant-context.cjs");
const {uuid,body,text,allow}=require("./clinical-pilot.cjs");
function integer(v,min,max){if(!Number.isInteger(v)||v<min||v>max)throw new CloudError(400,"Invalid vital sign");return v;}
async function patient(tx,id){const rows=await tx.$queryRaw`SELECT id FROM cloud_clinical.patients WHERE id=${id}::uuid`;if(!rows.length)throw new CloudError(404,"Patient not found");}
async function visit(tx,id){const rows=await tx.$queryRaw`SELECT id,patient_id FROM cloud_clinical.visits WHERE id=${id}::uuid`;if(!rows.length)throw new CloudError(404,"Visit not found");return rows[0];}
async function encounter(tx,id,scope,write=false){const rows=await tx.$queryRaw`SELECT id,clinician_id,status FROM cloud_clinical.encounters WHERE id=${id}::uuid`;if(!rows.length)throw new CloudError(404,"Encounter not found");if(write&&(rows[0].clinician_id!==scope.identityId||rows[0].status!=="DRAFT"))throw new CloudError(403,"Encounter is not editable by this clinician");}
function installOutpatient(app,route){
 app.post("/patients/:id/visits",route({status:201},async(tx,s,req)=>{
  allow(s,["STAFF","HOSPITAL_ADMIN"]);body(req,[]);const id=uuid(req.params.id);await patient(tx,id);
  return (await tx.$queryRaw`INSERT INTO cloud_clinical.visits(hospital_id,patient_id,checked_in_by) VALUES (${s.hospitalId}::uuid,${id}::uuid,${s.identityId}::uuid) RETURNING id,patient_id`)[0];
 }));
 app.get("/patients/:id/visits",route({},async(tx,s,req)=>{const id=uuid(req.params.id);await patient(tx,id);return tx.$queryRaw`SELECT id,patient_id,created_at FROM cloud_clinical.visits WHERE patient_id=${id}::uuid ORDER BY created_at DESC LIMIT 100`;}));
 app.post("/visits/:id/vitals",route({role:"NURSE",status:201},async(tx,s,req)=>{
  const id=uuid(req.params.id);const b=body(req,["systolic","diastolic","pulse","temperatureC"]);await visit(tx,id);
  const sys=integer(b.systolic,1,350),dia=integer(b.diastolic,1,250),pulse=integer(b.pulse,1,350),temp=b.temperatureC;
  if(dia>sys||typeof temp!=="number"||!Number.isFinite(temp)||temp<20||temp>50)throw new CloudError(400,"Invalid vital sign");
  return (await tx.$queryRaw`INSERT INTO cloud_clinical.vital_signs(hospital_id,visit_id,recorded_by,systolic,diastolic,pulse,temperature_c) VALUES (${s.hospitalId}::uuid,${id}::uuid,${s.identityId}::uuid,${sys}::int,${dia}::int,${pulse}::int,${temp}::numeric) RETURNING id,visit_id,systolic,diastolic,pulse,temperature_c`)[0];
 }));
 app.get("/visits/:id/vitals",route({},async(tx,s,req)=>{allow(s,["NURSE","CLINICIAN"]);const id=uuid(req.params.id);await visit(tx,id);return tx.$queryRaw`SELECT id,visit_id,systolic,diastolic,pulse,temperature_c,recorded_at FROM cloud_clinical.vital_signs WHERE visit_id=${id}::uuid ORDER BY recorded_at DESC LIMIT 100`;}));
 app.post("/visits/:id/encounters",route({role:"CLINICIAN",status:201},async(tx,s,req)=>{
  const id=uuid(req.params.id),b=body(req,["presentingComplaint"]),complaint=text(b.presentingComplaint,4000);const v=await visit(tx,id);
  const rows=await tx.$queryRaw`INSERT INTO cloud_clinical.encounters(hospital_id,patient_id,clinician_id,presenting_complaint,visit_id) VALUES (${s.hospitalId}::uuid,${v.patient_id}::uuid,${s.identityId}::uuid,${complaint},${id}::uuid) ON CONFLICT(hospital_id,visit_id) WHERE visit_id IS NOT NULL DO NOTHING RETURNING id,patient_id,visit_id,status`;
  if(!rows.length)throw new CloudError(409,"Visit already has a consultation");return rows[0];
 }));
 app.post("/encounters/:id/prescriptions",route({role:"CLINICIAN",status:201},async(tx,s,req)=>{
  const id=uuid(req.params.id),b=body(req,["lines"]);await encounter(tx,id,s,true);
  if(!Array.isArray(b.lines)||b.lines.length<1||b.lines.length>20)throw new CloudError(400,"Invalid prescription lines");
  const lines=b.lines.map(line=>{const l=body({body:line},["medication","instructions"]);return {medication:text(l.medication,200),instructions:text(l.instructions,1000)};});
  const p=(await tx.$queryRaw`INSERT INTO cloud_clinical.prescriptions(hospital_id,encounter_id,ordered_by) VALUES (${s.hospitalId}::uuid,${id}::uuid,${s.identityId}::uuid) RETURNING id`)[0];
  const created=[];for(const l of lines)created.push((await tx.$queryRaw`INSERT INTO cloud_clinical.prescription_lines(hospital_id,prescription_id,medication,instructions) VALUES (${s.hospitalId}::uuid,${p.id}::uuid,${l.medication},${l.instructions}) RETURNING id,medication,instructions`)[0]);
  return {...p,lines:created};
 }));
 app.get("/encounters/:id/prescriptions",route({role:"CLINICIAN"},async(tx,s,req)=>{const id=uuid(req.params.id);await encounter(tx,id,s);return tx.$queryRaw`SELECT p.id,p.created_at,coalesce(jsonb_agg(jsonb_build_object('id',l.id,'medication',l.medication,'instructions',l.instructions)) FILTER (WHERE l.id IS NOT NULL),'[]'::jsonb) AS lines FROM cloud_clinical.prescriptions p LEFT JOIN cloud_clinical.prescription_lines l ON l.hospital_id=p.hospital_id AND l.prescription_id=p.id WHERE p.encounter_id=${id}::uuid GROUP BY p.hospital_id,p.id,p.created_at ORDER BY p.created_at DESC LIMIT 100`;}));
 app.post("/encounters/:id/investigations",route({role:"CLINICIAN",status:201},async(tx,s,req)=>{const id=uuid(req.params.id),b=body(req,["testName"]);await encounter(tx,id,s,true);const name=text(b.testName,200);return (await tx.$queryRaw`INSERT INTO cloud_clinical.investigations(hospital_id,encounter_id,ordered_by,test_name) VALUES (${s.hospitalId}::uuid,${id}::uuid,${s.identityId}::uuid,${name}) RETURNING id,test_name`)[0];}));
 app.get("/encounters/:id/investigations",route({role:"CLINICIAN"},async(tx,s,req)=>{const id=uuid(req.params.id);await encounter(tx,id,s);return tx.$queryRaw`SELECT id,test_name,created_at FROM cloud_clinical.investigations WHERE encounter_id=${id}::uuid ORDER BY created_at DESC LIMIT 100`;}));
}
module.exports={installOutpatient};
