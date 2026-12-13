const {CloudError,createTenantContext}=require('./tenant-context.cjs');
const groups=require('./department-actions.json');
function departments(db,options){
 const ctx=createTenantContext(db,options);
 const services={
  lcg:require('./lcg-shadow.cjs').createLCGShadow(db,options),
  post:require('./postnatal.cjs').createPostnatal(db,options),
  orders:require('./draft-orders.cjs').createDraftOrders(db,options),
  bill:require('./consultation-billing.cjs').createConsultationBilling(db,options),
  lab:require('./lab-workflow.cjs').createLabWorkflow(db,options),
  finish:require('./outpatient-completion.cjs').createOutpatientCompletion(db,options),
  pharm:require('./pharmacy-workflow.cjs').createPharmacy(db,options),
  ward:require('./inpatient.cjs').createInpatient(db,options),
  round:require('./ward-rounds.cjs').createWardRounds(db,options),
  move:require('./inpatient-lifecycle.cjs').createInpatientLifecycle(db,options),
  mar:require('./mar.cjs').createMAR(db,options),
  anc:require('./anc.cjs').createANC(db,options),
  assessment:require('./anc-assessment.cjs').createAncAssessment(db,options),
  labour:require('./labour.cjs').createLabour(db,options),
  newborn:require('./newborn-observations.cjs').createNewbornObservations(db,options),
  scbu:require('./scbu.cjs').createSCBU(db,options),
  theatre:require('./theatre.cjs').createTheatre(db,options),
  native:require('./theatre-native.cjs').createTheatreNative(db,options),
  operation:require('./theatre-operation-native.cjs').createNativeOperation(db,options),
  tc:require('./theatre-completion.cjs').createTheatreCompletion(db,options),
  implants:require('./implants.cjs').createImplants(db,options),
  ortho:require('./orthopaedics.cjs').createOrthopaedics(db,options),
  hmo:require('./hmo-eligibility.cjs').createHmoEligibility(db,options),
 };
 function reject(){throw new CloudError(400,'Invalid fields')}
 function parse(field,value){
  const [,type]=field.split(':');
  if(type==='yes'||type==='bool'){if(typeof value!=='boolean'||type==='yes'&&!value)reject();return value}
  if(type==='optionalNumber'&&value===null)return null;
  if(type==='num'||type==='optionalNumber'){if(typeof value!=='number'||!Number.isFinite(value))reject();return value}
  if((type==='optional'||type==='optionalTime')&&!value)return null;
  if(typeof value!=='string'||!value.trim()||value.length>12000)reject();
  if(type?.includes(',')&&!type.split(',').includes(value))reject();
  if(type==='list')return value.split(',').map(x=>x.trim());
  return value.trim();
 }
 return async function department(auth,staff,op,values,key){
  const group=groups.find(g=>g.actions.some(a=>a.op===op));
  if(!staff||staff.status!=='ACTIVE'||!group?.roles.includes(staff.staffRole))throw new CloudError(403,'Access denied');
  const spec=group.actions.find(a=>a.op===op);
  if(!Array.isArray(values)||values.length!==spec.fields.length+(spec.repeat?1:0)||typeof key!=='string'||!/^[a-f0-9-]{36}$/.test(key))reject();
  const args=spec.fields.map((f,i)=>parse(f,values[i])),[id,...rest]=args;
  const data=Object.fromEntries(spec.fields.slice(1).map((f,i)=>[f.split(':')[0],rest[i]]));
  if(op==='cash'||op==='items')return ctx.run(auth,async tx=>(op==='cash'?await tx.$queryRaw`SELECT cloud_emr.cash_queue() AS result`:await tx.$queryRaw`SELECT cloud_emr.doctor_items() AS result`)[0].result);
  const [service,method]=spec.op.split('.');
  const call=(...params)=>services[service][method](auth,...params);
  const compact=d=>Object.fromEntries(Object.entries(d).filter(([,v])=>v!==null));
  if(spec.repeat){
   const rows=values.at(-1);
   if(!Array.isArray(rows)||!rows.length||rows.length>20)reject();
   const entries=rows.map(row=>{
    if(!Array.isArray(row)||row.length!==spec.repeat.length)reject();
    return compact(Object.fromEntries(spec.repeat.map((f,i)=>[f.split(':')[0],parse(f,row[i])])));
   });
   if(spec.mode==='deliver')return call(id,entries.map((v,i)=>({...v,babyNumber:i+1})));
   const {observationAt,...maternal}=data;
   if(entries.some(v=>!Object.keys(v).length))reject();
   return call(id,{observationAt,findings:{...compact(maternal),...(entries.length===1?entries[0]:{})},fetuses:entries.length===1?null:entries.map((v,i)=>({fhrBaseline:null,...v,fetusNumber:i+1})),requestId:key});
  }
  switch(spec.mode){
   case 'mother':{const {assessmentAt,...findings}=data;return call(id,assessmentAt,compact(findings));}
   case 'newborn':{
    const {observedAt,...findings}=data;
    return call(id,observedAt,Object.fromEntries(Object.entries(findings).filter(([,v])=>v!==null)),key);
   }
   case 'query':return call();
   case 'read':case 'single':case 'spread':return call(...args);
   case 'payment':return call({invoiceId:id,amount:data.amount,requestId:key});
   case 'rx':return call(id,{lines:[data],requestId:key});
   case 'theatrePayment':case 'hmoRequest':return call(...args,key);
   case 'writeRequest':return call(id,{...data,requestId:key});
   case 'write':return call(id,data);
   default:reject();
  }
 };
}
module.exports={departments};
