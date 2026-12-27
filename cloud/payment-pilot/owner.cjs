// Only run interactively via Railway SSH, with recording disabled.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const h='92000000-0000-4000-8000-000000000001';
const roles={'pilot-admin':'ADMIN','pilot-owner':'PROPRIETOR','pilot-finance':'ACCOUNTANT','pilot-cash':'CASHIER'};
async function main(check=false){
 if(!check){
 assert(process.stdin.isTTY&&process.stdout.isTTY&&process.getuid()===0);
 assert.equal(process.env.RAILWAY_SERVICE_ID,'5d6502df-281d-489d-b7df-7694a252d3c1');
 }
 const [action,id]=check?['issue','pilot-admin']:process.argv.slice(2);
 const flag='/pilot/session';
 if(action==='close'){fs.rmSync(flag,{force:true});console.log('Session closed');return;}
 if(action==='open'){
   fs.writeFileSync(flag,String(Date.now()+7200000),{mode:0o644});
   console.log('Pilot open for two hours. Close after disconnecting.');return;
 }
 assert(['issue','replace','revoke'].includes(action)&&Object.hasOwn(roles,id));
 const {issuer}=JSON.parse(fs.readFileSync('/pilot/private/runtime','utf8'));
 const db=new(require('pg').Client)({host:'pilot-postgres.railway.internal',port:5432,database:'zakatech_cloud_payment_pilot',user:'pilot_issuer',password:issuer});
 await db.connect();
 try{
   await db.query('BEGIN');
   await db.query("SELECT set_config('zakatech.hospital_id',$1,true)",[h]);
   if(action==='revoke'){
     await db.query('DELETE FROM cloud_core.merchant_factors WHERE hospital_id=$1 AND actor_id=$2',[h,id]);
     await db.query('UPDATE cloud_emr.users SET "isActive"=false WHERE hospital_id=$1 AND id=$2',[h,id]);
     await db.query('COMMIT');console.log('Revoked');return;
   }
   if(check&&(await db.query("SELECT id FROM cloud_emr.users WHERE id=$1",[id])).rowCount){
     await db.query('ROLLBACK');return;
   }
   const random=async()=>Buffer.from((await db.query("SELECT sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')) AS bytes")).rows[0].bytes);
   const pass=(await random()).toString('base64url').slice(0,20);
   const hash=await require('bcryptjs').hash(pass,12);
   if(action==="replace")await db.query("DELETE FROM cloud_core.merchant_factors WHERE hospital_id=$1 AND actor_id=$2",[h,id]);
   const activated=action==="issue"?{rowCount:0}:await db.query(`UPDATE cloud_emr.users SET "passwordHash"=$3,"isActive"=true
    WHERE hospital_id=$1 AND id=$2 AND role=$4`,[h,id,hash,roles[id]]);
   const row=activated.rowCount?activated:await db.query(`INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt")
    VALUES($1,$2,$2,$3,$4,'Fictional',$5,$6,true,now())`,[h,id,id+'@example.invalid',hash,id,roles[id]]);
   assert.equal(row.rowCount,1);
   let seed;
   if(['ADMIN','PROPRIETOR'].includes(roles[id])){
     seed=Array.from(await random(),v=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[v%32]).join('');
     const binding=crypto.createHash('sha256').update(seed).digest('hex');
     process.env.CLOUD_MERCHANT_KEY_FILE='/run/pilot-merchant';
     process.env.CLOUD_FACTOR_KEY_FILE='/run/pilot-factor';
     const c=require('/app/packages/emr-backend/dist/services/cloudMerchantCredentials.js');
     const cipher=c.encryptMerchantSecret(c.factorKey(),h,id+':'+binding,seed,'factor');
     await db.query('INSERT INTO cloud_core.merchant_factors(hospital_id,actor_id,binding,ciphertext) VALUES($1,$2,$3,$4)',[h,id,binding,cipher]);
   }
   if(check){await db.query('ROLLBACK');console.log('PILOT_OWNER_OK issuance tested with rollback');return;}
   await db.query('COMMIT');
   process.stdout.write('\x1b[?1049h\x1b[HStaff ID '+id+'\nPrivate sign-in: '+pass+(seed?'\nAuthenticator setup key: '+seed:'')+'\nPress Enter to hide.\n');
   await new Promise(resolve=>{process.stdin.once('data',resolve);setTimeout(resolve,90000).unref();});
   process.stdin.pause();process.stdout.write('\x1b[?1049l');
 }finally{await db.end();}
}
module.exports=()=>main(true);
if(require.main===module)main().catch(e=>{console.error('Owner operation stopped',e.code||'guard');process.exitCode=1;});
