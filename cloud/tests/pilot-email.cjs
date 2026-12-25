const assert=require('node:assert/strict');
const {selfService}=require('../server/self-service.cjs');
async function main(){
 const original=global.fetch;
 const slug='fictional-pilot-b',email='pilot@example.invalid';
 let captured;
 global.fetch=async (url,opts)=>{captured={url,opts};return {ok:true}};
 try{
  const app=selfService({apiOrigin:'https://api.example.invalid'});
  assert.equal(await app.emailSetupLink(slug,email),true);
  assert.equal(captured.url,'https://api.example.invalid/api/cloud/admin-setup/request');
  assert.equal(captured.opts.headers['X-Hospital-Code'],slug);
  assert.deepEqual(JSON.parse(captured.opts.body),{hospital:slug,email});
 }finally{global.fetch=original}
}
main().catch(e=>{console.error(e);process.exitCode=1});
