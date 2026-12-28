// Local browser rehearsal with ephemeral WebAuthn devices. No Railway or provider calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),express=require('express');
const {chromium}=require('playwright-core'),{install}=require('./window.cjs');
const {once}=require('node:events');
async function test(){
  const dir=fs.mkdtempSync('/tmp/pilot-owner-test-'),flag=dir+'/window';
  fs.writeFileSync(flag,'0');
  let now=Date.now(),pending=false,app,expiry;
  const server=require('node:http').createServer((req,res)=>app(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const site='http://localhost:'+server.address().port,base=site+'/pilot-owner';
  function boot(approval){
    app=express();expiry=install(app,express,{site,flag,approval,pending:async()=>pending,now:()=>now});
  }
  boot('');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const context=await browser.newContext();
    const page=await context.newPage();
    page.setDefaultTimeout(6500);
    const cdp=await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const device=async()=>cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
      hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    const first=await device();
    let registration,session;
    page.on('response',async r=>{
      if(r.url()===base+'/finish'&&r.ok()){
        const result=await r.json();
        if(result.registration)registration=result.registration;
        if(result.ticket)session=result.ticket;
      }
    });
    const change=(action,ticket='',origin=site)=>fetch(base+'/'+action,{method:'POST',headers:{origin,
      'content-type':'application/json','x-pilot-owner':ticket},body:'{}'}).then(r=>r.status);
    assert.equal(await change('open','pilot-owner'),401);
    await page.goto(base);
    await page.click('#create');await page.waitForSelector('#approve');
    assert(registration&&!session);
    assert.equal(await change('open',registration),401);
    boot(registration);
    await page.reload();await page.click('#enter');await page.waitForSelector('#controls');
    assert(session);
    assert.equal(await change('open',session,'https://example.invalid'),403);
    assert.equal(expiry(),0);
    await page.click('#open');await page.waitForSelector('#close:enabled');
    assert.equal(expiry(),now+7200000);
    now+=30000;
    assert.equal(await change('open',session),200);
    assert.equal(expiry(),now+7170000);
    pending=true;await page.click('#close');await page.waitForSelector('#message:not(:empty)');
    assert(expiry());
    pending=false;await page.click('#close');await page.waitForSelector('#open:enabled');
    assert.equal(expiry(),0);
    await page.click('#open');await page.waitForSelector('#close:enabled');
    now+=300001;assert.equal(await change('close',session),401);
    assert(expiry());now+=6900000;assert.equal(expiry(),0);
    await cdp.send('WebAuthn.removeVirtualAuthenticator',first);
    await device();await page.reload();
    await page.click('#enter',{noWaitAfter:true});
    await page.waitForTimeout(350);
    assert(await page.isHidden('#controls'));
    assert.equal(expiry(),0);
    console.log('PASS approval, passkey, cross-origin rejection, pending guard, buttons, no extension, owner and window expiry');
  }finally{await browser.close();server.close();fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e.name,e.message.slice(0,180));process.exit(1)});
