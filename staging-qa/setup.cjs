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
const deviceIds=[];
async function main(){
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
const p=await desk({action:'REGISTER',key:uuid(),confirmed:false,data:{firstName:'Fictional',lastName:'Cloud'+tag}},'',201);
const v=await desk({action:'CHECK_IN',data:{patientId:p.id,registrationServiceId:free}},'',201);
await nurse({action:'TRIAGE',id:v.id,data:{systolic:120,diastolic:80,pulse:72,respiratoryRate:16,temperature:36.8,spo2:98}});
const enc=(await doc({action:'START',id:v.id},'',201)).encounterId;
const open=(await task(doc,'worklist')).find(x=>x.encounterId===enc);assert.equal(open?.patientId,p.id);assert.equal(open.lastName,'Cloud'+tag);
assert.ok(!(await task(foreign,'worklist')).some(x=>x.encounterId===enc));await task(nurse,'worklist',[],403);console.log('PASS doctor worklist scoped to own hospital and doctor');
await doc({action:'SAVE_DRAFT',id:enc,data:{history:'Synthetic history',plan:'Fictional test plan'}});
const i=await task(doc,'imaging.request',[enc,'Fictional study','Staging validation']);
assert.ok(!(await task(foreign,'imaging.list')).some(x=>x.id===i.requestId));
await task(doc,'imaging.report',[i.requestId,'Synthetic reference','Synthetic test report',enc]);
const inv=await task(doc,'orders.lab',[enc,'demo-lab','ROUTINE','Synthetic indication']);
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
const retry=await fetch(origin+'/api/cloud/imaging/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-key':devKey},body:JSON.stringify({filename:'voluson-'+tag+'.dcm',data:dcm.toString('base64')}),signal:AbortSignal.timeout(30000)});assert.equal(retry.status,201);
assert.equal((await retry.json()).duplicate,true);
console.log('PASS synthetic relay retry deduplicated');
const bad=await fetch(origin+'/api/cloud/imaging/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-key':'zkd_'+'0'.repeat(64)},body:JSON.stringify({filename:'x.dcm',data:dcm.toString('base64')})});assert.equal(bad.status,401);
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=','base64');
const comment=Buffer.from(tag,"ascii");
const jpg=Buffer.concat([jpeg.subarray(0,2),Buffer.from([255,254,0,comment.length+2]),comment,jpeg.subarray(2)]);
await rad({filename:'still-'+tag+'.jpg',data:jpg.toString('base64'),investigationId:us.id,key:uuid()},'',201,A,'/api/cloud/imaging/upload');
await task(rad,'imaging.call',['report',JSON.stringify({investigationId:us.id,findings:'Single live intrauterine fetus (fictional).',impression:'Fictional live intrauterine pregnancy',critical:false})]);
const rr=await task(doc,'imaging.call',['report.read',JSON.stringify({investigationId:us.id})]);assert.equal(rr.impression,'Fictional live intrauterine pregnancy');assert.equal(rr.files.length,2);
const dfile=rr.files.find(f=>f.mime==='application/dicom');assert.equal(dfile.biometrics.bpd,'48.0 mm');
const pv=await doc.send('/api/cloud/imaging/file?id='+dfile.fileId+'&preview=1',{headers:{'x-hospital-id':A}});console.log('preview '+pv.status+' '+pv.headers.get('content-type'));assert.equal(pv.status,200);assert.equal(pv.headers.get('content-type'),'image/png');
const fv=await foreign.send('/api/cloud/imaging/file?id='+dfile.fileId,{headers:{'x-hospital-id':B}});assert.ok([403,404].includes(fv.status),'other hospital cannot open image');
sql("update cloud_core.imaging_devices set revoked_at=now() where id='"+devId+"'");
assert.equal(sql("select count(*) from cloud_emr.cloud_imaging_files where hospital_id='"+A+"' and investigation_id='"+us.id+"' and object_key='imaging/v1/'||id::text and data is null"),'2');
const original=await doc.send('/api/cloud/imaging/file?id='+dfile.fileId,{headers:{'x-hospital-id':A}});assert.equal(original.status,200);
assert.deepEqual(Buffer.from(await original.arrayBuffer()),dcm);
const bitmap=rr.files.find(f=>f.mime==='image/jpeg');
const fetched=await doc.send('/api/cloud/imaging/file?id='+bitmap.fileId,{headers:{'x-hospital-id':A}});assert.equal(fetched.status,200);
assert.deepEqual(Buffer.from(await fetched.arrayBuffer()),jpg);
const legacy=sql("select id from cloud_emr.cloud_imaging_files where hospital_id='"+A+"' and object_key is null and data is not null limit 1");
assert.match(legacy,/^[a-f0-9-]{36}$/);
const legacyRead=await rad.send('/api/cloud/imaging/file?id='+legacy,{headers:{'x-hospital-id':A}});assert.equal(legacyRead.status,200);
const oldSize=sql("select size_bytes from cloud_emr.cloud_imaging_files where hospital_id='"+A+"' and id='"+legacy+"'");
assert.equal((await legacyRead.arrayBuffer()).byteLength,Number(oldSize));
const revoked=await fetch(origin+'/api/cloud/imaging/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-key':devKey},body:JSON.stringify({filename:'revoked.dcm',data:dcm.toString('base64')})});assert.equal(revoked.status,401);
console.log('PASS bucket-backed relay and upload, exact download bytes, legacy PostgreSQL read, previews and hospital isolation');

}
assert.equal(sql("select active from cloud_core.platform_operators where id='"+op+"'"),'f');
sql("begin;update cloud_core.platform_operators set active=true where id='"+op+"';insert into cloud_core.platform_operator_sessions(id,operator_id,expires_at) values('"+sid+"','"+op+"',clock_timestamp()+interval '10 minutes');commit;");
main().catch(err=>{console.error('FAIL QA failed '+err.message.slice(0,160),err.stack.split('\n').find(x=>x.includes('setup.cjs:')));process.exitCode=1}).finally(()=>{
 for(const id of deviceIds)sql("update cloud_core.imaging_devices set revoked_at=coalesce(revoked_at,now()) where id='"+id+"'");
 for(const {id,h} of users){
 sql("begin;update cloud_core.staff_login_credentials set active=false where identity_id='"+id+"';update cloud_core.sessions set revoked_at=clock_timestamp() where identity_id='"+id+"' and revoked_at is null;commit;");
 try{exec("select cloud_core.deactivate_onboarded_staff("+args+",'"+h+"','"+id+"','Staging test ended',gen_random_uuid())")}catch{console.log('Check staff deactivation')}
 }
 sql("begin;update cloud_core.platform_operator_sessions set revoked_at=clock_timestamp() where id='"+sid+"';update cloud_core.platform_operators set active=false where id='"+op+"';commit;");
 console.log('Active test credentials '+sql("select count(*) from cloud_core.staff_login_credentials where active and right(login_name,8)='"+tag+"'"));
});
