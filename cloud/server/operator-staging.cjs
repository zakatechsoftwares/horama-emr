// Run behind a dedicated TLS reverse proxy. The MFA adapter posts its single-use signed assertion to /session on this origin.
const http=require('node:http'),{PrismaClient}=require('@prisma/client');
const {createAuthentication}=require('./authentication.cjs'),{createProvisioning}=require('./provisioning.cjs'),{createMonnifySandbox}=require('./monnify-sandbox.cjs'),{dashboard}=require('./operator-dashboard.cjs');
const e=process.env,origin=e.OPERATOR_ORIGIN;
function client(name,role){
 const u=new URL(e[name]);
 if(u.username!==role||u.hostname!=='postgres-n8lf.railway.internal'||u.pathname!=='/zakatech_cloud_staging')throw Error('Dedicated staging database role required');
 return new PrismaClient({datasourceUrl:u.href});
}
const auth=client('CLOUD_AUTH_DATABASE_URL','zak_staging_auth'),provision=client('CLOUD_PROVISION_DATABASE_URL','zak_staging_provision');
const tenantSecret=e.CLOUD_TENANT_SECRET,operatorSecret=e.CLOUD_OPERATOR_SECRET;
const authentication=createAuthentication(auth,{issuer:e.OPERATOR_MFA_ISSUER,publicKey:e.OPERATOR_MFA_PUBLIC_KEY.replaceAll('\\n','\n'),keyId:e.OPERATOR_MFA_KEY_ID,tenantSecret,operatorSecret});
const provisioning=createProvisioning(provision,{secret:operatorSecret,tenantSecret});
const gateway=e.MONNIFY_SANDBOX_API_KEY?createMonnifySandbox({apiKey:e.MONNIFY_SANDBOX_API_KEY,secretKey:e.MONNIFY_SANDBOX_SECRET_KEY,contractCode:e.MONNIFY_SANDBOX_CONTRACT_CODE,redirectUrl:origin+'/',provisioning}):null;
const handle=dashboard({origin,tenantOrigin:'https://zakatech-hms.up.railway.app',authentication,provisioning,gateway});
http.createServer(async(req,res)=>{
 try{
  if(!['GET','POST'].includes(req.method)||req.url.startsWith('//')){res.writeHead(400).end();return}
  let n=0;const chunks=[];
  for await(const part of req){n+=part.length;if(n>16384){res.writeHead(413).end();return}chunks.push(part)}
  const response=await handle(new Request(origin+req.url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(chunks):undefined}));
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch{res.writeHead(400).end()}
}).listen(Number(e.PORT||3000),'0.0.0.0');
