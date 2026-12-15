const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createObjectStorage,sha256}=require("../server/image-object-storage.cjs");
const key="imaging/v1/10000000-0000-4000-8000-000000000001";
const env={CLOUD_IMAGE_BUCKET:"cloud-imaging-staging-synthetic",CLOUD_IMAGE_ENDPOINT:"https://t3.storageapi.dev",
 CLOUD_IMAGE_REGION:"auto",CLOUD_IMAGE_ACCESS_KEY_ID:"fake",CLOUD_IMAGE_SECRET_ACCESS_KEY:"synthetic"};
const content=Buffer.from("synthetic image bytes");
test("bucket request uses only approved host and id, with a bounded signed fetch",async()=>{
 const storage=createObjectStorage(env,{clock:()=>new Date("2026-12-13T12:00:00Z"),fetchImpl:async(u,o)=>{
  assert.equal(u.href,"https://cloud-imaging-staging-synthetic.t3.storageapi.dev/"+key);
  assert.match(o.headers.authorization,/^AWS4-HMAC-SHA256 Credential=fake\/20261213\/auto\/s3\/aws4_request,/);
  assert.equal(o.redirect,"error");
  if(o.method==="PUT"){assert.deepEqual(o.body,content);return new Response(null,{status:200});}
  return new Response(content,{status:200});
 }});
 await storage.put(key,content);
 assert.deepEqual(await storage.get(key,content.length,sha256(content)),content);
 await assert.rejects(()=>storage.put("../other-object",content),e=>e.status===503);
});
test("object errors, size and digest mismatches fail closed",async()=>{
 const storage=createObjectStorage(env,{fetchImpl:async()=>new Response(content,{status:200})});
 await assert.rejects(()=>storage.get(key,content.length-1,sha256(content)),e=>e.status===503);
 await assert.rejects(()=>storage.get(key,content.length+1,sha256(content)),e=>e.status===503);
 await assert.rejects(()=>storage.get(key,content.length,sha256("modified")),e=>e.status===503);
 const refused=createObjectStorage(env,{fetchImpl:async()=>new Response(null,{status:403})});
 await assert.rejects(()=>refused.put(key,content),e=>e.status===503);
 assert.throws(()=>createObjectStorage({...env,CLOUD_IMAGE_ENDPOINT:"https://example.invalid/"}));
 assert.equal(createObjectStorage({}),null);
});
