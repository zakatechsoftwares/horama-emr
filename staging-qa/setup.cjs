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
const exec=s=>sql(s,true),args="'"+op+"','"+sid+"'",users=[],tag=e.WALKTHROUGH_TAG;
function link(h,role,login){
 const id=uuid(),email=login+'-'+tag+'@example.invalid',subject='staff:'+id;
 sql("insert into cloud_core.identities(id,email) values('"+id+"','"+email+"')");
 exec("select cloud_core.link_onboarded_staff("+args+",'"+h+"','"+id+"',jsonb_build_object('email','"+email+"','firstName','Fictional','lastName','"+login+"','role','"+role+"','reference','Isolated test "+tag+"'),gen_random_uuid())");
 if(role==='ADMIN')return;
 const hash=e.WALKTHROUGH_HASH;
 users.push({id,h});
 sql("begin;insert into cloud_core.auth_bindings(issuer,subject,identity_id) values('"+origin+"','"+subject+"','"+id+"');insert into cloud_core.staff_login_credentials(hospital_id,login_name,identity_id,issuer,subject,password_hash) values('"+h+"','"+login+tag+"','"+id+"','"+origin+"','"+subject+"','"+hash+"');commit;");
 return {h,login:login+tag};
}

if(!/^[a-f0-9]{8}$/.test(tag)||!/^scrypt:[a-f0-9]{64}:[a-f0-9]{64}$/.test(e.WALKTHROUGH_HASH||''))throw Error('Fictional credentials required');
assert.equal(sql("select active from cloud_core.platform_operators where id='"+op+"'"),'f');
function enable(){sql("begin;update cloud_core.platform_operators set active=true where id='"+op+"';insert into cloud_core.platform_operator_sessions(id,operator_id,expires_at) values('"+sid+"','"+op+"',now()+interval '3 minutes') on conflict(id) do update set expires_at=excluded.expires_at,revoked_at=null;commit;")}
function disable(){sql("begin;update cloud_core.platform_operator_sessions set revoked_at=now() where id='"+sid+"';update cloud_core.platform_operators set active=false where id='"+op+"';commit;")}
function cleanup(){
 for(const {id,h} of users)sql("begin;update cloud_core.staff_login_credentials set active=false where identity_id='"+id+"';update cloud_core.sessions set revoked_at=now() where identity_id='"+id+"' and revoked_at is null;commit;");
 enable();
 try{for(const {id,h} of users)exec("select cloud_core.deactivate_onboarded_staff("+args+",'"+h+"','"+id+"','Visible walkthrough completed',gen_random_uuid())");}finally{disable()}
 console.log('PASS temporary staff disabled');
}
async function run(){
 try{
  enable();
  try{for(const [role,name] of [['RECEPTIONIST','visdesk'],['NURSE','visnurse'],['DOCTOR','visdoc'],['CASHIER','viscash'],['LAB_TECHNICIAN','vislab'],['LAB_SCIENTIST','visverify'],['PHARMACIST','vispharm'],['RADIOLOGIST','visrad']])link(A,role,name);}
  finally{disable()}
  console.log('PASS visible fictional staff ready');
  await new Promise(r=>{const timer=setTimeout(r,120*60000);process.once('SIGTERM',()=>{clearTimeout(timer);r()});});
 }finally{cleanup()}
}
run().catch(e=>{console.log('FAIL '+e.message.slice(0,160));process.exitCode=1});
