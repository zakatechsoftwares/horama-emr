// Isolated HTTP test harness, not the production application or a public service.
const express=require("express");
const {installClinicalPilot}=require("./clinical-pilot.cjs");
const {installOutpatient}=require("./outpatient-pilot.cjs");
const {createTenantContext,CloudError}=require("./tenant-context.cjs");
function createPrototypeApp(db,options){
 const context=createTenantContext(db,options),app=express();
 app.use(express.json({limit:"8kb"}));
 const route=(policy,handler)=>async(req,res)=>{
  try {
   const result=await context.run({authorization:req.headers.authorization,hospitalId:req.headers["x-hospital-id"],...policy},(tx,scope)=>handler(tx,scope,req));
   res.status(policy.status||200).json(result);
  }catch(e){
   if(e instanceof CloudError)return res.status(e.status).json({error:e.message});
   // Do not leak SQL or credentials.
   res.status(500).json({error:"Cloud prototype request failed"});
  }
 };
 app.get("/context",route({},async(tx,scope)=>{
  const settings=await tx.$queryRaw`SELECT setting_key,setting_value FROM cloud_core.hospital_settings ORDER BY setting_key`;
  return {hospitalId:scope.hospitalId,role:scope.role,settings};
 }));
 app.patch("/settings",route({write:true,role:"HOSPITAL_ADMIN"},async(tx,scope,req)=>{
  const {key,value}=req.body||{};
  if(!["HOSPITAL_NAME","HOSPITAL_ADDRESS","HOSPITAL_EMAIL","HOSPITAL_PHONE","HOSPITAL_TAGLINE"].includes(key)||typeof value!=="string"||value.length>1000)throw new CloudError(400,"Invalid setting");
  await tx.$executeRaw`INSERT INTO cloud_core.hospital_settings(hospital_id,setting_key,setting_value) VALUES (${scope.hospitalId}::uuid,${key},${value}) ON CONFLICT(hospital_id,setting_key) DO UPDATE SET setting_value=excluded.setting_value`;
  return {ok:true};
 }));
 installClinicalPilot(app,route);
 installOutpatient(app,route);
 return app;
}
module.exports={createPrototypeApp};
