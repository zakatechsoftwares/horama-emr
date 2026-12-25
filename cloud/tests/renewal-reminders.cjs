const {test}=require('node:test'),assert=require('node:assert/strict');
const {worker,configuration,message,kinds}=require('../server/renewal-reminders.cjs');
const env={CLOUD_RENEWAL_EMAIL_MODE:'send',RESEND_API_KEY:'disposable',CLOUD_INVITE_FROM:'billing@example.invalid'};
const signInOrigin='https://clinical.example.invalid';
const item=(kind='DUE_7',id='00000000-0000-4000-8000-000000000001')=>({id,kind,recipient:'owner@example.invalid',slug:'fictional-hospital',dueAt:'2026-12-31T10:00:00Z',courtesyUntil:'2027-01-04T10:00:00Z'});
function fixture(items,{ready=true}={}){
 let calls=0;const finished=[];
 const db={$queryRaw:async(strings,...args)=>{
  calls++;
  const sql=strings.join('?');
  if(sql.includes('to_regprocedure'))return [{ready}];
  if(sql.includes('claim()'))return [{item:items.shift()||null}];
  if(sql.includes('finish(')){finished.push(args);return [{ok:true}]}
  throw Error('Unknown query');
 }};
 return {db,finished,calls:()=>calls};
}
test('default off, incomplete sender and absent migration never claim or send',async()=>{
 assert.equal(configuration({}),'off');assert.equal(configuration({CLOUD_RENEWAL_EMAIL_MODE:'send'}),'unconfigured');
 const f=fixture([item()]);
 const send=()=>assert.fail('Unexpected email');
 await worker(f.db,{env:{},signInOrigin,send}).scan();
 await worker(f.db,{env:{CLOUD_RENEWAL_EMAIL_MODE:'send'},signInOrigin,send}).scan();
 assert.equal(f.calls(),0);
 const old=fixture([item()],{ready:false});
 await worker(old.db,{env,signInOrigin,send}).scan();assert.equal(old.calls(),1);
});
test('all seven notice templates use only canonical sign-in and actual access policy',()=>{
 for(const kind of Object.keys(kinds)){
  const msg=message(item(kind),signInOrigin);
  assert.deepEqual(msg.to,['owner@example.invalid']);
  assert.match(msg.text,/https:\/\/clinical\.example\.invalid\/h\/fictional-hospital/);
  assert.doesNotMatch(msg.text,/\/pay\/|https:\/\/sandbox|patient name/i);
  if(kind==='SUSPENDED')assert.match(msg.text,/access has been suspended/);
  else assert.doesNotMatch(msg.text,/access has been suspended/);
 }
 assert.match(message(item('PAST_GRACE'),signInOrigin).text,/view and print records.*cannot create or change/);
 assert.match(message(item('PAST_GRACE'),signInOrigin).text,/fresh paid month.*inactive time is not charged/);
 assert.match(message(item('DUE_NOW'),signInOrigin).text,/complimentary extension.*does not settle/);
 assert.match(message(item('RENEWED'),signInOrigin).subject,/payment recorded/);
 assert.throws(()=>message({...item(),slug:'//evil.invalid'},signInOrigin));
 assert.throws(()=>message({...item(),recipient:'owner@example.invalid,evil@example.invalid'},signInOrigin));
 assert.throws(()=>message(item(),'http://clinical.example.invalid'));
 assert.throws(()=>message({...item(),dueAt:'invalid'},signInOrigin));
});
test('one request per claim; ambiguous provider result is not replayed or reported delivered',async()=>{
 const a=item(),b=item('DUE_3','00000000-0000-4000-8000-000000000002'),c=item('DUE_NOW','00000000-0000-4000-8000-000000000003'),d=item('PAST_GRACE','00000000-0000-4000-8000-000000000004');
 const f=fixture([a,b,c,d]);const sent=[];
 const w=worker(f.db,{env,signInOrigin,log:{warn(){}},send:async(url,opts)=>{
  assert.equal(url,'https://api.resend.com/emails');sent.push(opts.headers['Idempotency-Key']);
  const body=JSON.parse(opts.body);assert.equal(body.from,env.CLOUD_INVITE_FROM);assert.deepEqual(body.to,[a.recipient]);
  if(sent.length===1)return {ok:true,status:200};
  if(sent.length===2)return {ok:false,status:429};
  if(sent.length===3)throw Error('ambiguous transport');
  return {ok:false,status:503};
 }});
 await Promise.all([w.scan(),w.scan()]);await w.scan();
 assert.deepEqual(sent,[a,b,c,d].map(i=>'cloud-renewal-'+i.id));
 assert.deepEqual(f.finished,[[a.id,'ACCEPTED'],[b.id,'FAILED'],[c.id,'UNKNOWN'],[d.id,'UNKNOWN']]);
});
