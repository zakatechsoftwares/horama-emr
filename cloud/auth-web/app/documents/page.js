"use client";
import {useEffect,useState} from "react";
import {useStaff,useModule,Shell,when} from "../../lib/staff-shell.js";
const KIND={REPORT:"Medical report",BIRTH:"Birth certificate",DEATH:"Death certificate"};
const REPORT_TYPES=[["MEDICAL_REPORT","Medical report"],["SICK_LEAVE","Sick leave"],["FITNESS","Fitness certificate"],["REFERRAL","Referral letter"],["GENERAL","General"]];
function Printable({doc}){
 const d=doc.document,p=doc.patient||{},h=doc.hospital||{},dr=doc.doctor;
 const row=(l,v)=>v?<tr><th style={{width:"35%"}}>{l}</th><td style={{whiteSpace:"pre-wrap"}}>{String(v)}</td></tr>:null;
 return <article className="panel" style={{border:"2px solid #173248"}}>
  <div style={{textAlign:"center",borderBottom:"2px solid #173248",marginBottom:16}}>
   {h.logo?.startsWith("data:image/png;base64,")&&<img alt="Hospital logo" src={h.logo} style={{maxWidth:110,maxHeight:70,objectFit:"contain"}}/>}
   <h1 style={{margin:0,color:h.primaryColor||"#173248"}}>{h.displayName||"Hospital"}</h1><p style={{margin:0,color:"#42667b"}}>{[h.address,h.phone,h.email].filter(Boolean).join(" · ")}</p>{h.tagline&&<p style={{margin:0}}><i>{h.tagline}</i></p>}</div>
  <h2 style={{textAlign:"center",textTransform:"uppercase",letterSpacing:".08em"}}>{doc.kind==="REPORT"?(REPORT_TYPES.find(t=>t[0]===d.reportType)?.[1]||"Medical report"):KIND[doc.kind]}</h2>
  <p style={{textAlign:"center"}}>No. <b>{d.certificateNo}</b>{d.status==="VOID"&&<b style={{color:"#b4342d"}}> · VOID</b>}</p>
  <table><tbody>
   {doc.kind!=="BIRTH"&&row("Patient",(p.firstName||"")+" "+(p.lastName||"")+(p.hospitalNumber?" ("+p.hospitalNumber+")":""))}
   {doc.kind==="REPORT"&&<>{row("Clinical summary",d.clinicalSummary)}{row("Diagnosis",d.diagnosis)}{row("Recommendations",d.recommendations)}{d.sickLeaveDays&&row("Sick leave",d.sickLeaveDays+" day(s)"+(d.startDate?" from "+when(d.startDate,true):"")+(d.endDate?" to "+when(d.endDate,true):""))}</>}
   {doc.kind==="BIRTH"&&<>{row("Name of child",d.childName)}{row("Sex",d.sex)}{row("Date of birth",when(d.dateOfBirth,true)+(d.timeOfBirth?" at "+d.timeOfBirth:""))}{row("Birth weight",d.birthWeightKg?d.birthWeightKg+" kg":null)}{row("Mother",d.motherName+(p.hospitalNumber?" ("+p.hospitalNumber+")":""))}{row("Father",d.fatherName)}{row("Mode of delivery",d.deliveryMode)}{row("Place of birth",d.placeOfBirth)}</>}
   {doc.kind==="DEATH"&&<>{row("Date of death",when(d.dateOfDeath,true)+(d.timeOfDeath?" at "+d.timeOfDeath:""))}{row("Immediate cause",d.immediateCause)}{row("Antecedent causes",d.antecedentCauses)}{row("Underlying cause",d.underlyingCauses)}{row("Manner of death",String(d.mannerOfDeath||"").replaceAll("_"," ").toLowerCase())}</>}
   {row("Issued",when(d.createdAt,true))}
  </tbody></table>
  <p style={{marginTop:48}}>______________________________<br/>{dr?"Dr "+dr.firstName+" "+dr.lastName:"Doctor"}<br/><span className="muted">Signature and stamp</span></p>
  <p className="muted no-print">Staging only — fictional record. Not a legal document.</p>
 </article>;
}
export default function Documents(){
 const [staff,error,setError]=useStaff(["DOCTOR","RECEPTIONIST","ADMIN","PROPRIETOR"]);
 const [call,busy]=useModule(staff,"docs.call");
 const [list,setList]=useState(null),[open,setOpen]=useState(null),[form,setForm]=useState(null),[msg,setMsg]=useState(""),[filter,setFilter]=useState("");
 const doctor=staff?.staffRole==="DOCTOR";
 const q=typeof location!=="undefined"?new URLSearchParams(location.search):null;
 async function load(){try{setList(await call("list"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff){load();const k=q?.get("new");if(doctor&&k)setForm(k);}},[staff]);
 async function view(r){setError("");try{setOpen(await call("read",{kind:r.kind,id:r.id}));window.scrollTo(0,0);}catch(e){setError(e.message);}}
 async function save(e,task){e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));Object.keys(v).forEach(k=>{if(v[k]==="")delete v[k];});
  if(v.sickLeaveDays)v.sickLeaveDays=Number(v.sickLeaveDays);if(v.birthWeightKg)v.birthWeightKg=Number(v.birthWeightKg);
  if(!window.confirm("Issue this document? It receives a number and can only be voided, not edited."))return;
  setError("");try{const r=await call(task,v,true);setMsg("Issued "+(r.certificateNo||""));setForm(null);await load();if(r.id)await view({kind:r.kind,id:r.id});}catch(err){setError(err.message);}}
 async function voidDoc(){const reason=window.prompt("Reason for voiding "+open.document.certificateNo+" (at least 5 characters)");if(!reason)return;
  try{await call("void",{kind:open.kind,id:open.document.id,reason},true);setMsg("Voided.");await load();await view({kind:open.kind,id:open.document.id});}catch(e){setError(e.message);}}
 const pid=q?.get("patientId")||"";
 const f=(name,label,props={})=><label>{label}<input name={name} {...props}/></label>;
 return <Shell title="Reports and certificates" staff={staff}>
  <section className="panel no-print"><p className="eyebrow">{staff?.name||"Hospital"}</p>
   {doctor&&<div className="actions">{[["report","New medical report"],["birth","New birth certificate"],["death","New death certificate"]].map(([k,l])=><button key={k} className={form===k?"":"secondary"} onClick={()=>{setForm(k);setOpen(null);}}>{l}</button>)}</div>}
   <p className="muted">{doctor?"You can issue and void your own documents.":"Find a document and print it for the patient."} Documents are recorded without a fee; charge through the price list if needed. Staging only — fictional records.</p></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel no-print">{msg}</p>}
  {doctor&&form==="report"&&<section className="panel no-print"><h2>New medical report</h2><form onSubmit={e=>save(e,"report.create")}><div className="grid">
   {f("patientId","Patient ID",{required:true,defaultValue:pid})}<label>Type<select name="reportType" required defaultValue="MEDICAL_REPORT">{REPORT_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   {f("diagnosis","Diagnosis",{maxLength:2000})}{f("sickLeaveDays","Sick leave days (optional)",{type:"number",min:1,max:365})}{f("startDate","From (optional)",{type:"date"})}{f("endDate","To (optional)",{type:"date"})}</div>
   <label>Clinical summary<textarea name="clinicalSummary" required minLength={5} maxLength={12000} rows={6}/></label><label>Recommendations (optional)<textarea name="recommendations" maxLength={4000} rows={3}/></label><button disabled={busy}>Issue report</button></form>
   <p className="muted">Tip: patient IDs are filled in when you open this from “My patients”.</p></section>}
  {doctor&&form==="birth"&&<section className="panel no-print"><h2>New birth certificate</h2><form onSubmit={e=>save(e,"birth.create")}><div className="grid">
   {f("motherPatientId","Mother's patient ID (optional)",{defaultValue:pid})}{f("motherName","Mother's full name",{required:true,maxLength:200})}{f("fatherName","Father's full name (optional)",{maxLength:200})}{f("childName","Name of child",{required:true,maxLength:200})}
   <label>Sex<select name="sex" required defaultValue=""><option value="" disabled>Choose</option><option>MALE</option><option>FEMALE</option><option>INDETERMINATE</option></select></label>
   {f("dateOfBirth","Date of birth",{type:"date",required:true})}{f("timeOfBirth","Time of birth (optional)",{type:"time"})}{f("birthWeightKg","Birth weight kg (optional)",{type:"number",step:"0.01",min:0.2,max:8})}{f("deliveryMode","Mode of delivery (optional)",{maxLength:100})}{f("placeOfBirth","Place of birth",{required:true,maxLength:200,defaultValue:"Labour ward"})}</div><button disabled={busy}>Issue certificate</button></form></section>}
  {doctor&&form==="death"&&<section className="panel no-print"><h2>New death certificate</h2><form onSubmit={e=>save(e,"death.create")}><div className="grid">
   {f("patientId","Patient ID",{required:true,defaultValue:pid})}{f("dateOfDeath","Date of death",{type:"date",required:true})}{f("timeOfDeath","Time of death (optional)",{type:"time"})}
   <label>Manner of death<select name="mannerOfDeath" required defaultValue="NATURAL">{["NATURAL","ACCIDENT","SUICIDE","HOMICIDE","PENDING_INVESTIGATION","UNDETERMINED"].map(m=><option key={m} value={m}>{m.replaceAll("_"," ").toLowerCase()}</option>)}</select></label></div>
   <label>Immediate cause<input name="immediateCause" required minLength={3} maxLength={500}/></label><label>Antecedent causes (optional)<input name="antecedentCauses" maxLength={1000}/></label><label>Underlying cause (optional)<input name="underlyingCauses" maxLength={1000}/></label><button disabled={busy}>Issue certificate</button></form></section>}
  {open&&<><div className="actions no-print" style={{margin:"0 auto 8px",maxWidth:1120,padding:"0 1rem"}}><button onClick={()=>window.print()}>Print</button>{doctor&&open.document.status!=="VOID"&&<button className="secondary" onClick={voidDoc}>Void</button>}<button className="secondary" onClick={()=>setOpen(null)}>Close</button></div><Printable doc={open}/></>}
  <section className="panel no-print"><h2>Issued documents</h2><label>Find<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Name, number or hospital number"/></label>
   {!list?<p className="muted">Loading…</p>:!list.length?<p className="muted">None yet.</p>:<div className="scroll"><table><thead><tr><th>Number</th><th>Type</th><th>Patient</th><th>Details</th><th>Issued</th><th>Status</th><th></th></tr></thead><tbody>
   {list.filter(r=>!filter||Object.values(r).join(" ").toLowerCase().includes(filter.toLowerCase())).map(r=><tr key={r.kind+r.id}><td>{r.certificateNo}</td><td>{KIND[r.kind]}</td><td>{r.firstName||r.lastName?<>{r.firstName} {r.lastName}<br/><span className="muted">{r.hospitalNumber}</span></>:"—"}</td><td>{String(r.title||"").replaceAll("_"," ").toLowerCase()}</td><td>{when(r.createdAt,true)}</td><td>{String(r.status).toLowerCase()}</td><td><button className="secondary" onClick={()=>view(r)}>Open</button></td></tr>)}</tbody></table></div>}</section>
 </Shell>;
}
