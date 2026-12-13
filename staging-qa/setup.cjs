const e=process.env,fs=require('fs'),cr=require('crypto'),{spawnSync}=require('child_process');
const host='postgres-n8lf.railway.internal',db='zakatech_cloud_staging';
for(const [ok,what] of [[e.RAILWAY_SERVICE_ID==='ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9','service'],[e.RAILWAY_ENVIRONMENT_ID==='8191156f-0889-4eac-b9ef-3872603d7832','environment'],[e.CLOUD_STAGING_PRIVATE_HOST===host,'private host'],[(e.DB_PASS||'').length>=20,'admin password length']])if(!ok)throw Error('Wrong target: '+what);
const u=new URL(JSON.parse(fs.readFileSync('/private/provision.json')).CLOUD_PROVISION_DATABASE_URL);
if(u.username!=='zak_staging_provision'||u.pathname!=='/'+db)throw Error('Wrong provision login');
const admin=e.DB_PASS;delete e.DB_PASS;
function sql(input,provision=false){
 const r=spawnSync('psql',['-X','-qAtw','-v','ON_ERROR_STOP=1','-v','VERBOSITY=terse'],{input,encoding:'utf8',env:{PATH:e.PATH,PGHOST:host,PGPORT:'5432',PGDATABASE:db,PGSSLMODE:'require',PGCONNECT_TIMEOUT:'10',PGUSER:provision?u.username:'postgres',PGPASSWORD:provision?u.password:admin,PGOPTIONS:'-c statement_timeout=15000 -c lock_timeout=3000'}});
 if(r.status!==0)throw Error((r.stderr||'connection failed').split('\n')[0].replace(/\S+@\S+/g,'[address]'));
 return r.stdout.trim();
}
const assert=require('node:assert/strict'),uuid=()=>cr.randomUUID(),origin='https://zakatech-hms.up.railway.app';
const A='46ddcd49-dd30-45ff-877c-0634f21fd781',op=sql("select operator_id from cloud_core.hospital_onboarding where hospital_id='"+A+"' and requested_slug='zakatech-demo'"),sid=uuid();
assert.match(op,/^[a-f0-9-]{36}$/);
const exec=s=>sql(s,true),args="'"+op+"','"+sid+"'",users=[],tag=uuid().slice(0,8);
function link(h,role,login){
 const id=uuid(),email=login+'-'+tag+'@example.invalid',subject='staff:'+id;
 sql("insert into cloud_core.identities(id,email) values('"+id+"','"+email+"')");
 exec("select cloud_core.link_onboarded_staff("+args+",'"+h+"','"+id+"',jsonb_build_object('email','"+email+"','firstName','Fictional','lastName','"+login+"','role','"+role+"','reference','Isolated test "+tag+"'),gen_random_uuid())");
 if(role==='ADMIN')return;
 const pass=cr.randomBytes(32).toString('hex'),salt=cr.randomBytes(32),hash='scrypt:'+salt.toString('hex')+':'+cr.scryptSync(pass,salt,32,{N:32768,r:8,p:1,maxmem:67108864}).toString('hex');
 users.push({id,h});
 sql("begin;insert into cloud_core.auth_bindings(issuer,subject,identity_id) values('"+origin+"','"+subject+"','"+id+"');insert into cloud_core.staff_login_credentials(hospital_id,login_name,identity_id,issuer,subject,password_hash) values('"+h+"','"+login+tag+"','"+id+"','"+origin+"','"+subject+"','"+hash+"');commit;");
 return {h,login:login+tag,pass};
}
async function auth(user){
 const jar=new Map();
 async function send(path,opts={}){
 const r=await fetch(origin+path,{...opts,redirect:'manual',signal:AbortSignal.timeout(15000),headers:{...opts.headers,cookie:Array.from(jar,([n,v])=>n+'='+v).join('; ')}});
 for(const line of r.headers.getSetCookie()){const [n,...v]=line.split(';')[0].split('=');jar.set(n,v.join('='))}
 return r;
 }
 const csrfToken=(await (await send('/api/auth/csrf')).json()).csrfToken;
 assert.ok(csrfToken);
 await send('/api/auth/callback/credentials',{method:'POST',headers:{origin},body:new URLSearchParams({csrfToken,hospital:user.h===A?'zakatech-demo':'isolation-test',staffId:user.login,password:user.pass,json:'true',callbackUrl:origin+'/hospital'})});
 const sess=await (await send('/api/auth/session')).json();assert.equal(sess.authenticated,true,'staff login '+user.login);
 console.log('Verified staff login '+user.login.slice(0,-8));
 const api=async function(body=null,query='',expected=200,h=user.h,path='/api/cloud/clinical'){
 const r=await send(path+query,{headers:{'x-hospital-id':h,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 const label=body?.op||body?.action||path;console.log(label+' '+r.status);
 assert.ok([expected].flat().includes(r.status),label+' unexpected '+r.status);
 return r.status===200||r.status===201?await r.json():null;
 };
 api.send=send;api.h=user.h;return api;
}
const labService='qa-template-'+tag;
const approval=JSON.stringify({serviceId:labService,expected:0,method:'Synthetic analyser',approvalRef:'Synthetic QA only',parameters:[{label:'Fictional analyte',unit:'demo units',ranges:[{minDays:0,maxDays:6573,reference:'Synthetic paediatric interval'},{minDays:6574,maxDays:99999,reference:'Synthetic adult interval'}]}]});
function publishTemplate(){
 const a=sql("select m.identity_id from cloud_core.memberships m join cloud_core.staff_links l on l.identity_id=m.identity_id and l.hospital_id=m.hospital_id join cloud_emr.users u on u.id=l.staff_id and u.hospital_id=l.hospital_id join cloud_core.identities i on i.id=m.identity_id where m.hospital_id='"+A+"' and m.role='HOSPITAL_ADMIN' and m.active and u.\"isActive\" and i.active and u.role in ('ADMIN','PROPRIETOR') limit 1");assert.match(a,/^[a-f0-9-]{36}$/);
 const session=uuid();
 let res=sql("begin;insert into cloud_core.sessions(id,identity_id,expires_at) values('"+session+"','"+a+"',now()+interval '1 minute');"+
 "insert into cloud_emr.services(hospital_id,id,name,code,category,price,\"updatedAt\") values('"+A+"','"+labService+"','Fictional template assay "+tag+"','"+labService+"','LABORATORY',100,now());"+
 "set local role zak_cloud_runtime;select set_config('zakatech.identity_id','"+a+"',true),set_config('zakatech.session_id','"+session+"',true),set_config('zakatech.hospital_id','"+A+"',true);"+
 "select cloud_emr.lab_templates('publish','"+approval+"'::jsonb);reset role;update cloud_core.sessions set revoked_at=now() where id='"+session+"';commit;");
 assert.match(res,/"revision": 1/);
}
async function checkBucket(){
 const env=Object.fromEntries(['BUCKET','ENDPOINT','REGION','ACCESS_KEY_ID','SECRET_ACCESS_KEY'].map(k=>[k,e['QA_S3_'+k]]));
 if(!Object.values(env).every(Boolean)||!/^https:\/\/[a-z0-9.-]+\.storageapi\.dev\/?$/.test(env.ENDPOINT)||!/^cloud-imaging-staging-[a-z0-9-]+$/.test(env.BUCKET))throw Error('Wrong object storage target');
 const url=new URL('/fictional-readiness/'+uuid()+'.txt',env.ENDPOINT);url.hostname=env.BUCKET+'.'+url.hostname;
 const hash=x=>cr.createHash('sha256').update(x).digest('hex'),sign=(key,x)=>cr.createHmac('sha256',key).update(x).digest();
 async function request(method,payload=''){
  const ts=new Date().toISOString().replace(/[-:]|\.\d{3}/g,''),day=ts.slice(0,8),scope=day+'/'+env.REGION+'/s3/aws4_request';
  const digest=hash(payload),headers={'x-amz-content-sha256':digest,'x-amz-date':ts};
  const signed='host;x-amz-content-sha256;x-amz-date',canonical=method+'\n'+url.pathname+'\n\nhost:'+url.host+'\nx-amz-content-sha256:'+digest+'\nx-amz-date:'+ts+'\n\n'+signed+'\n'+digest;
  const authorization='AWS4-HMAC-SHA256 Credential='+env.ACCESS_KEY_ID+'/'+scope+', SignedHeaders='+signed+', Signature='+sign(sign(sign(sign(sign('AWS4'+env.SECRET_ACCESS_KEY,day),env.REGION),'s3'),'aws4_request'),'AWS4-HMAC-SHA256\n'+ts+'\n'+scope+'\n'+hash(canonical)).toString('hex');
  return fetch(url,{method,headers:{...headers,authorization},...(method==='PUT'?{body:payload}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
 }
 const payload='Zakatech fictional storage rehearsal '+tag;
 try{
  const uploaded=await request('PUT',payload);assert.ok(uploaded.ok,'bucket PUT '+uploaded.status);
  const got=await request('GET');assert.equal(got.status,200);assert.equal(await got.text(),payload);
  const anonymous=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});assert.ok([401,403,404].includes(anonymous.status),'anonymous storage access refused');
 }finally{const deleted=await request('DELETE');assert.ok(deleted.ok,'bucket DELETE '+deleted.status);}
 console.log('PASS private imaging bucket, signed round trip, anonymous denial and synthetic object cleanup');
}

const quote=x=>x===null?"NULL":"'"+(typeof x==='object'?JSON.stringify(x):String(x)).replaceAll("'","''")+"'";
function adminCall(functionName,values){
 if(!['configure_hmo_company','configure_hmo_plan','configure_hmo_tariff','attest_hmo_authorization','issue_hmo_lab_invoice','draft_hmo_claim','document_fee'].includes(functionName))throw Error('Unexpected admin action');
 const a=sql("select m.identity_id from cloud_core.memberships m join cloud_core.staff_links l on l.identity_id=m.identity_id and l.hospital_id=m.hospital_id join cloud_emr.users u on u.id=l.staff_id and u.hospital_id=l.hospital_id join cloud_core.identities i on i.id=m.identity_id where m.hospital_id='"+A+"' and m.role='HOSPITAL_ADMIN' and m.active and u.\"isActive\" and i.active and u.role in ('ADMIN','PROPRIETOR') limit 1");assert.match(a,/^[a-f0-9-]{36}$/);
 const id=uuid(),call=values.map(([v,type])=>quote(v)+'::'+type).join(',');
 const s=sql("begin;insert into cloud_core.sessions(id,identity_id,expires_at) values('"+id+"','"+a+"',now()+interval '1 minute');set local role zak_cloud_runtime;"+
 "select set_config('zakatech.hospital_id','"+A+"',true),set_config('zakatech.identity_id','"+a+"',true),set_config('zakatech.session_id','"+id+"',true);"+
 "select cloud_emr."+functionName+"("+call+");reset role;update cloud_core.sessions set revoked_at=now() where id='"+id+"';commit;");
 return JSON.parse(s.split('\n').at(-1));
}
const f=(v,t='text')=>[v,t];
let feeService=null;
async function fees(task,cash,docId){
 const next=(action)=>adminCall('document_fee',[f(action),f('REPORT'),f(docId),f(null),f(uuid(),'uuid')]);
 const existing=sql("select id from cloud_emr.services where hospital_id='"+A+"' and code='ZC-DOCUMENT-REPORT'");
 if(!existing){
  assert.equal(next('issue').status,'NO_FEE_CONFIGURED');
  feeService='qa-document-'+tag;
  sql("insert into cloud_emr.services(hospital_id,id,name,code,category,price,\"updatedAt\") values('"+A+"','"+feeService+"','Fictional document fee "+tag+"','ZC-DOCUMENT-REPORT','OTHER',200,now())");
 }
 const invoice=next('issue');
 if(invoice.status==='NO_FEE_CONFIGURED'){console.log('SKIP optional fee in existing disabled catalogue');return}
 assert.equal(next('issue').invoiceId,invoice.invoiceId);
 const fee=(await task(cash,'fee.read',['REPORT',docId])).balance;
 await task(cash,'fee.settle',['REPORT',docId,'0.01'],409);
 const req=uuid(),p=await task(cash,'fee.settle',['REPORT',docId,fee],200,req);
 const duplicate=await task(cash,'fee.settle',['REPORT',docId,fee],200,req);
 assert.ok(duplicate.replayed);assert.equal(duplicate.receiptNo,p.receiptNo);console.log('PASS opt-in document invoice, exact amount and receipt replay');
}
async function insuredImaging({task,mod,desk,nurse,doc,rad,cash,free}){
 const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const company=adminCall('configure_hmo_company',[f(null),f(0,'int'),f({code:'QA_'+tag.toUpperCase(),name:'Fictional HMO '+tag,contactEmail:'test@example.invalid',whatsappNumber:null,active:true},'jsonb')]);
 const plan=adminCall('configure_hmo_plan',[f(company.id),f(null),f(0,'int'),f({code:'QA_PLAN',name:'Fictional coverage '+tag,verificationMode:'MANUAL',authorizationRequired:true,active:true},'jsonb')]);
 adminCall('configure_hmo_tariff',[f(plan.id),f('demo-us'),f({effectiveFrom:date(-1),effectiveUntil:date(7),gross:'600.00',covered:'450.00',copay:'150.00',authorizationRequired:true,contractReference:'Synthetic '+tag},'jsonb')]);
 const patient=await desk({action:'REGISTER',key:uuid(),confirmed:false,data:{firstName:'Fictional',lastName:'Insured'+tag}},'',201);
 const enrol=await task(desk,'hmo.enrol',[patient.id,plan.id,'QA-'+tag,date(-1),date(7)]);
 await task(desk,'hmo.verify',[enrol.id,'VERIFIED','MANUAL','QA eligibility '+tag,'Synthetic only',date(5)]);
 const authz=await task(desk,'hmo.request',[enrol.id,'demo-us','Fictional imaging']);
 adminCall('attest_hmo_authorization',[f(authz.id),f({decision:'APPROVED',reference:'QA auth '+tag,notes:'Synthetic only',expiresAt:new Date(Date.now()+86400000).toISOString()},'jsonb')]);
 const visit=await desk({action:'CHECK_IN',data:{patientId:patient.id,registrationServiceId:free}},'',201);
 await nurse({action:'TRIAGE',id:visit.id,data:{systolic:120,diastolic:80,pulse:74,respiratoryRate:16,temperature:36.8,spo2:98}});
 const enc=(await doc({action:'START',id:visit.id},'',201)).encounterId;
 await doc({action:'SAVE_DRAFT',id:enc,data:{history:'Synthetic imaging',plan:'Synthetic only'}});
 const order=await task(doc,'orders.lab',[enc,'demo-us','ROUTINE','Synthetic imaging']);
 await task(doc,'hmolab.release',[enc,order.id,'demo-review','Fictional HMO release']);
 await mod(rad,'imaging.call','start',{investigationId:order.id});
 await mod(rad,'imaging.call','report',{investigationId:order.id,findings:'Synthetic scan report',impression:'Synthetic impression',critical:false});
 await task(doc,'hmolab.complete',[enc,'Synthetic report reviewed',false]);
 const bill=adminCall('issue_hmo_lab_invoice',[f(order.id),f(enrol.id),f(authz.id),f(true,'boolean')]);
 assert.equal(bill.covered,'450.00');assert.equal(bill.copay,'150.00');
 await task(cash,'hmolab.copay',[bill.invoiceId,bill.copay]);
 const claim=adminCall('draft_hmo_claim',[f(bill.invoiceId),f(enrol.id),f('QA imaging '+tag),f('Synthetic imaging evidence')]);
 assert.ok(claim.id);console.log('PASS HMO imaging eligibility, authorization, report, invoice, copay and claim');
}

const deviceIds=[];
async function main(){
try{await checkBucket()}catch(e){console.log("FAIL storage "+e.message.slice(0,90));process.exitCode=1}
publishTemplate();
const B=sql("select id from cloud_core.hospitals where slug='isolation-test'");assert.match(B,/^[a-f0-9-]{36}$/);
const login=(role,n,h=A)=>auth(link(h,role,n));
const [desk,nurse,doc,cash,tech,sci,pharm,foreign]=[await login('RECEPTIONIST','front'),await login('NURSE','triage'),await login('DOCTOR','doc'),await login('CASHIER','till'),await login('LAB_TECHNICIAN','tech'),await login('LAB_SCIENTIST','review'),await login('PHARMACIST','stock'),await login('DOCTOR','remote',B)];
const acct=await login('ACCOUNTANT','books');
const rad=await login('RADIOLOGIST','scan');
sql("insert into cloud_emr.services(hospital_id,id,name,category,price,\"isActive\",\"updatedAt\") values('"+A+"','demo-us','Demo obstetric ultrasound','ULTRASOUND',1000,true,now()) on conflict do nothing");

const task=(api,op,values=[],expected=200,key=uuid())=>api({action:'DEPARTMENT',op,values,key},'',expected);
assert.ok(Array.isArray(await task(pharm,'stock')));await task(nurse,'stock',[],403);
const services=(await task(doc,'items')).services;
assert.ok(services.some(x=>x.id==='demo-lab')&&services.some(x=>x.id==='demo-review'));
const free=sql("select id from cloud_emr.services where hospital_id='"+A+"' and category='REGISTRATION' and price=0 and \"isActive\" limit 1");assert.ok(free);
const p=await desk({action:'REGISTER',key:uuid(),confirmed:false,data:{firstName:'Fictional',lastName:'Cloud'+tag,dob:'1990-01-01'}},'',201);
const v=await desk({action:'CHECK_IN',data:{patientId:p.id,registrationServiceId:free}},'',201);
await nurse({action:'TRIAGE',id:v.id,data:{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98}});
const enc=(await doc({action:'START',id:v.id},'',201)).encounterId;
const open=(await task(doc,'worklist')).find(x=>x.encounterId===enc);assert.equal(open?.patientId,p.id);assert.equal(open.lastName,'Cloud'+tag);
assert.ok(!(await task(foreign,'worklist')).some(x=>x.encounterId===enc));await task(nurse,'worklist',[],403);console.log('PASS doctor worklist scoped to own hospital and doctor');
await doc({action:'SAVE_DRAFT',id:enc,data:{history:'Synthetic history',plan:'Fictional test plan'}});
const i=await task(doc,'imaging.request',[enc,'Fictional study','Staging validation']);
assert.ok(!(await task(foreign,'imaging.list')).some(x=>x.id===i.requestId));
await task(doc,'imaging.report',[i.requestId,'Synthetic reference','Synthetic test report',enc]);
const inv=await task(doc,'orders.lab',[enc,labService,'ROUTINE','Synthetic indication']);
const us=await task(doc,'orders.lab',[enc,'demo-us','ROUTINE','Synthetic dating scan']);
const bill=await task(doc,'bill.submit',[enc,'demo-review']);
const owed=(await task(cash,'queue.cash')).find(x=>x.invoiceId===bill.invoiceId);assert.equal(owed?.lastName,'Cloud'+tag);assert.equal(owed.billType,'Consultation');
assert.ok(Array.isArray(await task(pharm,'queue.pharmacy')));assert.ok(Array.isArray(await task(nurse,'queue.ward')));await task(foreign,'queue.lab',[],403);await task(doc,'queue.cash',[],403);
const k=uuid();await task(cash,'bill.settle',[bill.invoiceId,bill.amount],200,k);
assert.ok((await task(cash,'bill.settle',[bill.invoiceId,bill.amount],200,k)).replayed);
assert.ok((await task(cash,'receipts')).length);
const waiting=(await task(tech,'queue.lab')).find(x=>x.investigationId===inv.id);assert.equal(waiting?.nextStep,'Collect specimen');assert.equal(waiting.lastName,'Cloud'+tag);assert.ok(!(await task(cash,'queue.cash')).some(x=>x.invoiceId===bill.invoiceId));
const rw=await task(rad,'imaging.call',['worklist','{}']);assert.ok(rw.requests.some(x=>x.investigationId===us.id&&x.lastName==='Cloud'+tag),'radiologist sees paid scan');
assert.ok(!(await task(tech,'queue.lab')).some(x=>x.investigationId===us.id),'lab does not see imaging');await task(tech,'lab.collect',[us.id,'x','y'],[404,409]);
const st=await task(rad,'imaging.call',['start',JSON.stringify({investigationId:us.id})]);assert.match(st.accession,/^IMG-/);
const devKey='zkd_'+cr.randomBytes(32).toString('hex'),devId=uuid();deviceIds.push(devId);sql("insert into cloud_core.imaging_devices(hospital_id,id,name,key_hash,created_by) values('"+A+"','"+devId+"','Staging relay "+tag+"','"+cr.createHash('sha256').update(devKey).digest('hex')+"',(select id from cloud_emr.users where hospital_id='"+A+"' order by role='ADMIN' desc,id limit 1))");
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;},el=(g,e,vr,v)=>{const b=Buffer.isBuffer(v)?v:Buffer.from(v.length%2?v+' ':v,'latin1'),long=['OB','OW'].includes(vr),hd=Buffer.alloc(long?12:8);hd.writeUInt16LE(g,0);hd.writeUInt16LE(e,2);hd.write(vr,4,'latin1');long?hd.writeUInt32LE(b.length,8):hd.writeUInt16LE(b.length,6);return Buffer.concat([hd,b]);};
const px=Buffer.alloc(64*32);for(let i=0;i<px.length;i++)px[i]=(i*5+Number('0x'+tag.slice(0,2)))%256;
const dcm=Buffer.concat([Buffer.alloc(128),Buffer.from('DICM'),el(2,0x10,'UI','1.2.840.10008.1.2.1\0'),el(8,0x20,'DA','20261213'),el(0x10,0x10,'PN','Cloud'+tag+'^Fictional'),el(0x10,0x20,'LO',p.hospitalNumber),el(0x11,0x1010,'LT','BPD: 48.0 mm FL: 33.0 mm GA: 20w1d'),el(0x28,2,'US',u16(1)),el(0x28,4,'CS','MONOCHROME2'),el(0x28,0x10,'US',u16(32)),el(0x28,0x11,'US',u16(64)),el(0x28,0x100,'US',u16(8)),el(0x7fe0,0x10,'OW',px)]);
const ing=await fetch(origin+'/api/cloud/imaging/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-key':devKey},body:JSON.stringify({filename:'voluson-'+tag+'.dcm',data:dcm.toString('base64')}),signal:AbortSignal.timeout(30000)});
console.log('ingest '+ing.status);assert.equal(ing.status,201);assert.equal((await ing.json()).matched,true,'relay scan matched by hospital number');
const bad=await fetch(origin+'/api/cloud/imaging/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-key':'zkd_'+'0'.repeat(64)},body:JSON.stringify({filename:'x.dcm',data:dcm.toString('base64')})});assert.equal(bad.status,401);
const rawJpg=Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=','base64');
const comment=Buffer.from(tag,"ascii");
const jpg=Buffer.concat([rawJpg.subarray(0,2),Buffer.from([0xff,0xfe,0,comment.length+2]),comment,rawJpg.subarray(2)]);
await rad({filename:'still-'+tag+'.jpg',data:jpg.toString('base64'),investigationId:us.id,key:uuid()},'',201,A,'/api/cloud/imaging/upload');
await task(rad,'imaging.call',['report',JSON.stringify({investigationId:us.id,findings:'Single live intrauterine fetus (fictional).',impression:'Fictional live intrauterine pregnancy',critical:false})]);
const rr=await task(doc,'imaging.call',['report.read',JSON.stringify({investigationId:us.id})]);assert.equal(rr.impression,'Fictional live intrauterine pregnancy');assert.equal(rr.files.length,2);
const dfile=rr.files.find(f=>f.mime==='application/dicom');assert.equal(dfile.biometrics.bpd,'48.0 mm');
const pv=await doc.send('/api/cloud/imaging/file?id='+dfile.fileId+'&preview=1',{headers:{'x-hospital-id':A}});console.log('preview '+pv.status+' '+pv.headers.get('content-type'));assert.equal(pv.status,200);assert.equal(pv.headers.get('content-type'),'image/png');
const fv=await foreign.send('/api/cloud/imaging/file?id='+dfile.fileId,{headers:{'x-hospital-id':B}});assert.ok([403,404].includes(fv.status),'other hospital cannot open image');
sql("update cloud_core.imaging_devices set revoked_at=now() where id='"+devId+"'");
console.log('PASS radiology order, payment, relay match, upload, report, preview and isolation');
await task(tech,'lab.collect',[inv.id,'Synthetic sample','Synthetic source']);
const tmpl=(api,action,data,expected=200)=>task(api,'templates.call',[action,JSON.stringify(data)],expected);
await tmpl(nurse,'entry',{investigationId:inv.id},403);
const form=await tmpl(tech,'entry',{investigationId:inv.id});assert.equal(form.rows[0].reference,'Synthetic adult interval');
await tmpl(tech,'submit',{investigationId:inv.id,revision:form.revision+1,values:['1'],critical:false},400);
await tmpl(tech,'submit',{investigationId:inv.id,revision:form.revision,values:['1'],critical:false});
assert.equal((await task(sci,'queue.lab')).find(x=>x.investigationId===inv.id)?.nextStep,'Verify result');console.log('PASS staff worklists for cashier, laboratory, pharmacy and ward');
await task(tech,'lab.verify',[inv.id,'Synthetic result'],403);
const review=await task(sci,'lab.review',[inv.id]);assert.match(review.result,/Synthetic adult interval/);
await task(sci,'lab.verify',[inv.id,review.result]);
const child=await desk({action:'REGISTER',key:uuid(),confirmed:false,data:{firstName:'Fictional',lastName:'Child'+tag,dob:'2021-01-01'}},'',201);
const cv=await desk({action:'CHECK_IN',data:{patientId:child.id,registrationServiceId:free}},'',201);
await nurse({action:'TRIAGE',id:cv.id,data:{systolic:110,diastolic:70,pulse:90,respiratoryRate:20,temperature:36.8,spo2:98}});
const ce=(await doc({action:'START',id:cv.id},'',201)).encounterId;
await doc({action:'SAVE_DRAFT',id:ce,data:{history:'Fictional child test',plan:'Fictional test only'}});
const ci=await task(doc,'orders.lab',[ce,labService,'ROUTINE','Fictional child test']);
const cb=await task(doc,'bill.submit',[ce,'demo-review']);await task(cash,'bill.settle',[cb.invoiceId,cb.amount]);
await task(tech,'lab.collect',[ci.id,'Synthetic sample','Synthetic source']);
const childForm=await tmpl(tech,'entry',{investigationId:ci.id});assert.equal(childForm.rows[0].reference,'Synthetic paediatric interval');
await tmpl(tech,'submit',{investigationId:ci.id,revision:childForm.revision,values:['2'],critical:false});
const childReport=await task(sci,'lab.review',[ci.id]);assert.match(childReport.result,/Synthetic paediatric interval/);
await task(sci,'lab.verify',[ci.id,childReport.result]);
await task(doc,'finish.review',[ce,ci.id,'Fictional review',false]);
await task(doc,'finish.complete',[ce,'Fictional closure',null,null]);
console.log('PASS adult and paediatric ranges, stale and unauthorized submissions, independent verification');
await task(doc,'finish.review',[enc,inv.id+','+us.id,'Reviewed fictional results',false]);
const end=await task(doc,'finish.complete',[enc,'Synthetic visit complete',new Date(Date.now()+86400000*5).toISOString(),'Synthetic review']);
assert.equal(end.encounterStatus,'LOCKED');
assert.ok((await task(desk,'front.search',['cloud'+tag])).some(x=>x.patientId===p.id));assert.equal((await task(foreign,'front.search',['cloud'+tag],403)),null);
assert.ok((await task(desk,'front.appointments')).some(x=>x.patientId===p.id&&x.lastName==='Cloud'+tag));await task(desk,'finance.summary',[],403);await task(cash,'finance.summary',[],403);console.log('PASS reception search, appointments and finance access boundary');
const mb=await task(doc,'board.maternity');assert.ok(Array.isArray(mb.labour)&&Array.isArray(mb.antenatal)&&Array.isArray(mb.babies));assert.ok(Array.isArray((await task(nurse,'board.maternity')).labour));
assert.ok(Array.isArray(await task(doc,'board.theatre')));assert.ok(Array.isArray(await task(nurse,'board.theatre')));await task(cash,'board.theatre',[],403);await task(desk,'board.maternity',[],403);
assert.ok(Array.isArray(await task(tech,'queue.lab')));assert.ok(Array.isArray(await task(desk,'front.appointments')));console.log('PASS maternity and theatre boards and faster policy checks');
await task(doc,'setup.list',[],403);await task(cash,'setup.list',[],403);const t0=Date.now();for(let i=0;i<3;i++)await doc(null,'',200);console.log('Doctor workspace read average ms '+Math.round((Date.now()-t0)/3));console.log('PASS hospital setup refused for non-administrators');
const pl=await task(pharm,'setup.list');assert.equal(pl.services.length,0);assert.ok(Array.isArray(pl.drugs));
await task(pharm,'setup.save',['ward.create',JSON.stringify({name:'Not allowed '+tag})],403);await task(pharm,'setup.save',['stock.receive',JSON.stringify({drugItemId:'missing',batchNumber:'x',expiryDate:'2020-01-01',quantity:1})],400);
assert.ok(Array.isArray(await task(doc,'ward.mine')));await task(nurse,'ward.mine',[],403);console.log('PASS pharmacist stock scope and doctor inpatient list');
const hb=await task(desk,'board.hmo');assert.ok(Array.isArray(hb.enrolments)&&Array.isArray(hb.authorizations)&&Array.isArray(hb.claims));assert.equal((await task(cash,'board.hmo')).enrolments.length,0);await task(doc,'board.hmo',[],403);console.log('PASS HMO desk board scope');
const mod=(api,op,t,data={},e=200)=>task(api,op,[t,JSON.stringify(data)],e);
const ym=new Date().toISOString().slice(0,7);assert.ok(Array.isArray((await mod(acct,'money.call','payroll.month',{monthYear:ym})).staff));assert.ok(Array.isArray((await task(acct,'finance.summary')).byMethod));
await mod(nurse,'money.call','payroll.month',{monthYear:ym},403);assert.ok(Array.isArray(await mod(nurse,'money.call','payslips')));
const ex=await mod(acct,'money.call','expense.record',{amount:'1.00',category:'Staging check',description:'Fictional staging expense',date:new Date().toISOString().slice(0,10)});assert.ok(ex.expenseId);await mod(acct,'money.call','expense.approve',{expenseId:ex.expenseId},403);
const rp=await mod(doc,'docs.call','report.create',{patientId:p.id,reportType:'GENERAL',clinicalSummary:'Fictional staging report'});assert.match(rp.certificateNo,/^MR-/);
assert.ok((await mod(desk,'docs.call','list')).some(x=>x.id===rp.id));await mod(desk,'docs.call','report.create',{patientId:p.id,reportType:'GENERAL',clinicalSummary:'Not allowed'},403);
try{await fees(task,cash,rp.id)}catch(e){console.log('FAIL document fees '+e.message.slice(0,150));process.exitCode=1}
await mod(doc,'docs.call','void',{kind:'REPORT',id:rp.id,reason:'Staging check void'});
try{await insuredImaging({task,mod,desk,nurse,doc,rad,cash,free})}catch(e){console.log('FAIL HMO imaging '+e.message.slice(0,150));process.exitCode=1}
await mod(nurse,'office.call','handover.submit',{shift:'MORNING',department:'Staging ward '+tag,notes:'Fictional handover'});
const hv=(await mod(doc,'office.call','handover.list')).find(x=>x.department==='Staging ward '+tag);assert.ok(hv);await mod(doc,'office.call','handover.takeover',{handoverId:hv.handoverId});
assert.ok(Array.isArray((await mod(nurse,'office.call','roster.week')).shifts));await mod(nurse,'office.call','roster.set',{staffId:'x',date:'2026-12-14',shift:'NIGHT',department:'X'},403);
console.log('PASS accountant role, documents, handover and payroll boundaries');
const ph=await desk({action:'REGISTER',key:uuid(),confirmed:true,data:{firstName:'Fictional',lastName:'Phone'+tag,phone:'08031234567'}},'',[200,201]);
const wm=await mod(doc,'messages.call','queue',{patientId:ph.id,kind:'RESULT_READY',body:'Fictional staging message. Please ignore.'});assert.equal(wm.status,'NOT_SENT_STAGING','staging never sends WhatsApp');
await mod(doc,'messages.call','queue',{patientId:p.id,kind:'GENERAL',body:'Hello'},400);await mod(nurse,'messages.call','outbox',{},403);await mod(doc,'messages.call','dispatch',{},400);
assert.ok((await mod(desk,'messages.call','outbox')).some(x=>x.messageId===wm.messageId));console.log('PASS WhatsApp outbox recorded without sending');
assert.ok((await task(doc,'followups')).some(x=>x.encounterId===enc));
assert.ok((await task(doc,'history',[p.id])).some(x=>x.id===enc));
assert.equal((await task(foreign,'history',[p.id])).length,0);
console.log('PASS worklist, eight synthetic staff across two hospitals, stock, imaging, lab, receipt replay, follow-up and locked history');
}
assert.equal(sql("select active from cloud_core.platform_operators where id='"+op+"'"),'f');
sql("begin;update cloud_core.platform_operators set active=true where id='"+op+"';insert into cloud_core.platform_operator_sessions(id,operator_id,expires_at) values('"+sid+"','"+op+"',clock_timestamp()+interval '10 minutes');commit;");
main().catch(err=>{console.error('FAIL QA failed '+err.message.slice(0,160),err.stack.split('\n').find(x=>x.includes('setup.cjs:')));process.exitCode=1}).finally(()=>{
 if(feeService)sql("update cloud_emr.services set \"isActive\"=false,code=NULL where hospital_id='"+A+"' and id='"+feeService+"'");
 for(const id of deviceIds)sql("update cloud_core.imaging_devices set revoked_at=coalesce(revoked_at,now()) where id='"+id+"'");
 sql("update cloud_emr.services set \"isActive\"=false where hospital_id='"+A+"' and id='"+labService+"'");
 for(const {id,h} of users){
 sql("begin;update cloud_core.staff_login_credentials set active=false where identity_id='"+id+"';update cloud_core.sessions set revoked_at=clock_timestamp() where identity_id='"+id+"' and revoked_at is null;commit;");
 try{exec("select cloud_core.deactivate_onboarded_staff("+args+",'"+h+"','"+id+"','Staging test ended',gen_random_uuid())")}catch{console.log('Check staff deactivation')}
 }
 sql("begin;update cloud_core.platform_operator_sessions set revoked_at=clock_timestamp() where id='"+sid+"';update cloud_core.platform_operators set active=false where id='"+op+"';commit;");
 console.log('Active test credentials '+sql("select count(*) from cloud_core.staff_login_credentials where active and right(login_name,8)='"+tag+"'"));
});
