'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {selfService} = require('../server/self-service.cjs');
const origin = 'https://hospital.example.invalid';
const fields = {name:'Fictional Hospital',slug:'fictional-hospital',first:'Ada',last:'Pilot',email:'Ada@example.invalid',plan:'STANDARD_V1'};
function fixture(fail=false) {
  let clock=0;
  const mail=[], writes=[], events=[];
  const app=selfService({origin,signInOrigin:origin,log:{info:m=>events.push(m)},
    verificationOptions:{db:null,now:()=>clock,send:async(email,code)=>{if(fail)throw Error();mail.push({email,code});}},
    provision:{$queryRaw:async(sql,...args)=>{
      assert.match(sql.join('?'),/horama_signup/);
      writes.push(args);
      return [{result:args[6]?{review:true}:{lookalike:true,hospital:'Pilot',slug:'pilot'}}];
    }}
  });
  const post=async (values,ip='192.0.2.1')=>app.handle(new Request(origin+'/apply',{method:'POST',
    headers:{'x-real-ip':ip},body:new URLSearchParams(values)}),(html,status=200)=>({html,status}));
  async function request() {
    const {html}=await post(fields);
    return {challenge:html.match(/name="challenge" value="([a-f0-9]+)"/)[1],code:mail.at(-1).code};
  }
  return {post,request,mail,writes,events,advance:ms=>clock+=ms};
}
test('no creation before verification, server-held fields, one-time review',async()=>{
  const f=fixture();
  const c=await f.request();
  assert.equal(f.writes.length,0);
  assert.match(c.code,/^\d{8}$/);
  const {html}=await f.post({...c,email:'other@example.invalid',different:'yes'});
  assert.equal(f.writes[0][2],'ada@example.invalid');
  assert.equal(f.writes[0][6],false);
  assert.equal((await f.post(c)).status,400);
  const review=html.match(/name="review" value="([a-f0-9]+)"/)[1];
  assert.equal((await f.post({review,email:'other@example.invalid'})).status,200);
  assert.equal(f.writes[1][2],'ada@example.invalid');
  assert.equal(f.writes[1][6],true);
  assert.equal((await f.post({review})).status,400);
  assert.equal(f.writes.length,2);
  assert.ok(f.events.every(e=>!e.includes(c.code)&&!e.includes('@')));
});
test('expired code, five failures and direct review cannot create a hospital',async()=>{
  const f=fixture(), c=await f.request();
  for(let i=0;i<5;i++)assert.equal((await f.post({...c,code:'bad'})).status,400);
  assert.equal((await f.post(c)).status,400);
  f.advance(61000);
  const d=await f.request();
  f.advance(600000);
  assert.equal((await f.post(d)).status,400);
  assert.equal((await f.post({...fields,different:'yes'})).status,400);
  assert.equal(f.writes.length,0);
});
test('only one simultaneous submission succeeds',async()=>{
  const f=fixture(),c=await f.request();
  await Promise.all([f.post(c),f.post(c)]);
  assert.equal(f.writes.length,1);
});
test('source, email, cooldown and reset limits',async()=>{
  const f=fixture();
  await f.request();
  assert.equal((await f.post({...fields,email:'ada@example.invalid'},'192.0.2.2')).status,429);
  for(let i=0;i<2;i++){f.advance(61000);await f.request();}
  f.advance(61000);
  assert.equal((await f.post(fields,'192.0.2.3')).status,429);
  assert.equal(f.mail.length,3);
  for(let i=0;i<7;i++)assert.equal((await f.post({...fields,email:i+'@example.invalid'})).status,200);
  assert.equal((await f.post({...fields,email:'next@example.invalid'})).status,429);
  f.advance(3600001);
  assert.equal((await f.post(fields)).status,200);
});
test('missing mail delivery fails closed and no legacy bypass',async()=>{
  const f=fixture(true);
  assert.equal((await f.post(fields)).status,503);
  assert.equal((await f.post({...fields,review:'invalid'})).status,400);
  assert.equal(f.writes.length,0);
});
test('global mail cap across addresses',async()=>{
  const f=fixture();
  for(let i=1;i<=61;i++){
    const r=await f.post({...fields,email:i+'@example.invalid'},'192.0.2.'+i);
    assert.equal(r.status,i===61?429:200);
  }
  assert.equal(f.mail.length,60);
});
test('default mail path verifies before provisioning and setup link delivery', async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original;});
  let otp, created=0, setup=0;
  global.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);
    if(url==='https://api.resend.com/emails'){
      assert.deepEqual(body.to,['ada@example.invalid']);
      otp=body.text.match(/\b[0-9]{8}\b/)[0];
    }else{
      assert.equal(url,origin+'/api/cloud/admin-setup/request');
      assert.equal(body.email,'ada@example.invalid');
      assert.equal(created,1);
      setup++;
    }
    return new Response('{}');
  };
  const app=selfService({origin,apiOrigin:origin,signInOrigin:origin,log:{},
    verificationOptions:{db:null,env:{RESEND_API_KEY:'test',CLOUD_INVITE_FROM:'test@example.invalid'}},
    provision:{$queryRaw:async()=>{created++;return [{result:{email:'ada@example.invalid',slug:fields.slug}}];}}});
  const post=data=>app.handle(new Request(origin+'/apply',{method:'POST',body:new URLSearchParams(data)}),html=>html);
  const html=await post(fields);
  assert.equal(created,0);
  assert.equal(setup,0);
  assert.ok(!html.includes('value="'+otp+'"'));
  const challenge=html.match(/name="challenge" value="([a-f0-9]+)"/)[1];
  assert.match(await post({challenge,code:otp}),/Your hospital is ready/);
  assert.equal(created,1);
  assert.equal(setup,1);
});

