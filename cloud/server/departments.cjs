const {CloudError,createTenantContext}=require('./tenant-context.cjs');
const groups=require('./department-actions.json');
function departments(db,options){
 const ctx=createTenantContext(db,options);
 const messaging=require('./messaging.cjs').createMessaging(db,options);
 const services={
  hmolab:require('./hmo-lab.cjs').createHmoLab(db,options),
  ip:require('./inpatient-medication.cjs').createInpatientMedication(db,options),
  reconcile:require('./discharge-reconciliation.cjs').createDischargeReconciliation(db,options),
  extra:require('./anc-extras.cjs').createAncExtras(db,options),
  consent:require('./theatre-consent.cjs').createTheatreConsent(db,options),
  checks:require('./theatre-checklist-native.cjs').createNativeChecklist(db,options),
  ana:require('./theatre-anaesthesia-native.cjs').createNativeAnaesthesia(db,options),
  log:require('./theatre-anaesthetic-log.cjs').createNativeAnaestheticLog(db,options),
  delivery:require('./delivery-billing.cjs').createDeliveryBilling(db,options),
  config:require('./hmo-configuration.cjs').createHmoConfiguration(db,options),
  tariff:require('./hmo-tariffs.cjs').createHmoTariffs(db,options),
  claims:require('./hmo-claims.cjs').createHmoClaims(db,options),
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
 // Direct SQL tasks added for the Cloud screens: translate database refusals into HTTP statuses.
 async function sql(fn){try{return await fn();}catch(e){if(e instanceof CloudError)throw e;const code=String(e.meta?.code||e.code||'');
  const status=({'42501':403,'22023':400,'22P02':400,'22007':400,'22008':400,'22003':400,'23505':409,'23503':409,'P0002':404})[code];throw new CloudError(status||500,'Department request rejected');}}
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
  if(['history','followups','imaging.request','imaging.report','imaging.list','stock','receipts'].includes(op))
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.department_report(${op}::text,${JSON.stringify(args)}::jsonb,${key}::uuid) AS result`)[0].result));
  if(op==='front.search'||op==='front.appointments')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.front_desk(${op.slice(6)}::text,${args[0]??null}::text) AS result`)[0].result));
  if(op==='finance.summary')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.finance_summary() AS result`)[0].result));
  if(op==='board.hmo')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.hmo_board() AS result`)[0].result));
  if(op==='board.maternity'||op==='board.theatre')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.clinical_board(${op.slice(6)}::text) AS result`)[0].result));
  if(op.startsWith('fee.')){
   const [kind,documentId,amount=null]=args,task=(op==='fee.view'?'read':op.slice(4));
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.document_fee(${task}::text,${kind}::text,${documentId}::text,${amount}::text,${key}::uuid) AS result`)[0].result));
  }
  if(op==='horama.wardBoard')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_ward_board() AS result`)[0].result));
  if(op==='horama.labQueue')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_lab_queue(${args[0]}::jsonb) AS result`)[0].result));
  if(op==='horama.rxQueue')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_rx_queue(${args[0]}::jsonb) AS result`)[0].result));
  if(op==='horama.reception')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_reception() AS result`)[0].result));
  if(op==='horama.lab'||op==='horama.radiology'){
   const department=op==='horama.lab'?'LABORATORY':'RADIOLOGY';
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_test_dashboard(${department}::text) AS result`)[0].result));
  }
  if(op==='horama.wards')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_ward_names() AS result`)[0].result));
  if(op==='horama.myIncidents')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_incidents(${args[0]}::uuid,true) AS result`)[0].result));
  if(op==='horama.incidents'){
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.horama_incidents(${args[0]}::uuid) AS result`)[0].result));
  }
  if(op==='operations.call'||op==='performance.call'){
   const [task,input]=args;
   let data;
   try{data=JSON.parse(input);}catch{reject();}
   if(!data||typeof data!=='object'||Array.isArray(data))reject();
   if(op==='performance.call'){
    if(task!=='report'||!['from','to'].every(field=>typeof data[field]==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(data[field])))reject();
    return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.staff_performance(${JSON.stringify(data)}::jsonb) AS result`)[0].result));
   }
   const [kind,action,...extra]=task.split('.');
   if(extra.length||!['incident','requisition'].includes(kind)||!['list','read','create','respond','status','review','deliver','verify'].includes(action))reject();
   const write=!['list','read'].includes(action);
   return sql(()=>ctx.run({...auth,write},async tx=>(await tx.$queryRaw`SELECT cloud_emr.operations(${kind}::text,${action}::text,${JSON.stringify(data)}::jsonb,${key}::uuid) AS result`)[0].result));
  }
  if(op==='templates.call'){
   const [task,input]=args;
   if(!['catalog','publish','entry','submit'].includes(task))reject();
   let data;try{data=JSON.parse(input)}catch{reject()}
   if(!data||typeof data!=='object'||Array.isArray(data))reject();
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.lab_templates(${task}::text,${JSON.stringify(data)}::jsonb) AS result`)[0].result));
  }
  if(op==='messages.call'){
   const task=args[0];let data={};try{data=JSON.parse(args[1]);}catch{reject();}if(!data||typeof data!=='object'||Array.isArray(data))reject();
   return sql(()=>messaging.handle(auth,task,data,key));
  }
  const MODULES={'docs.call':'clinical_documents','office.call':'staff_office','money.call':'finance_office','imaging.call':'radiology'};
  if(MODULES[op]){
   const task=args[0];let data={};if(!/^[a-z]+(\.[a-z]+)?$/.test(task)||task.length>40||(op==='imaging.call'&&!['worklist','mine','start','report','report.read'].includes(task)))reject();try{data=JSON.parse(args[1]);}catch{reject();}if(!data||typeof data!=='object'||Array.isArray(data))reject();
   const fn=MODULES[op],payload=JSON.stringify(data);
   return sql(()=>ctx.run(auth,async tx=>(fn==='clinical_documents'?await tx.$queryRaw`SELECT cloud_emr.clinical_documents(${task}::text,${payload}::jsonb,${key}::uuid) AS result`:fn==='staff_office'?await tx.$queryRaw`SELECT cloud_emr.staff_office(${task}::text,${payload}::jsonb,${key}::uuid) AS result`:fn==='radiology'?(await tx.$queryRaw`SELECT cloud_emr.radiology(${task}::text,${payload}::jsonb,${key}::uuid) AS result`):await tx.$queryRaw`SELECT cloud_emr.finance_office(${task}::text,${payload}::jsonb,${key}::uuid) AS result`)[0].result));
  }
  if(op==='setup.list'||op==='setup.save'){
   const task=op==='setup.list'?'list':args[0];let data={};
   if(op==='setup.save'){if(!['service.save','ward.create','bed.add','nurse.assign','room.save','drug.save','stock.receive'].includes(task))reject();try{data=JSON.parse(args[1]);}catch{reject();}if(!data||typeof data!=='object'||Array.isArray(data))reject();}
   return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.hospital_setup(${task}::text,${JSON.stringify(data)}::jsonb,${key}::uuid) AS result`)[0].result));
  }
  if(op==='ward.mine')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.doctor_inpatients() AS result`)[0].result));
  if(op.startsWith('queue.'))return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.staff_worklist() AS result`)[0].result));
  if(op==='worklist')return sql(()=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.doctor_worklist() AS result`)[0].result));
  if(op==='cash'||op==='items')return sql(()=>ctx.run(auth,async tx=>(op==='cash'?await tx.$queryRaw`SELECT cloud_emr.cash_queue() AS result`:await tx.$queryRaw`SELECT cloud_emr.doctor_items() AS result`)[0].result));
  const [service,method]=spec.op.split('.');
  const call=(...params)=>services[service][method](auth,...params);
  const compact=d=>Object.fromEntries(Object.entries(d).filter(([,v])=>v!==null));
  if(spec.repeat){
   const rows=values.at(-1);
   if(!Array.isArray(rows)||(!rows.length&&spec.mode!=='assessment')||rows.length>(['plans','counts','doses','assessment'].includes(spec.mode)?100:20))reject();
   const entries=rows.map(row=>{
    if(!Array.isArray(row)||row.length!==spec.repeat.length)reject();
    return compact(Object.fromEntries(spec.repeat.map((f,i)=>[f.split(':')[0],parse(f,row[i])])));
   });
   if(spec.mode==='assessment'){
    const {redFlag,...primary}=data;
    return call(id,{medicalHistory:compact({redFlag}),primaryAssessment:compact(primary),previousPregnancies:entries});
   }
   if(spec.mode==='fetuses')return call(id,entries.map((row,i)=>({...row,fetusNumber:i+1})));
   if(spec.mode==='plans')return call(id,{...data,plans:entries.map(({lineId,note})=>({lineId,note,disposition:'END_INPATIENT_COURSE'}))});
   if(['counts','doses'].includes(spec.mode))return call(id,{...data,[spec.mode]:entries});
   if(spec.mode==='recovery')return services.tc.recovery(auth,id,spec.stage,{...data,lines:entries},key);
   if(spec.mode==='deliver')return call(id,entries.map((v,i)=>({...v,babyNumber:i+1})));
   const {observationAt,...maternal}=data;
   if(entries.some(v=>!Object.keys(v).length))reject();
   return call(id,{observationAt,findings:{...compact(maternal),...(entries.length===1?entries[0]:{})},fetuses:entries.length===1?null:entries.map((v,i)=>({fhrBaseline:null,...v,fetusNumber:i+1})),requestId:key});
  }
  switch(spec.mode){
   case 'recovery':return services.tc.recovery(auth,id,spec.stage,data,key);
   case 'operative':return call(id,data.outcome==='NOT_PERFORMED'?compact(data):data);
   case 'compact':return call(id,compact(data));
   case 'timed':{const {observedAt,...fields}=data;return call(id,compact(fields),observedAt,key)}
   case 'keyed':return call(id,data,key);
   case 'company':{const {revision,...fields}=data;return call(id,revision,fields)}
   case 'plan':{const {revision,planId,...fields}=data;return call(id,planId,revision,fields)}
   case 'enrol':{const {planId,...fields}=data;return call(id,planId,{...fields,memberSuffix:'',relationship:'PRINCIPAL',principalId:null})}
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
