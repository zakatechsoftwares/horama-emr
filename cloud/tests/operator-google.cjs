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
 assert.equal(legacy.headers.get('location'),'https://zakatech-hms.up.railway.app/platform');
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