// Durable store (migration 128): a fake database that behaves like the SQL functions.
function fakeDb({missing=false}={}){
  const limits=new Map(), challenges=new Map(), calls=[];
  return {calls,challenges,$queryRaw:async(sql,...a)=>{
    const q=sql.join('?'); calls.push(q.match(/cloud_core\.(\w+)/)?.[1]);
    if(missing&&/signup_/.test(q)){const e=Error('function cloud_core.signup_allow does not exist');e.meta={code:'42883'};throw e;}
    if(/signup_allow/.test(q)){const [k,cap]=a;const n=(limits.get(k)||0)+1;limits.set(k,n);return [{ok:n<=cap}];}
    if(/signup_challenge_put/.test(q)){const [k,kind,f,h]=a;challenges.set(k,{kind,fields:JSON.parse(f),h,left:5});return [{x:null}];}
    if(/signup_challenge_take/.test(q)){const [k,kind,h]=a;const c=challenges.get(k);
      if(!c||c.kind!==kind)return [{r:{invalid:true}}];
      if(kind==='CODE'&&c.h!==h){if(--c.left<=0){challenges.delete(k);return [{r:{invalid:true}}];}return [{r:{incorrect:true}}];}
      challenges.delete(k);return [{r:{fields:c.fields}}];}
    if(/horama_signup/.test(q))return [{result:{email:'ada@example.invalid',slug:'pilot'}}];
    throw Error('unexpected '+q);
  }};
}
async function durableFixture(db){
  const mail=[];
  const app=selfService({origin,signInOrigin:origin,log:{info(){},warn(){}},provision:db,
    verificationOptions:{send:async(email,code)=>{mail.push(code);}}});
  const post=v=>app.handle(new Request(origin+'/apply',{method:'POST',headers:{'x-real-ip':'192.0.2.9'},body:new URLSearchParams(v)}),(html,status=200)=>({html,status}));
  return {post,mail};
}
test('durable store: challenge held in the database, code single use, survives a new process',async()=>{
  const db=fakeDb();
  const a=await durableFixture(db);
  const {html}=await a.post(fields);
  const challenge=html.match(/name="challenge" value="([a-f0-9]+)"/)[1];
  assert.equal(db.challenges.size,1,'challenge stored in the database, not memory');
  assert.ok(!JSON.stringify([...db.challenges.values()]).includes(a.mail[0]),'code never stored in plain text');
  const b=await durableFixture(db); // a restarted (or second) operator sees the same challenge
  assert.equal((await b.post({challenge,code:'00000000'===a.mail[0]?'11111111':'00000000'})).status,400,'wrong code');
  const ok=await b.post({challenge,code:a.mail[0]});
  assert.equal(ok.status,200,'right code accepted by another process');
  assert.match((await a.post({challenge,code:a.mail[0]})).html,/invalid or expired/,'code is single use');
  assert.ok(db.calls.includes('signup_allow'),'limits counted in the database');
});
test('durable store: falls back to memory when migration 128 is missing',async()=>{
  const db=fakeDb({missing:true});
  const a=await durableFixture(db);
  const {html}=await a.post(fields);
  const challenge=html.match(/name="challenge" value="([a-f0-9]+)"/)[1];
  assert.equal((await a.post({challenge,code:a.mail[0]})).status,200);
});

