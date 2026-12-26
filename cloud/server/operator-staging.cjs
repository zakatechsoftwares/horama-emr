const http=require('node:http'),{PrismaClient}=require('@prisma/client');
const {createAuthentication}=require('./authentication.cjs'),{createProvisioning}=require('./provisioning.cjs'),{createMonnifySandbox}=require('./monnify-sandbox.cjs'),{dashboard}=require('./operator-dashboard.cjs');
const e=process.env,origin=e.OPERATOR_ORIGIN;
function client(name,role){
 const u=new URL(e[name]);
 if(u.username!==role||u.hostname!=='postgres-n8lf.railway.internal'||u.pathname!=='/zakatech_cloud_staging')throw Error('Dedicated staging database role required');
 return new PrismaClient({datasourceUrl:u.href});
}
const auth=client('OPERATOR_AUTH_URL','zak_ops_auth'),provision=client('OPERATOR_PROVISION_URL','zak_ops_provision');
const crypto=require('node:crypto');
const tenantSecret=crypto.randomBytes(48).toString('hex'),operatorSecret=e.OPERATOR_SECRET;
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'}});
const authentication=createAuthentication(auth,{issuer:origin,publicKey,keyId:'ops-v1',tenantSecret,operatorSecret});
const provisioning=createProvisioning(provision,{secret:operatorSecret,tenantSecret});
let gateway=null;
try{gateway=e.MONNIFY_SANDBOX_API_KEY?createMonnifySandbox({apiKey:e.MONNIFY_SANDBOX_API_KEY,secretKey:e.MONNIFY_SANDBOX_SECRET_KEY,contractCode:e.MONNIFY_SANDBOX_CONTRACT_CODE,redirectUrl:origin+'/',provisioning}):null;}catch{console.error("Sandbox setup incomplete. Check the test credentials and contract code.")}
const monnify=gateway?{apiKey:e.MONNIFY_SANDBOX_API_KEY,secretKey:e.MONNIFY_SANDBOX_SECRET_KEY,contractCode:e.MONNIFY_SANDBOX_CONTRACT_CODE}:null;
const signInOrigin=e.HORAMA_WEB_ORIGIN||'https://cloud-horama-web-staging.up.railway.app';
const selfService=require('./self-service.cjs').selfService({origin,provision,monnify,apiOrigin:e.HORAMA_API_ORIGIN||'https://cloud-horama-api-staging.up.railway.app',signInOrigin});
const reconciliation=gateway?require('./sandbox-worker.cjs').worker(provision,{...monnify,redirectUrl:origin+'/'},ref=>selfService.scan(ref)):null;
if(reconciliation){void reconciliation.scan();void selfService.scan();setInterval(()=>{reconciliation.scan();selfService.scan()},60000).unref()}
const reminders=require('./renewal-reminders.cjs');
const reminderWorker=reminders.worker(provision,{env:e,signInOrigin});
void reminderWorker.scan();setInterval(()=>void reminderWorker.scan(),300000).unref();
const app=dashboard({reminderMode:reminders.configuration(e),origin,tenantOrigin:'https://zakatech-hms.up.railway.app',signInOrigin,authentication,provisioning,gateway,onSelfServiceApproved:(slug,email)=>selfService.emailSetupLink(slug,email)});
let direct=null;
if(e.CLOUD_AUTH_DATABASE_URL&&e.GOOGLE_CLIENT_ID&&e.GOOGLE_CLIENT_SECRET&&e.CLOUD_BRIDGE_ISSUER){
 const {OAuth2Client}=require('google-auth-library');
 const {callback}=require('./operator-google.cjs');
 const issuer=e.CLOUD_BRIDGE_ISSUER,keyId='operator-google-v1';
 // The first exchange is TENANT. Only the later MFA exchange uses zak_ops_auth.
 const tenantUrl=new URL(e.CLOUD_AUTH_DATABASE_URL);
 const operatorUrl=new URL(e.OPERATOR_AUTH_URL);
 if(!tenantUrl.username||tenantUrl.username===operatorUrl.username||
    tenantUrl.username===new URL(e.OPERATOR_PROVISION_URL).username||
    tenantUrl.protocol!==operatorUrl.protocol||tenantUrl.host!==operatorUrl.host||
    tenantUrl.pathname!==operatorUrl.pathname)throw Error('Separate staging tenant authentication connection required');
 const tenantAuth=new PrismaClient({datasourceUrl:tenantUrl.href});
 const exchange=createAuthentication(tenantAuth,{issuer,publicKey,keyId,tenantSecret,operatorSecret});
 const bridge=require('./nextauth-bridge.cjs').createNextAuthBridge({db:tenantAuth,issuer,keyId,exchange,
  privateKey:privateKey.export({type:'pkcs8',format:'pem'})});
 const clientId=e.GOOGLE_CLIENT_ID;
 direct={clientId,client:new OAuth2Client(clientId,e.GOOGLE_CLIENT_SECRET,origin+callback),
  async exchange(profile,invite){
   const session=await bridge.google({provider:'google',providerAccountId:profile.sub},profile,invite);
   if(invite){
    await exchange.logout('Bearer '+session.cloudAccessToken,'TENANT');
    return;
   }
   return require('jsonwebtoken').verify(session.cloudAccessToken,tenantSecret,{algorithms:['HS256']});
  }};
}
const handle=require('./operator-gate.cjs').gate({direct,origin,tenant:'https://zakatech-hms.up.railway.app',authentication,auth,provision,handle:app,privateKey,env:e,selfService});
async function renew(){
 try{const [row]=await provision.$queryRaw`SELECT cloud_core.schedule_renewals() AS count`;console.log('Staging renewal invoices issued',row.count)}
 catch{console.error('Renewal check failed; retrying next hour')}
}
renew();setInterval(renew,3600000).unref();
http.createServer(async(req,res)=>{
 try{
  if(!['GET','POST'].includes(req.method)||req.url.startsWith('//')){res.writeHead(400).end();return}
  let n=0;const chunks=[];
  for await(const part of req){n+=part.length;if(n>16384){res.writeHead(413).end();return}chunks.push(part)}
  if(req.url==='/webhooks/monnify/sandbox'&&req.method==='POST'){
   res.writeHead(reconciliation?reconciliation.webhook(Buffer.concat(chunks),req.headers['monnify-signature']):503).end();return
  }
  const response=await handle(new Request(origin+req.url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(chunks):undefined}));
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch{res.writeHead(400).end()}
}).listen(Number(e.PORT||3000),'0.0.0.0');
