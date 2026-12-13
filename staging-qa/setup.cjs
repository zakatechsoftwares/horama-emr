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
async function main(){
 const b=sql("select id from cloud_core.hospitals where slug='isolation-test'");
 assert.match(b,/^[a-f0-9-]{36}$/);
 const left=await auth(link(A,'DOCTOR','loadleft')),right=await auth(link(b,'DOCTOR','loadright'));
 const durations=[];
 for(let i=0;i<6;i++){
  const batch=await Promise.all(Array.from({length:4},async(_,n)=>{
   const x=n%2===0?left:right;
   const start=performance.now();
   const r=await x.send('/api/cloud/clinical',{method:'POST',headers:{origin,'content-type':'application/json','x-hospital-id':x.h},body:JSON.stringify({action:'DEPARTMENT',op:'worklist',values:[],key:uuid()})});
   assert.equal(r.status,200);assert.ok(Array.isArray(await r.json()));
   durations.push(Math.round(performance.now()-start));
  }));
 }
 await left({action:'DEPARTMENT',op:'worklist',values:[],key:uuid()},'',403,b);
 await right({action:'DEPARTMENT',op:'worklist',values:[],key:uuid()},'',403,A);
 durations.sort((a,b)=>a-b);
 console.log('PASS 24 authenticated worklist reads, 4 concurrent, two hospitals, p95 '+durations[Math.ceil(.95*durations.length)-1]+' ms, and cross-hospital denial');
}
assert.equal(sql("select active from cloud_core.platform_operators where id='"+op+"'"),'f');
sql("begin;update cloud_core.platform_operators set active=true where id='"+op+"';insert into cloud_core.platform_operator_sessions(id,operator_id,expires_at) values('"+sid+"','"+op+"',clock_timestamp()+interval '10 minutes');commit;");
main().catch(err=>{console.error('FAIL QA failed '+err.message.slice(0,160),err.stack.split('\n').find(x=>x.includes('setup.cjs:')));process.exitCode=1}).finally(()=>{
 for(const {id,h} of users){
 sql("begin;update cloud_core.staff_login_credentials set active=false where identity_id='"+id+"';update cloud_core.sessions set revoked_at=clock_timestamp() where identity_id='"+id+"' and revoked_at is null;commit;");
 try{exec("select cloud_core.deactivate_onboarded_staff("+args+",'"+h+"','"+id+"','Staging test ended',gen_random_uuid())")}catch{console.log('Check staff deactivation')}
 }
 sql("begin;update cloud_core.platform_operator_sessions set revoked_at=clock_timestamp() where id='"+sid+"';update cloud_core.platform_operators set active=false where id='"+op+"';commit;");
 console.log('Active test credentials '+sql("select count(*) from cloud_core.staff_login_credentials where active and right(login_name,8)='"+tag+"'"));
});
