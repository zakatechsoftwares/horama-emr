// Cloud imaging file transfer: radiologist uploads, image download/preview for the radiologist or ordering doctor,
// and scanner relay ingestion authenticated by a per-hospital device key. Metadata comes from dicom-meta.cjs.
const {createTenantContext,CloudError}=require("./tenant-context.cjs");
const dicom=require("./dicom-meta.cjs");
const MAX=26214400;
function mimeOf(buf,declared){
 if(dicom.isDicom(buf))return "application/dicom";
 if(buf[0]===0xFF&&buf[1]===0xD8&&buf[2]===0xFF)return "image/jpeg";
 if(buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A])))return "image/png";
 if(declared==="application/dicom")return null;
 return null;
}
function meta(buf,filename){
 const mime=mimeOf(buf);if(!mime)throw new CloudError(415,"DICOM, JPEG or PNG required");
 const d=mime==="application/dicom"?dicom.describe(buf):{biometrics:null};
 const name=String(filename||"image").replace(/[^\w.\- ]/g,"_").slice(0,200)||"image";
 return {filename:name,mime,patientNumber:d.patientNumber||null,patientName:d.patientName||null,accession:d.accession||null,studyDate:d.studyDate||null,biometrics:d.biometrics||null};
}
function decode(b64){
 if(typeof b64!=="string"||!b64.length||b64.length>Math.ceil(MAX/3)*4+8||!/^[A-Za-z0-9+/=\s]+$/.test(b64))throw new CloudError(400,"Invalid file data");
 const buf=Buffer.from(b64,"base64");if(!buf.length||buf.length>MAX)throw new CloudError(413,"File too large");return buf;
}
function codes(e){if(e instanceof CloudError)throw e;const c=String(e.meta?.code||e.code||"");throw new CloudError(({"42501":403,"28000":401,"22023":400,"23505":409,"P0002":404})[c]||500,"Imaging request rejected");}
function createImaging(db,options){
 const ctx=createTenantContext(db,options);
 const call=(auth,task,data,key)=>ctx.run(auth,async tx=>(await tx.$queryRaw`SELECT cloud_emr.radiology(${task}::text,${JSON.stringify(data)}::jsonb,${key}::uuid) AS result`)[0].result).catch(codes);
 return Object.freeze({
  async upload(auth,body,key){
   if(!body||typeof body!=="object")throw new CloudError(400,"Invalid upload");
   const buf=decode(body.data),m=meta(buf,body.filename);
   const inv=body.investigationId==null?null:String(body.investigationId).slice(0,128);
   return call(auth,"upload",{...m,investigationId:inv,data:buf.toString("base64")},key);
  },
  async file(auth,fileId,wantPreview){
   if(typeof fileId!=="string"||!/^[a-f0-9-]{36}$/.test(fileId))throw new CloudError(400,"Invalid file");
   const f=await call(auth,"file",{fileId},null);
   const buf=Buffer.from(f.data,"base64");
   if(wantPreview&&f.mime==="application/dicom"){const d=dicom.describe(buf);const p=d.isDicom?dicom.preview(buf,d.elements):null;if(!p)throw new CloudError(415,"No preview available");return {mime:p.mime,data:p.data,filename:f.filename.replace(/\.[^.]*$/,"")+(p.mime==="image/png"?".png":".jpg")};}
   return {mime:f.mime,data:buf,filename:f.filename};
  },
  async ingest(deviceKey,body){
   if(typeof deviceKey!=="string"||!/^zkd_[a-f0-9]{64}$/.test(deviceKey))throw new CloudError(401,"Device not recognised");
   if(!body||typeof body!=="object")throw new CloudError(400,"Invalid upload");
   const buf=decode(body.data),m=meta(buf,body.filename);
   try{return await db.$transaction(async tx=>(await tx.$queryRaw`SELECT cloud_emr.imaging_ingest(${deviceKey}::text,${JSON.stringify(m)}::jsonb,${buf}::bytea) AS result`)[0].result);}catch(e){codes(e);}
  },
 });
}
module.exports={createImaging,mimeOf,meta};
