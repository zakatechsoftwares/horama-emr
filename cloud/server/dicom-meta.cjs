// Minimal DICOM reader for Cloud imaging: identity tags, Voluson biometrics text, and a browser preview
// (embedded JPEG, or first frame of uncompressed 8-bit MONOCHROME2/RGB rendered to PNG). No external dependencies.
const zlib=require("node:zlib");
const TAGS={"00100020":"patientNumber","00100010":"patientName","00080050":"accession","00080020":"studyDate","00280010":"rows","00280011":"columns","00280002":"samples","00280100":"bits","00280004":"photometric","00280006":"planar","00020010":"transferSyntax","00280008":"frames"};
const LONG_VR=new Set(["OB","OW","OF","SQ","UT","UN","OD","OL","UC","UR","OV","SV","UV"]);
function isDicom(buf){return buf.length>132&&buf.toString("latin1",128,132)==="DICM";}
function readElements(buf){
 const out={};let pos=132,explicit=true,little=true,pixel=null;
 const tagAt=p=>(buf.readUInt16LE(p).toString(16).padStart(4,"0")+buf.readUInt16LE(p+2).toString(16).padStart(4,"0")).toUpperCase();
 let guard=0;
 while(pos+8<=buf.length&&guard++<20000){
  const group=buf.readUInt16LE(pos);
  if(group!==0x0002&&out.transferSyntax!==undefined&&explicit===true&&out._switched!==true){
   const ts=String(out.transferSyntax).replace(/\0/g,"").trim();explicit=ts!=="1.2.840.10008.1.2";little=ts!=="1.2.840.10008.1.2.2";out._switched=true;
  }
  const tag=tagAt(pos);let vr=null,len,head;
  const useExplicit=group===0x0002||explicit;
  if(useExplicit){vr=buf.toString("latin1",pos+4,pos+6);if(LONG_VR.has(vr)){len=buf.readUInt32LE(pos+8);head=12;}else{len=buf.readUInt16LE(pos+6);head=8;}}
  else{len=buf.readUInt32LE(pos+4);head=8;}
  const start=pos+head;
  if(tag==="7FE00010"){pixel={start,len,encapsulated:len===0xFFFFFFFF};break;}
  if(len===0xFFFFFFFF){ // undefined-length sequence: skip to its delimiter
   const end=buf.indexOf(Buffer.from([0xFE,0xFF,0xDD,0xE0]),start);if(end<0)break;pos=end+8;continue;
  }
  if(start+len>buf.length)break;
  const key=TAGS[tag.toLowerCase()]||TAGS[tag];
  if(key){
   if(["rows","columns","samples","bits","planar"].includes(key))out[key]=len>=2?buf.readUInt16LE(start):null;
   else out[key]=buf.toString("latin1",start,start+len).replace(/\0/g,"").trim();
  }
  pos=start+len;
 }
 out.pixel=pixel;delete out._switched;return out;
}
function biometricsFrom(text){
 const b={},m=(re,k,unit)=>{const x=text.match(re);if(x)b[k]=x[1]+(unit?" "+unit:"");};
 m(/BPD[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*mm/i,"bpd","mm");m(/\bHC[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*mm/i,"hc","mm");m(/\bAC[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*mm/i,"ac","mm");
 m(/\bFL[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*mm/i,"fl","mm");m(/EFW[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*g/i,"efw","g");m(/\bGA[:\s=]+([0-9]+w\s*[0-9]*d?)/i,"ga");
 m(/EDD[:\s=]+([0-9]{1,2}[\/.-][0-9]{1,2}[\/.-][0-9]{2,4})/i,"edd");m(/AFI[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*cm/i,"afi","cm");m(/\bCRL[:\s=]+([0-9]+(?:\.[0-9]+)?)\s*mm/i,"crl","mm");
 return Object.keys(b).length?b:null;
}
function crc32(buf){let c,crc=0xFFFFFFFF;for(let n=0;n<buf.length;n++){c=(crc^buf[n])&0xFF;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;crc=(crc>>>8)^c;}return (crc^0xFFFFFFFF)>>>0;}
function png(width,height,channels,pixels){
 const row=width*channels,raw=Buffer.alloc((row+1)*height);
 for(let y=0;y<height;y++){raw[y*(row+1)]=0;pixels.copy(raw,y*(row+1)+1,y*row,y*row+row);}
 const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type,"latin1"),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=channels===3?2:0;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0;
 return Buffer.concat([Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]),chunk("IHDR",ihdr),chunk("IDAT",zlib.deflateSync(raw)),chunk("IEND",Buffer.alloc(0))]);
}
function preview(buf,e){
 if(!e.pixel)return null;
 const region=buf.subarray(e.pixel.start,e.pixel.encapsulated?buf.length:e.pixel.start+e.pixel.len);
 const soi=region.indexOf(Buffer.from([0xFF,0xD8,0xFF]));
 if(e.pixel.encapsulated||/^1\.2\.840\.10008\.1\.2\.4\.(50|51)/.test(String(e.transferSyntax||""))){
  if(soi<0)return null;const eoi=region.indexOf(Buffer.from([0xFF,0xD9]),soi);if(eoi<0)return null;
  return {mime:"image/jpeg",data:Buffer.from(region.subarray(soi,eoi+2))};
 }
 const w=e.columns,h=e.rows,s=e.samples||1;
 if(!w||!h||e.bits!==8||w*h>16e6)return null;
 const need=w*h*s;if(region.length<need)return null;
 if(s===1&&/MONOCHROME2/.test(e.photometric||""))return {mime:"image/png",data:png(w,h,1,Buffer.from(region.subarray(0,need)))};
 if(s===3&&/RGB/.test(e.photometric||"")){
  let px=Buffer.from(region.subarray(0,need));
  if(e.planar===1){const out=Buffer.alloc(need),n=w*h;for(let i=0;i<n;i++){out[i*3]=px[i];out[i*3+1]=px[n+i];out[i*3+2]=px[2*n+i];}px=out;}
  return {mime:"image/png",data:png(w,h,3,px)};
 }
 return null;
}
function describe(buf){
 if(!isDicom(buf))return {isDicom:false,biometrics:null};
 const e=readElements(buf),text=buf.toString("latin1",0,Math.min(buf.length,e.pixel?e.pixel.start:buf.length));
 const name=(e.patientName||"").replace(/\^+/g," ").trim()||null;
 return {isDicom:true,patientNumber:e.patientNumber||null,patientName:name,accession:e.accession||null,studyDate:e.studyDate||null,biometrics:biometricsFrom(text),elements:e};
}
module.exports={isDicom,describe,preview,biometricsFrom,png};