test('invalid form fields give clear feedback, retain safe values and never send mail', async()=>{
  const f=fixture();
  const cases=[
    [{name:'AB'},'Hospital name must'],
    [{slug:'12@hospital'},'Hospital code must start with a letter'],
    [{first:''},'first name'],
    [{last:''},'last name'],
    [{email:'not-an-email'},'valid administrator email'],
    [{plan:'unsupported'},'Choose Basic, Standard or Premium']
  ];
  for(const [change,message] of cases){
    const r=await f.post({...fields,...change});
    assert.equal(r.status,400);
    assert.ok(r.html.includes(message));
    assert.match(r.html,/name="slug"/);
    assert.match(r.html,/Email my verification code/);
    assert.doesNotMatch(r.html,/request is invalid or expired/);
  }
  const unsafe=await f.post({...fields,name:'<img src=x onerror=alert(1)>',slug:'1invalid',plan:'PREMIUM_V1'});
  assert.match(unsafe.html,/&lt;img/);
  assert.doesNotMatch(unsafe.html,/<img/);
  assert.match(unsafe.html,/value="PREMIUM_V1" selected/);
  assert.equal(f.mail.length,0);
  assert.equal(f.writes.length,0);
  assert.ok(f.events.every(e=>!e.includes('@')&&!e.includes('Fictional Hospital')));
  assert.ok(f.events.some(e=>e.includes('invalid-form:slug')));
});
test('mobile-friendly hospital code formatting is canonical before verification or provisioning',async()=>{
  const f=fixture();
  const r=await f.post({...fields,slug:'Unity Hospital'});
  assert.equal(r.status,200);
  assert.equal(f.mail.length,1);
  assert.equal(f.writes.length,0);
  const challenge=r.html.match(/name="challenge" value="([a-f0-9]+)"/)[1];
  assert.equal((await f.post({challenge,code:f.mail[0].code})).status,200);
  assert.equal(f.writes[0][1],'unity-hospital');
  assert.equal((await f.post({challenge,code:f.mail[0].code})).status,400);
  assert.equal(f.writes.length,1);
});

test('post-grace quote does not claim an expired service period; paid and review links are clear',async()=>{
  const token='a'.repeat(64);
  let state={hospital:'Fictional <Hospital>',slug:'fictional-hospital',kind:'MONTHLY',amountKobo:'15000000',paid:false,payable:true,reactivation:true,periodStart:null,periodEnd:null};
  const app=selfService({origin,signInOrigin:origin,verificationOptions:{db:null},provision:{$queryRaw:async(sql)=>{
    if(sql.join('?').includes('horama_pay_pending'))return [];
    assert.match(sql.join('?'),/horama_pay_view/);
    return [{result:state}];
  }}});
  const get=step=>app.handle(new Request(origin+'/pay/'+token+(step||'')),(html,status=200)=>({html,status}));
  const before=await get();
  assert.match(before.html,/one month starting when payment is verified/);
  assert.match(before.html,/No charge for inactive time/);
  assert.match(before.html,/Fictional &lt;Hospital&gt;/);
  assert.doesNotMatch(before.html,/Monthly subscription,  to /);
  assert.match((await get('/done')).html,/Payment not confirmed yet/);
  state={...state,payable:false,reviewRequired:true};
  assert.equal((await get()).status,409);
  assert.match((await get('/done')).html,/do not pay again/);
  state={...state,paid:true,reviewRequired:false,periodStart:'2026-12-25T10:00:00Z',periodEnd:'2027-01-25T10:00:00Z'};
  assert.match((await get('/done')).html,/Reactivated monthly subscription, 25 December 2026 to 25 January 2027/);
  assert.match((await get()).html,/Already paid/);
});
