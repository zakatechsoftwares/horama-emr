// Isolated API only. Hospital JWTs and roles grant no access here.
const fs=require('node:fs');
const crypto=require('node:crypto');
const webauthn=require('@simplewebauthn/server');
const origin='https://pilot-api-payment-pilot.up.railway.app';
const token=()=>crypto.randomBytes(32).toString('base64url');
const duration=7200000;

function install(app,express,{pending,approval=process.env.PILOT_OWNER_PUBLIC,flag='/pilot/session',now=Date.now,site=origin}){
  const rpID=new URL(site).hostname;
  const challenges=new Map(),sessions=new Map(),rates=new Map();
  let credential;
  if(approval){
    try{
      const c=JSON.parse(Buffer.from(approval,'base64url').toString());
      if(/^[\w-]{12,1600}$/.test(c.id)&&/^[\w-]{32,2048}$/.test(c.publicKey))
        credential={id:c.id,publicKey:Buffer.from(c.publicKey,'base64url'),counter:0};
    }catch{} // Invalid approval locks controls until corrected in Railway.
  }
  function expiry(){
    try{
      const end=Number(fs.readFileSync(flag,'utf8')),t=now();
      return Number.isSafeInteger(end)&&end>t&&end<=t+duration?end:0;
    }catch{return 0}
  }
  const router=express.Router();
  router.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
      'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    if(req.method==='GET')return next();
    if(req.method!=='POST'||req.get('origin')!==site||!req.is('application/json'))return res.sendStatus(403);
    const t=now();
    for(const map of [rates,challenges,sessions])for(const [k,v] of map)if(v.end<=t)map.delete(k);
    const ip=req.get('x-real-ip')||req.socket.remoteAddress;
    if(!rates.has(ip)&&rates.size<1024)rates.set(ip,{end:t+60000,n:0});
    if(!rates.has(ip)||++rates.get(ip).n>60)return res.sendStatus(429);
    next();
  });
  router.get('/',(_,res)=>res.sendFile(__dirname+'/window.html'));
  router.get('/app.js',(_,res)=>res.sendFile(__dirname+'/window.js'));
  router.get('/passkey.js',(_,res)=>res.sendFile(__dirname+'/node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js'));
  router.get('/mode',(_,res)=>res.json({setup:!approval}));
  router.use(express.json({limit:'24kb',inflate:false}));
  router.post('/begin',async(req,res)=>{
    try{
      if(approval&&!credential)return res.sendStatus(503);
      if(challenges.size>=512)return res.sendStatus(429);
      const options=credential?await webauthn.generateAuthenticationOptions({rpID,userVerification:'required',
        allowCredentials:[{id:credential.id,type:'public-key'}]}):
        await webauthn.generateRegistrationOptions({rpID,rpName:'Zakatech TEST pilot',userName:'Platform owner',
          userID:crypto.randomBytes(32),attestationType:'none',authenticatorSelection:{userVerification:'required',residentKey:'preferred'}});
      const id=token();
      challenges.set(id,{challenge:options.challenge,end:now()+90000});
      res.json({id,options});
    }catch{res.sendStatus(503)}
  });
  router.post('/finish',async(req,res)=>{
    const id=req.body?.id,challenge=challenges.get(id);
    challenges.delete(id);
    if(!challenge)return res.sendStatus(403);
    try{
      const check={response:req.body.response,expectedChallenge:challenge.challenge,
        expectedOrigin:site,expectedRPID:rpID,requireUserVerification:true};
      if(!approval){
        const result=await webauthn.verifyRegistrationResponse(check);
        if(!result.verified)return res.sendStatus(403);
        const c=result.registrationInfo.credential;
        // Public registration only. No first-visitor claim, database entry or owner session.
        return res.json({registration:Buffer.from(JSON.stringify({id:c.id,publicKey:Buffer.from(c.publicKey).toString('base64url')})).toString('base64url')});
      }
      if(!credential||check.response.id!==credential.id)return res.sendStatus(403);
      const result=await webauthn.verifyAuthenticationResponse({...check,credential});
      if(!result.verified||sessions.size>=32)return res.sendStatus(403);
      credential.counter=result.authenticationInfo.newCounter;
      const ticket=token();
      sessions.set(ticket,{end:now()+300000});
      res.json({ticket});
    }catch{res.sendStatus(403)}
  });
  router.post('/:action',async(req,res)=>{
    const ticket=req.get('x-pilot-owner');
    if(!sessions.has(ticket))return res.sendStatus(401);
    const action=req.params.action;
    if(action==='logout'){sessions.delete(ticket);return res.sendStatus(204)}
    if(!['status','open','close'].includes(action))return res.sendStatus(404);
    try{
      if(action==='close'&&expiry()){
        if(await pending())return res.status(409).json({pending:true});
        if(!sessions.has(ticket)||sessions.get(ticket).end<=now())return res.sendStatus(401);
        if(expiry()!==req.body.until)return res.sendStatus(409);
        fs.writeFileSync(flag,'0');
        console.info('PILOT_WINDOW_CLOSED by approved platform passkey');
      }
      if(action==='open'&&!expiry()){
        fs.writeFileSync(flag,String(now()+duration));
        console.info('PILOT_WINDOW_OPENED by approved platform passkey for two hours');
      }
      res.json({until:expiry(),now:now()});
    }catch{res.sendStatus(503)}
  });
  app.use('/pilot-owner',router);
  return expiry;
}
module.exports={install};
