"use client";
import {useEffect,useRef,useState} from "react";
import {useStaff,useModule,Shell,when} from "../../lib/staff-shell.js";
const lc=s=>String(s||"").replaceAll("_"," ").toLowerCase();
const BIO={bpd:"BPD",hc:"HC",ac:"AC",fl:"FL",efw:"EFW",ga:"GA",edd:"EDD",afi:"AFI",crl:"CRL"};
function fileUrl(f,hospital,full){return "/api/cloud/imaging/file?"+new URLSearchParams({id:f.fileId,...(f.mime==="application/dicom"&&!full?{preview:"1"}:{})});}
// Image requests carry the hospital header, so images are loaded with fetch and shown from blob URLs.
function Thumb({f,hospital}){
 const [src,setSrc]=useState(null),[err,setErr]=useState("");
 useEffect(()=>{let url;fetch(fileUrl(f),{headers:{"x-hospital-id":hospital},cache:"no-store"}).then(async r=>{if(!r.ok)throw Error(r.status===415?"No preview (DICOM format)":"Image unavailable");url=URL.createObjectURL(await r.blob());setSrc(url);}).catch(e=>setErr(e.message));return()=>url&&URL.revokeObjectURL(url);},[f.fileId]);
 async function download(){const r=await fetch(fileUrl(f,hospital,true),{headers:{"x-hospital-id":hospital}});if(!r.ok)return;const u=URL.createObjectURL(await r.blob()),a=document.createElement("a");a.href=u;a.download=f.filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);}
 return <figure className="metric" style={{margin:0,width:220}}>{src?<a href={src} target="_blank" rel="noreferrer"><img src={src} alt={f.filename} style={{width:"100%",background:"#000"}}/></a>:<p className="muted">{err||"Loading…"}</p>}
  <figcaption style={{fontSize:".8rem"}}>{f.filename} · {Math.ceil(f.sizeBytes/1024)} KB · {f.source==="RELAY"?"scanner":"upload"}{f.biometrics&&<><br/>{Object.entries(f.biometrics).map(([k,v])=>(BIO[k]||k)+" "+v).join(" · ")}</>}<br/><button className="secondary" style={{padding:".2rem .5rem",fontSize:".8rem"}} onClick={download}>Download original</button></figcaption></figure>;
}
export default function Radiology(){
 const [staff,error,setError]=useStaff(["RADIOLOGIST","DOCTOR","ADMIN","PROPRIETOR"]);
 const [call,busy]=useModule(staff,"imaging.call");
 const role=staff?.staffRole,rad=role==="RADIOLOGIST",doc=role==="DOCTOR",admin=["ADMIN","PROPRIETOR"].includes(role);
 const [w,setW]=useState(null),[mine,setMine]=useState(null),[un,setUn]=useState(null),[open,setOpen]=useState(null),[dev,setDev]=useState(null),[key,setKey]=useState(null),[msg,setMsg]=useState(""),[upl,setUpl]=useState(false);
 const uploadKey=useRef(null);
 async function load(){setError("");try{if(rad){setW(await call("worklist"));setUn(await call("unmatched"));}if(doc)setMine(await call("mine"));if(admin)setDev(await call("device.list"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff){load();const id=new URLSearchParams(location.search).get("investigationId");if(id)view(id);}},[staff]);
 async function view(id){setError("");try{setOpen(await call("report.read",{investigationId:id}));}catch(e){setError(e.message);}}
 async function act(task,data,text){if(text&&!window.confirm(text))return null;setError("");setMsg("");try{const r=await call(task,data,true);setMsg("Saved.");await load();if(data.investigationId&&task!=="device.create")await view(data.investigationId);return r;}catch(e){setError(e.message);return null;}}
 async function upload(files,investigationId){
  setUpl(true);setError("");setMsg("");
  try{for(const file of files){
   if(file.size>25*1024*1024)throw Error(file.name+" is larger than 25 MB.");
   const data=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(",")[1]);r.onerror=()=>bad(Error("Could not read "+file.name));r.readAsDataURL(file);});
   const sig=file.name+file.size+investigationId;if(uploadKey.current?.sig!==sig)uploadKey.current={sig,key:crypto.randomUUID()};
   const r=await fetch("/api/cloud/imaging/upload",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","x-hospital-id":staff.id},body:JSON.stringify({filename:file.name,data,investigationId:investigationId||null,key:uploadKey.current.key})});
   if(!r.ok)throw Error(({409:file.name+" was already received.",413:file.name+" is too large.",415:file.name+" is not DICOM, JPEG or PNG."})[r.status]||"Upload of "+file.name+" failed ("+r.status+").");
   uploadKey.current=null;
  }setMsg("Uploaded.");await load();if(investigationId)await view(investigationId);}catch(e){setError(e.message);}finally{setUpl(false);}
 }
 const who=r=><><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}</span></>;
 return <Shell title={rad?"Radiology worklist":doc?"Imaging results":"Scanner relay"} staff={staff}>
  <section className="panel no-print"><p className="eyebrow">{staff?.name||"Radiology"}</p><p className="muted">{rad?"Paid imaging requests. Start a request, attach images (scanner relay or upload), then report. Your report verifies the result for the doctor.":doc?"Imaging you requested in the last 60 days. Order imaging from a consultation with “Request lab” and choose a radiology or ultrasound service.":"Create a key for the Voluson relay PC. Images it sends are matched to paid requests by accession number or hospital number."} Staging only — fictional images.</p>
   <button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel no-print">{msg}</p>}
  {open&&<section className="panel"><div className="actions no-print" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>{open.exam} · {open.patient?.firstName} {open.patient?.lastName}</h2><div className="actions"><button className="secondary" onClick={()=>window.print()}>Print report</button><button className="secondary" onClick={()=>setOpen(null)}>Close</button></div></div>
   <p>Accession {open.accession||"—"} · {lc(open.status)}{open.patient?.hospitalNumber?" · "+open.patient.hospitalNumber:""}{open.critical&&<b style={{color:"#b4342d"}}> · CRITICAL FINDING</b>}</p>
   {open.status==="COMPLETED"?<><h3>Findings</h3><p style={{whiteSpace:"pre-wrap"}}>{open.findings}</p><h3>Impression</h3><p style={{whiteSpace:"pre-wrap"}}><b>{open.impression}</b></p><p className="muted">Reported {when(open.reportedAt)} by {open.radiologist||"radiologist"}.</p></>:<p className="muted">Not yet reported.</p>}
   <h3>Images ({open.files.length})</h3><div className="actions" style={{alignItems:"flex-start"}}>{open.files.map(f=><Thumb key={f.fileId} f={f} hospital={staff.id}/>)}</div>
   {rad&&open.status!=="COMPLETED"&&<div className="no-print"><label>Add images (DICOM, JPEG or PNG, up to 25 MB each)<input type="file" multiple accept=".dcm,application/dicom,image/jpeg,image/png" disabled={upl} onChange={e=>upload([...e.target.files],open.investigationId)}/></label>{upl&&<p className="muted">Uploading…</p>}
    <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));act("report",{investigationId:open.investigationId,findings:v.findings,impression:v.impression,critical:v.critical==="yes"},"Sign this report? It is released to the requesting doctor and cannot be edited.");}}>
     <label>Findings<textarea name="findings" required minLength={5} maxLength={12000} rows={7}/></label><label>Impression<textarea name="impression" required minLength={3} maxLength={4000} rows={3}/></label>
     <label>Critical finding needing urgent attention<select name="critical" defaultValue="no"><option value="no">No</option><option value="yes">Yes</option></select></label><button disabled={busy}>Sign and release report</button></form></div>}
  </section>}
  {rad&&w&&<section className="panel"><h2>Requests</h2>{!w.requests.length?<p className="muted">No paid imaging requests.</p>:<div className="scroll"><table><thead><tr><th>Patient</th><th>Exam</th><th>Urgency</th><th>Ordered</th><th>Clinical details</th><th>Images</th><th>Status</th><th></th></tr></thead><tbody>
   {w.requests.map(r=><tr key={r.investigationId}><td>{who(r)}</td><td>{r.exam}<br/><span className="muted">{lc(r.modality)} · {r.accession}</span></td><td>{r.urgency}</td><td>{when(r.orderedAt)}<br/><span className="muted">{r.orderedBy}</span></td><td style={{maxWidth:260}}>{r.clinicalDetails||"—"}</td><td>{r.images}</td><td>{lc(r.status)}</td>
    <td><div className="actions" style={{gap:".3rem"}}>{r.status==="PENDING"&&<button className="secondary" disabled={busy} onClick={()=>act("start",{investigationId:r.investigationId})}>Start</button>}<button className="secondary" onClick={()=>view(r.investigationId)}>{r.status==="COMPLETED"?"View":"Open"}</button></div></td></tr>)}</tbody></table></div>}</section>}
  {rad&&un&&<section className="panel"><h2>Unmatched images · last 14 days ({un.length})</h2>{!un.length?<p className="muted">All received images are matched.</p>:<div className="scroll"><table><thead><tr><th>Received</th><th>File</th><th>Patient on image</th><th>Accession</th><th>Measurements</th><th>Attach to</th></tr></thead><tbody>
   {un.map(f=><tr key={f.fileId}><td>{when(f.receivedAt)}</td><td>{f.filename}<br/><span className="muted">{f.source==="RELAY"?"scanner":"upload"}</span></td><td>{f.patientName||"—"}<br/><span className="muted">{f.patientNumber}</span></td><td>{f.accession||"—"}</td><td>{f.biometrics?Object.entries(f.biometrics).map(([k,v])=>(BIO[k]||k)+" "+v).join(" · "):"—"}</td>
    <td><select defaultValue="" onChange={e=>e.target.value&&act("attach",{fileId:f.fileId,investigationId:e.target.value},"Attach "+f.filename+" to this request? Check the patient identity first.")}><option value="">Choose request</option>{(w?.requests||[]).map(r=><option key={r.investigationId} value={r.investigationId}>{r.firstName} {r.lastName} · {r.exam}</option>)}</select></td></tr>)}</tbody></table></div>}
   <label className="no-print">Upload images without a request (they wait here)<input type="file" multiple accept=".dcm,application/dicom,image/jpeg,image/png" disabled={upl} onChange={e=>upload([...e.target.files],null)}/></label></section>}
  {doc&&mine&&<section className="panel"><h2>My imaging requests</h2>{!mine.length?<p className="muted">No imaging requested in the last 60 days.</p>:<div className="scroll"><table><thead><tr><th>Patient</th><th>Exam</th><th>Ordered</th><th>Status</th><th>Images</th><th></th></tr></thead><tbody>
   {mine.map(r=><tr key={r.investigationId}><td>{who(r)}</td><td>{r.exam}</td><td>{when(r.orderedAt)}</td><td>{r.status==="COMPLETED"?"Reported "+when(r.reportedAt):lc(r.status)}{r.critical&&<b style={{color:"#b4342d"}}> · critical</b>}</td><td>{r.images}</td><td><button className="secondary" onClick={()=>view(r.investigationId)}>Open</button></td></tr>)}</tbody></table></div>}</section>}
  {admin&&dev&&<section className="panel"><h2>Scanner relay devices</h2>
   <form onSubmit={async e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));const r=await act("device.create",{name:v.name},"Create a relay key for "+v.name+"?");if(r?.deviceKey){setKey(r.deviceKey);e.target.reset();}}}><label>Device name<input name="name" required minLength={2} maxLength={120} placeholder="Voluson S10 relay PC"/></label><button disabled={busy}>Create relay key</button></form>
   {key&&<aside role="status" className="notice"><b>Copy this key now — it is shown only once.</b><input readOnly value={key} onFocus={e=>e.target.select()}/><p>On the relay PC set <code>EMR_MODE=cloud</code>, <code>CLOUD_INGEST_URL={typeof location!=="undefined"?location.origin:""}/api/cloud/imaging/ingest</code> and <code>CLOUD_DEVICE_KEY</code> to this key. See the relay README.</p><button className="secondary" onClick={()=>setKey(null)}>Hide key</button></aside>}
   {!dev.length?<p className="muted">No devices.</p>:<div className="scroll"><table><thead><tr><th>Device</th><th>Created</th><th>Last image</th><th>Status</th><th></th></tr></thead><tbody>{dev.map(x=><tr key={x.deviceId}><td>{x.name}</td><td>{when(x.createdAt,true)}</td><td>{when(x.lastSeenAt)}</td><td>{x.revoked?"Revoked":"Active"}</td><td>{!x.revoked&&<button className="secondary" disabled={busy} onClick={()=>act("device.revoke",{deviceId:x.deviceId},"Revoke "+x.name+"? The relay will stop sending images.")}>Revoke</button>}</td></tr>)}</tbody></table></div>}</section>}
 </Shell>;
}
