const {totp,factors,base32}=require('../server/operator-factor.cjs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
assert.equal(totp(Buffer.from('12345678901234567890'),1),'287082');
assert.equal(base32(Buffer.from('fooba')),'MZXW6YTB');
const dir=fs.mkdtempSync('/tmp/factor-');
try{
const k=crypto.randomBytes(40).toString('hex'),f=factors(dir+'/key',k),nonce=crypto.randomUUID(),c=f.start('synthetic',nonce,'test');
assert.throws(()=>f.start('synthetic',nonce,'test'));
assert.equal(c.setup.length,32);
const bits=[...c.setup].map(x=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(x).toString(2).padStart(5,'0')).join('');
const raw=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)));
const code=totp(raw,Math.floor(Date.now()/30000));
assert.equal(f.verify(c.id,code).identity,'synthetic');
assert.equal(f.verify(c.id,code),null);
const g=factors(dir+'/key',k),next=g.start('synthetic',crypto.randomUUID(),'test');
assert.equal(next.setup,null);assert.equal(g.verify(next.id,code),null);
for(let i=0;i<5;i++)assert.equal(g.verify(next.id,'invalid'),null);
assert.throws(()=>g.start('synthetic',crypto.randomUUID(),'x'));
assert.ok(!fs.readFileSync(dir+'/key','utf8').includes(raw.toString('hex')));
console.log('PASS OTP vector, enrollment, replay, persistence, lockout');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
