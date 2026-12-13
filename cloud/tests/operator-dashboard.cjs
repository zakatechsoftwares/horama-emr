const assert=require('node:assert/strict');
const {dashboard}=require('../server/operator-dashboard.cjs');
const origin='https://operators.example.invalid',tenantOrigin='https://hospital.example.invalid';
const provisioning={metrics:async h=>{if(h!=='Bearer demo')throw Object.assign(Error(),{status:403});return {hospitalCount:2,activeHospitalCount:2,attestedReceiptsKobo:'120000',unpaidKobo:'0'}},overview:async()=>({hospitals:[{name:'<test>',id:'demo'}]})};
const authentication={exchange:async(a,k)=>{assert.equal(k,'OPERATOR');if(a!=='sample')throw Object.assign(Error(),{status:401});return {kind:k,accessToken:'demo',expiresIn:300}}};
const gateway={initialize:async()=>({checkoutUrl:'https://sandbox.sdk.monnify.com/checkout/test'}),verify:async()=>({sandboxVerified:true})};
const serve=dashboard({origin,tenantOrigin,authentication,provisioning,gateway});
const request=(path,fields,token='demo',site=origin)=>serve(new Request(origin+path,{headers:{origin:site,cookie:'__Host-zak-operator='+token},...(fields?{method:'POST',body:new URLSearchParams(fields)}:{})}));
(async()=>{
 assert.equal((await request('/',null,'')).status,401);
 assert.equal((await request('/',null,'tenant')).status,403);
 assert.equal((await request('/session',{assertion:'invalid'})).status,401);
 assert.equal((await request('/session',{assertion:'sample'})).status,303);
 assert.match(await (await request('/')).text(),/&lt;test&gt;/);
 assert.equal((await request('/sandbox',{operation:'verify'},'demo',tenantOrigin)).status,403);
 assert.match(await (await request('/sandbox',{operation:'initialize'})).text(),/Open Monnify sandbox/);
 assert.match(await (await request('/sandbox',{operation:'verify'})).text(),/verification passed/);
 console.log('PASS dashboard routes, session controls and simulated checkout');
})().catch(e=>{console.error(e);process.exitCode=1});
