const assert=require('node:assert/strict');
const {directGoogle,callback}=require('../server/operator-google.cjs');
const origin='https://operator.example';
async function test(){
 let request,profile,accepted=0,started=0;
 const client={
  generateAuthUrl(opts){request=opts;return 'https://accounts.google.com/?state='+opts.state},
  async getToken(opts){
   assert.equal(require('node:crypto').createHash('sha256').update(opts.codeVerifier).digest('base64url'),request.code_challenge);
   return {tokens:{id_token:'fake'}};
  },
  async verifyIdToken(){return {getPayload:()=>profile}}
 };
 const failures=[];
 const route=directGoogle({report:s=>failures.push(s),origin,clientId:'test',client,page:(s,status)=>new Response(s,{status}),
  exchange:async(p,i)=>{accepted++;if(i)assert.equal(i,'x'.repeat(43));return {sub:'id',jti:'sid'}},
  begin:async p=>{started++;assert.equal(p.sid,'sid');return new Response('MFA')}});
 async function start(path='/google'){
  const r=await route(new Request(origin+path,{method:'POST',headers:{origin},body:new URLSearchParams({invite:'x'.repeat(43)})}));
  assert.equal(r.status,303);
  assert(!r.headers.get('location').includes('x'.repeat(43)));
  profile={email:'zakatechsoftware@gmail.com',email_verified:true,nonce:request.nonce,aud:'test',exp:Date.now()/1000+60};
  const cookie=r.headers.get('set-cookie').split(';')[0];
  return (state=request.state)=>route(new Request(origin+callback+'?code=fake&state='+state,{headers:{cookie}}));
 }
 const legacy=await route(new Request(origin+'/google'));
 assert.equal(legacy.status,303,'old /google links go to the one sign-in page');
 assert.equal(legacy.headers.get('location'),'/');
 const invitation=await route(new Request(origin+'/enroll'));
 assert.match(await invitation.text(),/Accept a Google invitation/);
 let finish=await start();
 profile.email='ZakatechSoftware@gmail.com';
 assert.equal((await finish('wrong')).status,403);
 assert.equal(await (await finish()).text(),'MFA');
 assert.equal((await finish()).status,403);
 for(const change of [{nonce:'wrong'},{email_verified:false},{email:'other@example.com'},{aud:'other'},{exp:1}]){
  finish=await start();Object.assign(profile,change);assert.equal((await finish()).status,403);
 }
 assert(failures.includes('claims')&&failures.includes('account'));
 const saved=client.getToken;
 client.getToken=async()=>{throw Error('sensitive')};
 finish=await start();
 const denied=await finish();
 assert.equal(denied.status,403);
 assert.equal(failures.at(-1),'token');
 assert(!(await denied.text()).includes('sensitive'));
 client.getToken=saved;
 finish=await start('/enroll');
 assert.equal((await finish()).headers.get('location'),origin+'/enrolled');
 assert.equal(accepted,2);assert.equal(started,1);
}
test().catch(e=>{console.error(e);process.exitCode=1});

 // Exercise the staging composition with distinct synthetic connections.
function checkWiring(){
 const fs=require('node:fs'),vm=require('node:vm'),dbs=[];
 class PrismaClient { constructor({datasourceUrl}){this.role=new URL(datasourceUrl).username} }
 const dsn=role=>'postgresql://'+role+'@postgres-n8lf.railway.internal/zakatech_cloud_staging';
 const env={OPERATOR_AUTH_URL:dsn('zak_ops_auth'),OPERATOR_PROVISION_URL:dsn('zak_ops_provision'),
  CLOUD_AUTH_DATABASE_URL:dsn('test_login'),GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',
  CLOUD_BRIDGE_ISSUER:'https://issuer.example',OPERATOR_ORIGIN:origin};
 const mocks={
  'node:http':{createServer:()=>({listen(){}})},'@prisma/client':{PrismaClient},
  './authentication.cjs':{createAuthentication(db){dbs.push(db.role);return {db}}},
  './provisioning.cjs':{createProvisioning:()=>({})},'./monnify-sandbox.cjs':{},
  './operator-dashboard.cjs':{dashboard({reminderMode}){assert.equal(reminderMode,'off')}},'./self-service.cjs':{selfService(){}},
  './renewal-reminders.cjs':{worker(db,{env:settings}){assert.equal(db.role,'zak_ops_provision');assert.equal(settings,env);return {scan:async()=>{}}},configuration:()=> 'off'},
  './operator-gate.cjs':{gate({auth,direct}){assert(direct);assert.equal(auth.role,'zak_ops_auth')}},
  './operator-google.cjs':{callback},'google-auth-library':{OAuth2Client:class{}},
  './nextauth-bridge.cjs':{createNextAuthBridge({db,exchange}){assert.equal(db.role,'test_login');assert.equal(exchange.db,db)}},
  'node:crypto':{randomBytes:()=>'',generateKeyPairSync:()=>({privateKey:{export(){}}})}
 };
 const run=()=>vm.runInNewContext(fs.readFileSync(require.resolve('../server/operator-staging.cjs'),'utf8'),
  {URL,process:{env},require:key=>mocks[key],setInterval:()=>({unref(){}}),console:{error(){}}});
 run();
 assert.deepEqual(dbs,['zak_ops_auth','test_login']);
 env.CLOUD_AUTH_DATABASE_URL=env.OPERATOR_AUTH_URL;
 assert.throws(run,/Separate staging tenant/);
}
checkWiring();
