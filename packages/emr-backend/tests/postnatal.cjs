const assert = require('node:assert/strict');
process.env.CLOUD_TENANT_MODE = process.argv.includes('cloud') ? 'on' : 'off';
function mock(name,exports) {
  require.cache[require.resolve('../dist/'+name)]={loaded:true,exports:{__esModule:true,...exports}};
}
const guide={id:'guide',patientId:'mother',admissionId:'stay',status:'ACTIVE'};
const db={
  $transaction:fn=>fn(db),
  labourRecord:{
    findFirst:({where})=>where.patientId===guide.patientId && guide.status==='ACTIVE'?guide:null,
    updateMany:({data})=>{Object.assign(guide,data);return {count:1}},
    findMany:()=>[guide]
  },
  admission:{findMany:()=>[{id:'stay',status:'ACTIVE'}]},
  patient:{findUnique:()=>({id:'mother'}),create:({data})=>{assert.equal(data.guardianPatientId,'mother');return {id:'baby'}}},
  labourDeliveryOutcome:{create:({data})=>data},
  theaterCase:{findFirst:()=>({id:'case'})}
};
mock('lib/prisma',{default:db});
mock('middleware/authMiddleware',{authenticate:(q,r,n)=>n(),authorize:()=> (q,r,n)=>n()});
mock('lib/wsManager',{wsManager:{broadcast(){}}});
for(const name of ['lib/notify','services/numberService','services/invoiceService']) mock(name,{});
mock('services/invoiceService',{withBillingPaymentType:p=>p});
mock('lib/notify',{notifyRoles:async()=>{}});
const wards=require('../dist/controllers/admissionsController').default;
const router=require('../dist/controllers/labourController').default;
async function call(path,body,controller=router) {
 const res={code:200,status(code){this.code=code;return this},json(data){this.data=data}};
 await controller.stack.find(l=>l.route?.path===path).route.stack.at(-1).handle({body,params:{id:'stay',patientId:'mother'},user:{id:'doctor'},query:{}},res,e=>{throw e});
 return res;
}
(async()=>{
 const body={labourRecordId:'guide',patientId:'mother',deliveries:[{babyOutcome:'Live birth'}]};
 assert.equal((await call('/delivery',{...body,patientId:'other'})).code,409);
 const first=await call('/delivery',body);
 assert.equal(first.code,201,JSON.stringify(first.data));
 assert.equal(guide.status,'DELIVERED');
 assert.equal(guide.admissionId,'stay');
 assert.equal(first.data[0].babyPatientId,'baby');
 assert.equal((await call('/delivery',body)).code,409);
 assert.equal((await call('/postnatal')).data.items[0].admission.id,'stay');
 db.admission.findMany=()=>[{id:'one'},{id:'two'}];
 assert.equal((await call('/postnatal')).data.items[0].admission,undefined);
 let stay={id:'stay',patient:{},status:'ACTIVE',wardId:'labour',bedId:'old',admissionDate:'original'};
 const beds={old:{status:'OCCUPIED'},next:{status:'AVAILABLE',wardId:'postnatal'}};
 db.ward={findUnique:()=>({name:'Postnatal'})};
 db.bed={
   findUnique:({where})=>beds[where.id],
   update:({where,data})=>Object.assign(beds[where.id],data),
   updateMany:({where,data})=>{assert.equal(beds[where.id].status,where.status);Object.assign(beds[where.id],data);return {count:1}}
 };
 db.admission.findUnique=()=>({...stay});
 db.admission.updateMany=({where,data})=>{assert.equal(stay.status,where.status);stay={...stay,...data};return {count:1}};
 db.admission.findFirst=()=>null;
 db.labourRecord.findFirst=({where})=>where.admissionId===guide.admissionId?guide:null;
 assert.equal((await call('/:id/transfer-ward',{wardId:'postnatal'},wards)).code,200);
 assert.equal(stay.status,'PENDING_BED_ASSIGNMENT');
 assert.equal(beds.old.status,'AVAILABLE');
 assert.equal((await call('/:id/assign-bed',{bedId:'next'},wards)).code,200);
 assert.equal(beds.next.status,'OCCUPIED');
 assert.equal(stay.status,'ACTIVE');
 assert.equal(stay.id,guide.admissionId);
 assert.equal(stay.admissionDate,'original');
 stay.status='DISCHARGED';
 guide.admission={...stay};
 assert.deepEqual((await call('/postnatal')).data.items,[]);
 guide.admission=null;
 db.admission.findMany=()=>[stay];
 assert.deepEqual((await call('/postnatal')).data.items,[]);
 const history=(await call('/history/:patientId')).data;
 assert.equal(history.stays[0].status,'DISCHARGED');
 assert.equal(history.guides[0].admissionId,'stay');
 assert.equal((await call('/history/:patientId/stays/:id')).code,404);
 assert.equal((await call('/:id/transfer-ward',{wardId:'labour'},wards)).code,400);
 db.admission.findFirst=({where})=>where.patientId==='mother' && where.id==='stay'?stay:null;
 db.prescription={findMany:({where})=>{assert.equal(where.patientId,'mother');return [{id:'medication'}]}};
 const details=(await call('/history/:patientId/stays/:id')).data;
 assert.equal(details.id,'stay');
 assert.equal(details.prescriptions[0].id,'medication');
 guide.admissionId=null;
 db.admission.findMany=()=>[{...stay,createdAt:new Date(0),dischargeDate:guide.deliveryTime},
    {id:'later',createdAt:new Date(guide.deliveryTime.getTime()+10000)}];
 assert.equal((await call('/history/:patientId')).data.guides[0].admissionId,'stay');
 if(process.argv.includes('cloud')){
  // A legacy labour guide without a stay must not create an ACTIVE, bedless admission.
  Object.assign(guide,{status:'ACTIVE',admissionId:null,createdAt:new Date(),deliveryTime:null});
  db.labourRecord.findFirst=()=>guide;
  db.admission.findMany=()=>[];
  db.admission.findFirst=()=>null;
  db.encounter={create:()=>({id:'enc'})};
  let pending;
  db.admission.create=({data})=>{pending=data;return {id:'pending'}};
  assert.equal((await call('/delivery',body)).code,201);
  assert.equal(pending.status,'PENDING_BED_ASSIGNMENT');
  assert.equal(pending.patientId,'mother');
  assert.equal(guide.admissionId,'pending');
  assert.equal(guide.status,'DELIVERED');
  const consents=require('../dist/controllers/consentController').default;
  const res={status(code){this.code=code;return this},json(){}};
  for(const method of ['POST','PATCH']){
   res.code=0;
   consents.stack[1].handle({method,body:{thumbprintImage:'fake'}},res,()=>{});
   assert.equal(res.code,403);
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1});

const {deliveryEncounter,attachLegacy}=require('../dist/services/deliveryBilling');
(async()=>{
  const time=new Date(),admission={id:'stay',patientId:'mother',status:'ACTIVE',encounterId:'initial'};
  const guide={id:'guide',deliveryTime:time,admission};
  const writes=[];
  const tx={
    admission:{findFirst:()=>admission},
    encounter:{findFirst:()=>({id:'initial'}),create:({data})=>{assert.equal(data.admissionId,'stay');return {id:'separate'}}},
    labourRecord:{findMany:()=>[guide]},
    invoice:{
      findFirst:()=>({patientId:'mother',createdAt:time,lines:[{quantity:1,approvalStatus:'PENDING',service:{category:'LABOUR'}}]}),
      findMany:()=>[{id:'bill'}],
      updateMany:({where,data})=>{assert.equal(where.encounterId,null);writes.push(data);return {count:1}}
    },
    auditLog:{create:({data})=>writes.push(data.action)}
  };
  assert.equal(await deliveryEncounter(tx,'mother','stay','actor'),'initial');
  assert.equal(await attachLegacy(tx,'bill','other','actor'),false);
  assert.equal(await attachLegacy(tx,'bill','stay','actor'),true);
  assert.deepEqual(writes,[{encounterId:'initial'},'DELIVERY_INVOICE_LINKED']);
  tx.invoice.findMany=()=>[{id:'bill'},{id:'second'}];
  assert.equal(await attachLegacy(tx,'bill','stay','actor'),false);
  tx.invoice.findMany=()=>[{id:'bill'}];
  tx.encounter.findFirst=()=>null;
  assert.equal(await attachLegacy(tx,'bill','stay','actor'),false);
  assert.equal(await deliveryEncounter(tx,'mother','stay','actor'),'separate');
  assert.equal(writes.length,2);
})().catch(e=>{console.error(e);process.exitCode=1});
