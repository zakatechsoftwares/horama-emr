const assert=require("node:assert/strict");
const {seal,verified,evidenceReady}=require("../dist/lib/consentEvidence");
const row={id:"synthetic",patientId:"example",procedureName:"test",consentDate:new Date(),consentGiven:true};
delete process.env.CONSENT_FINGERPRINT_KEY;
assert.equal(evidenceReady(),false);
assert.throws(()=>seal(row,"synthetic-image"));
const random=()=>require("node:crypto").randomBytes(32).toString("base64");
process.env.CONSENT_FINGERPRINT_KEY=random();
row.thumbprintImage=seal(row,"synthetic-image");
assert(!row.thumbprintImage.includes("synthetic-image"));
assert.notEqual(row.thumbprintImage,seal(row,"synthetic-image"));
assert(verified(row));
for (const field of ["id","patientId","procedureName","witnessName","consentGiven","thumbprintImage"])
  assert(!verified({...row,[field]:"changed"}));
process.env.CONSENT_FINGERPRINT_KEY=random();
assert(!verified(row));

// Opening the sealed thumbprint for the printed consent (21 Dec 2026)
{
  const {openThumbprint}=require("../dist/lib/consentEvidence");
  const PNG="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  process.env.CONSENT_FINGERPRINT_KEY=random();
  const r={id:"synthetic-2",patientId:"example",procedureName:"test",consentDate:new Date(),consentGiven:true,captureMethod:"BIOMETRIC_THUMB"};
  r.thumbprintImage=seal(r,PNG);
  assert.equal(openThumbprint(r),PNG,"opens to the stored image");
  for (const field of ["id","patientId","procedureName","patientName"]) assert.equal(openThumbprint({...r,[field]:"changed"}),null,`refused when ${field} changed`);
  assert.equal(openThumbprint({...r,thumbprintImage:"fp1:AAAA"}),null);
  const notImage={...r}; notImage.thumbprintImage=seal(notImage,"synthetic-image");
  assert.equal(openThumbprint(notImage),null,"only images are returned");
  const held=process.env.CONSENT_FINGERPRINT_KEY;
  process.env.CONSENT_FINGERPRINT_KEY=random();
  assert.equal(openThumbprint(r),null,"wrong key");
  delete process.env.CONSENT_FINGERPRINT_KEY;
  assert.equal(openThumbprint(r),null,"no key");
  process.env.CONSENT_FINGERPRINT_KEY=held;

  // The route: clinical staff only, sealed biometric consents only, never cached
  require.cache[require.resolve("../dist/lib/prisma")]={loaded:true,exports:{__esModule:true,default:{procedureConsent:{findUnique:async({where})=>where.id===r.id?r:where.id==="paper"?{...r,captureMethod:"DIGITAL_SIGNATURE",thumbprintImage:null}:null}}}};
  const router=require("../dist/controllers/consentController").default;
  const layer=router.stack.find(l=>l.route?.path==="/:id/thumbprint"&&l.route.methods.get);
  assert.ok(layer,"GET /:id/thumbprint exists");
  const call=async(role,id)=>{let status=200,body,headers={};const res={status(c){status=c;return this},json(b){body=b;return this},set(k,v){headers[k]=v;return this},headersSent:false};
    const req={method:"GET",params:{id},user:{id:"u",role}};const [auth,handler]=layer.route.stack;let ok=false;await auth.handle(req,res,()=>{ok=true});if(ok)await handler.handle(req,res,()=>{});return {status,body,headers};};
  (async()=>{
    for (const role of ["RECEPTIONIST","CASHIER","PHARMACIST"]) assert.equal((await call(role,r.id)).status,403,role);
    let out=await call("NURSE",r.id);
    assert.equal(out.status,200); assert.equal(out.body.image,PNG); assert.match(out.headers["Cache-Control"],/no-store/);
    assert.equal((await call("DOCTOR","paper")).status,404,"not a thumbprint consent");
    assert.equal((await call("DOCTOR","missing")).status,404);
    process.env.CONSENT_FINGERPRINT_KEY=random();
    assert.equal((await call("DOCTOR",r.id)).status,409,"cannot be verified");
    console.log("PASS consent thumbprint opens for printing, only for clinical staff and only when it matches its consent");
  })().catch(e=>{console.error(e);process.exit(1)});
}
