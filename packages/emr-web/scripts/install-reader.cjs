// Optional Enterprise build only. Serve both HID scripts locally, in order.
if(process.env.NEXT_PUBLIC_DIGITALPERSONA!=='on') process.exit(0);
const fs=require('node:fs'), path=require('node:path');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reader-'));
const dest=path.join(__dirname,'../public/digitalpersona');
try {
 fs.mkdirSync(dest,{recursive:true});
 require('node:child_process').execFileSync('npm',['install','--prefix',tmp,'--ignore-scripts','--workspaces=false','--no-save','@digitalpersona/websdk@1.1.0','@digitalpersona/fingerprint@1.0.0'],{stdio:'inherit'});
 for(const [pkg,file] of [['websdk','websdk.client.ui.js'],['fingerprint','fingerprint.sdk.js']]){
   const dir=path.join(tmp,'node_modules/@digitalpersona',pkg);
   fs.copyFileSync(path.join(dir,'dist',file),path.join(dest,file));
   for(const license of fs.readdirSync(dir).filter(name=>/^license/i.test(name))) fs.copyFileSync(path.join(dir,license),path.join(dest,pkg+'-'+license));
 }
} finally {fs.rmSync(tmp,{recursive:true,force:true})}
