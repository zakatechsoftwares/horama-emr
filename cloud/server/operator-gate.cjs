const crypto=require('node:crypto'),jwt=require('jsonwebtoken'),qr=require('qrcode');
const {factors}=require('./operator-factor.cjs');
const {EXCHANGE_AUDIENCE}=require('./authentication.cjs');
function gate({origin,tenant,authentication,auth,provision,handle,privateKey,env,direct=null,selfService=null}){
 const factor=factors('/secure/operator.factor',env.MFA_KEY);
 const common={'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'"};
 const page=(body,status=200,cookie)=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Zakatech · Operator</title><style>body{font:16px/1.55 system-ui;background:#eff6f6;color:#133943}main{max-width:480px;background:white;margin:6vh auto;border:1px solid #cde4de;border-radius:18px;padding:30px}input,select,button,a{display:block;box-sizing:border-box;width:100%;padding:12px;border:1px solid #bdd4cf;border-radius:8px;margin:8px 0 16px;font:inherit}button,a{background:#096860;color:white;text-align:center;text-decoration:none;cursor:pointer}img{display:block;margin:auto}code{overflow-wrap:anywhere}</style><main><b>Zakatech EMR Cloud · Staging</b>${body}</main></html>`,{status,headers:{...common,...(cookie?{'Set-Cookie':cookie}:{})}});
 // One sign-in page: the button goes straight to Google (direct mode), else to the tenant portal fallback.
 const login='<h1>Platform administration</h1><p>Sign in with your designated Google account, then your authenticator app.</p>'+
  (direct?'<form method="post" action="/google"><button>Continue with Google</button></form>':'<a href="'+tenant+'/platform">Continue with Google</a>');
 const codeForm='<form method="post" action="/verify"><label>Six-digit code<input required name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label><button>Verify and open dashboard</button></form>';
 const eligible=async(id,sid)=>(await auth.$queryRaw`SELECT cloud_core.ops_eligible(${id}::uuid,${sid}::uuid) AS ok`)[0]?.ok;
 async function begin(p){
   if(!await eligible(p.id,p.sid))return page(login,403);
   const challenge=factor.start(p.id,p.nonce,p.sid);
   let setup='';
   if(challenge.setup){
    const uri='otpauth://totp/Zakatech%20Cloud:zakatechsoftware%40gmail.com?secret='+challenge.setup+'&issuer=Zakatech%20Cloud&digits=6&period=30';
    setup='<p>Scan this private QR code in your authenticator app. Keep it private. Enter the current code below to finish setup.</p><img alt="Authenticator setup" src="'+await qr.toDataURL(uri,{width:230})+'"><details><summary>Manual setup key</summary><code>'+challenge.setup+'</code></details>';
   }
   return page('<h1>'+(setup?'Set up your authenticator':'Verify your identity')+'</h1>'+setup+codeForm,200,'__Host-ops-check='+challenge.id+'; Path=/; Max-Age=180; Secure; HttpOnly; SameSite=Strict');
  }

 const google=direct&&require('./operator-google.cjs').directGoogle({...direct,origin,page,begin});
 return async req=>{
  const path=new URL(req.url).pathname,post=req.method==='POST',cookies=req.headers.get('cookie')||'';
  if(path==='/health'&&!post){await Promise.all([auth,provision].map(db=>db.$queryRaw`SELECT 1`));return new Response('ok')}
  if(post&&(req.headers.get('origin')!==(path==='/begin'?tenant:origin)||req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'))return page('Invalid origin',403);
  if(google){
   if(path==='/enrolled'&&!post)return page('<h1>Invitation accepted</h1><p>Open your hospital sign-in link. Contact your administrator if you need help setting up your password.</p>');
   const response=await google(req);
   if(response)return response;
  }
  if(path==='/session')return page(login,403);
  if(selfService&&(path==='/apply'||path.startsWith('/pay/')))return selfService.handle(req,page);
  if(path==='/apply'){ // legacy review queue, used only without self-service
   if(!post)return page('<h1>Apply for a test hospital</h1><p>Fictional facilities only. Do not enter patient information. An operator must review each application.</p><form method="post"><label>Hospital name<input name="name" required minlength="3" maxlength="120"></label><label>Hospital code<input name="slug" pattern="[a-z][a-z0-9-]{2,39}" required placeholder="demo-hospital"></label><label>Administrator Google email<input name="email" type="email" required maxlength="200"></label><label>Monthly test plan<select name="plan"><option value="DEMO_MONTHLY_V1">Demo · ₦1,200</option><option value="DEMO_PLUS_V1">Demo Plus · ₦2,500</option></select></label><button>Submit for review</button></form>');
   const d=await req.formData(),v=k=>String(d.get(k)||'').trim();
   try{await provision.$queryRaw`SELECT cloud_core.apply_facility(${v('name')},${v('slug')},${v('email').toLowerCase()},${v('plan')})`;return page('<h1>Application received</h1><p>The operator will review eligible requests. No payment has been taken.</p>')}
   catch{return page('Check the application details or try again later.',400)}
  }
  if(path==='/begin'&&post){
   const [proof,mac]=String((await req.formData()).get('proof')).split('.');
   if(!/^[a-f0-9]{64}$/.test(mac)||!crypto.timingSafeEqual(Buffer.from(mac,'hex'),crypto.createHmac('sha256',env.GOOGLE_HANDOFF).update(proof).digest()))return page(login,403);
   const p=JSON.parse(Buffer.from(proof,'base64url'));
   if(p.aud!==origin||!Number.isFinite(p.exp)||p.exp<Date.now()||p.exp>Date.now()+60000)return page(login,403);
   return begin(p);
  }
  if(path==='/verify'&&post){
   const id=cookies.match(/(?:^|;\s*)__Host-ops-check=([a-f0-9]{64})/)?.[1]||'';
   const who=factor.verify(id,String((await req.formData()).get('code')));
   if(!who)return page('<h1>Code not accepted</h1><p>Try a fresh code. If the three-minute setup expired, restart sign-in. Five failed attempts lock verification for ten minutes.</p>'+codeForm+'<a href="/">Restart</a>',403);
   if(!await eligible(who.identity,who.session))return page(login,403);
   const assertion=jwt.sign({sub:'tenant:'+who.identity,email:'zakatechsoftware@gmail.com',email_verified:true,jti:crypto.randomUUID(),purpose:'zakatech-login-exchange',amr:['mfa']},privateKey,{algorithm:'RS256',keyid:'ops-v1',issuer:origin,audience:EXCHANGE_AUDIENCE,expiresIn:45});
   const result=await authentication.exchange(assertion,'OPERATOR');
   return new Response(null,{status:303,headers:{Location:origin+'/', 'Cache-Control':'no-store','Set-Cookie':'__Host-zak-operator='+result.accessToken+'; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age='+Math.min(300,result.expiresIn)}});
  }
  if(!cookies.includes('__Host-zak-operator='))return page(login,401);
  const r=await handle(req);return r.status===401?page(login,401):r;
 };
}
module.exports={gate};
