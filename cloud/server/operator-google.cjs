const {randomBytes,createHash,randomUUID}=require('node:crypto');
const random=()=>randomBytes(32).toString('base64url');
const callback='/api/auth/callback/google';
const name='__Host-operator-google';
function directGoogle({origin,clientId,client,exchange,begin,page,report=stage=>console.warn("Google sign-in failed",stage)}){
 const flows=new Map();
 const redirect=(location,key)=>new Response(null,{status:303,headers:{
  Location:location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'Set-Cookie':name+'='+key+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(key?300:0)
 }});
 const fallback='<a href="https://zakatech-hms.up.railway.app/platform">Sign in with Google via the original portal</a>';
 const fail=(stage='request')=>{
  report(stage);
  return page('<h1>Sign-in incomplete</h1><p>Please use the original portal for operator access or restart your invitation. Reference: '+stage+'</p>'+fallback+'<a href="/google?preview=1">Retry direct sign-in</a><a href="/enroll">Enrolment</a>',403);
 };
 return async req=>{
  const {pathname:path,searchParams:q}=new URL(req.url);
  const key=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-operator-google=([\w-]{43})(?:;|$)/)?.[1];
  if(path==='/google'||path==='/enroll'){
   const enroll=path==='/enroll';
   if(req.method==='GET'&&!enroll&&q.get('preview')!=='1')return redirect('https://zakatech-hms.up.railway.app/platform','');
   if(req.method==='GET')return page('<h1>'+(enroll?'Accept a Google invitation':'Operator sign-in')+'</h1><form method="post" action="'+path+'">'+(enroll?'<label>Single-use invitation<input type="password" name="invite" required autocomplete="off" maxlength="43"></label>':'')+'<button>Continue with Google</button></form>');
   if(req.method!=='POST'||req.headers.get('origin')!==origin)return fail();
   const invite=enroll?(await req.formData()).get('invite'):null;
   if(enroll&&(typeof invite!=='string'||!/^[\w-]{43}$/.test(invite)))return fail();
   if(flows.size>=256)return page('Too many pending sign-ins. Try again in five minutes.',429);
   const id=random(),state=random(),nonce=random(),verifier=random();
   flows.set(id,{state,nonce,verifier,invite,expires:Date.now()+300000});
   setTimeout(()=>flows.delete(id),300000).unref();
   return redirect(client.generateAuthUrl({scope:['openid','email'],prompt:'select_account',state,nonce,
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}),id);
  }
  if(path!==callback)return null;
  const flow=flows.get(key);
  if(!flow||req.method!=='GET'||q.getAll('state').length!==1||q.get('state')!==flow.state)return fail();
  flows.delete(key);
  if(flow.expires<=Date.now()||q.has('error')||!q.get('code')||q.getAll('code').length!==1)return fail();
  let stage='token';
  try{
   const {tokens}=await client.getToken({code:q.get('code'),codeVerifier:flow.verifier});
   stage='signature';
   const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:clientId});
   const p=ticket.getPayload();
   stage='claims';
   if(p.nonce!==flow.nonce||p.aud!==clientId||p.email_verified!==true||!Number.isFinite(p.exp)||p.exp*1000<=Date.now()||
      (p.azp&&p.azp!==clientId))return fail(stage);
   if(typeof p.email!=='string')return fail(stage);
   const profile={...p,email:p.email.toLowerCase()};
   if(!flow.invite&&profile.email!=='zakatechsoftware@gmail.com')return fail('account');
   stage='identity';
   const result=await exchange(profile,flow.invite);
   if(flow.invite)return redirect(origin+'/enrolled','');
   stage="authenticator";
   const response=await begin({id:result.sub,sid:result.jti,nonce:randomUUID()});
   return response.status===403?fail("eligibility"):response;
  }catch{return fail(stage)}
 };
}
module.exports={directGoogle,callback};
