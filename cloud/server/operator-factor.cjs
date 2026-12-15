const crypto=require('node:crypto'),fs=require('node:fs');
function base32(b){let out='',bits=0,num=0;for(const n of b){num=(num<<8)|n;bits+=8;while(bits>=5){bits-=5;out+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(num>>>bits)&31]}}return out}
function totp(secret,counter){
 const code=Buffer.alloc(8);code.writeBigUInt64BE(BigInt(counter));
 const h=crypto.createHmac('sha1',secret).update(code).digest(),offset=h[19]&15;
 return String((h.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
function factors(file,key){
 if(!/^[a-f0-9]{80}$/.test(key))throw Error('Missing key');
 const k=crypto.createHash('sha256').update(key).digest();
 function read(){
  if(!fs.existsSync(file))return {active:false,last:-1,failures:[],challenges:{},seen:{}};
  const raw=fs.readFileSync(file),d=crypto.createDecipheriv('aes-256-gcm',k,raw.subarray(0,12));
  d.setAuthTag(raw.subarray(12,28));return JSON.parse(Buffer.concat([d.update(raw.subarray(28)),d.final()]));
 }
 function save(state){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv);
  const ciphertext=Buffer.concat([c.update(JSON.stringify(state)),c.final()]);
  fs.writeFileSync(file+'.tmp',Buffer.concat([iv,c.getAuthTag(),ciphertext]),{mode:0o600,flush:true});fs.renameSync(file+'.tmp',file);
 }
 function trim(s){
  const now=Date.now();for(const [id,c] of Object.entries(s.challenges))if(c.end<now)delete s.challenges[id];
  for(const [id,t] of Object.entries(s.seen))if(t<now)delete s.seen[id];
  s.failures=s.failures.filter(t=>t>now-600000);
 }
 return {
  start(identity,nonce,session){
   const s=read();trim(s);
   if(!/^[a-f0-9-]{36}$/.test(nonce)||s.seen[nonce]||s.failures.length>=5||Object.keys(s.challenges).length>=6)throw Error('Wait before retrying');
   const id=crypto.randomBytes(32).toString('hex'),seed=s.active?null:crypto.randomBytes(20);
   s.seen[nonce]=Date.now()+300000;
   s.challenges[id]={identity,session,seed:seed?.toString('hex'),end:Date.now()+180000};save(s);
   return {id,setup:seed?base32(seed):null};
  },
  verify(id,value){
   const s=read();trim(s);if(!/^[a-f0-9]{64}$/.test(id)||!s.challenges[id]||s.failures.length>=5)return null;
   const c=s.challenges[id],secret=s.active?s.secret:c.seed;
   if(s.active&&c.seed)return null;
   const counter=Math.floor(Date.now()/30000);
   const n=[counter,counter-1,counter+1].find(v=>v>s.last&&/^\d{6}$/.test(value)&&crypto.timingSafeEqual(Buffer.from(value),Buffer.from(totp(Buffer.from(secret,'hex'),v))));
   if(n===undefined){s.failures.push(Date.now());save(s);return null}
   s.last=n;s.active=true;s.secret=secret;s.challenges={};s.failures=[];save(s);
   return {identity:c.identity,session:c.session};
  }
 }
}
module.exports={factors,base32,totp};
