// Offline owner tool. Use a dedicated operator login via libpq settings and a protected pipe for enrollment.
const {readFileSync}=require("node:fs"),{createHash}=require("node:crypto");
async function maintain(db,action,hospital,actor,seed){
 const {factorKey,merchantEncryptionKey,encryptMerchantSecret:seal,decryptMerchantSecret:open}=require("../packages/emr-backend/src/services/cloudMerchantCredentials.ts");
 if(!/^[a-f0-9-]{36}$/.test(hospital)||!actor)throw Error();
 const args=[hospital,actor];
 if(action==="provision"){
   if(!/^[A-Z2-7]{32}$/.test(seed))throw Error();
   const binding=createHash("sha256").update(seed).digest("hex");
   const cipher=seal(factorKey(),hospital,actor+":"+binding,seed,"factor");
   const result=await db.query(`INSERT INTO cloud_core.merchant_factors SELECT hospital_id,id,$3,$4 FROM cloud_emr.users
    WHERE hospital_id=$1 AND id=$2 AND "isActive" AND role IN ('ADMIN','PROPRIETOR')`,[...args,binding,cipher]);
   if(result.rowCount!==1)throw Error();
 }else if(action==="revoke"){
   if((await db.query("DELETE FROM cloud_core.merchant_factors WHERE hospital_id=$1 AND actor_id=$2",args)).rowCount!==1)throw Error();
 }else if(action==="rotate"&&actor==="all"){
   const rewrap=(key,subject,value,purpose)=>seal(key,hospital,subject,open(key,hospital,subject,value,purpose),purpose);
   const key=merchantEncryptionKey();
   for(const r of (await db.query("SELECT * FROM cloud_core.horama_merchant_connections WHERE hospital_id=$1 FOR UPDATE",[hospital])).rows){
     await db.query("UPDATE cloud_core.horama_merchant_connections SET encrypted_credential=$3,webhook_encrypted_secret=$4 WHERE hospital_id=$1 AND provider=$2",
      [hospital,r.provider,rewrap(key,r.provider,r.encrypted_credential,"credential"),r.webhook_encrypted_secret&&rewrap(key,r.provider,r.webhook_encrypted_secret,"webhook")]);
   }
   for(const r of (await db.query("SELECT * FROM cloud_core.merchant_factors WHERE hospital_id=$1 FOR UPDATE",[hospital])).rows){
     await db.query("UPDATE cloud_core.merchant_factors SET ciphertext=$3 WHERE hospital_id=$1 AND actor_id=$2",
      [hospital,r.actor_id,rewrap(factorKey(),r.actor_id+":"+r.binding,r.ciphertext,"factor")]);
   }
 }else throw Error();
}
module.exports=maintain;
if(require.main===module)(async()=>{
 const [action,hospital,actor]=process.argv.slice(2);
 if(process.argv.length!==5||action==="provision"&&process.stdin.isTTY)throw Error();
 const db=new (require("pg").Client)();
 try{
   await db.connect();
   await db.query("BEGIN");
   const {rows:[{name}]}=await db.query("SELECT current_database() AS name");
   if(!["zakatech_cloud_payment_pilot","zakatech_cloud_ci"].includes(name))throw Error();
   await maintain(db,action,hospital,actor,action==="provision"?readFileSync(0,"utf8").trim():undefined);
   await db.query("COMMIT");
 }finally{await db.end();}
})().catch(()=>{console.error("Maintenance failed");process.exitCode=1;});
