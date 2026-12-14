"use client";
import {useEffect,useState} from "react";
import {useStaff,useModule,Shell,useSidebarSection,when} from "../../lib/staff-shell.js";
const lc=s=>String(s||"").replaceAll("_"," ").toLowerCase();
export default function Radiology(){
 const [staff,error,setError]=useStaff(["RADIOLOGIST","DOCTOR"]);
 const [call,busy]=useModule(staff,"imaging.call");
 const role=staff?.staffRole,rad=role==="RADIOLOGIST",doc=role==="DOCTOR";
 const [w,setW]=useState(null),[mine,setMine]=useState(null),[open,setOpen]=useState(null),[msg,setMsg]=useState("");
 async function load(){setError("");try{if(rad)setW(await call("worklist"));if(doc)setMine(await call("mine"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(!staff)return;const id=new URLSearchParams(location.search).get("investigationId");load().then(()=>{if(id)view(id);});},[staff]);
 async function view(id){setError("");try{setOpen(await call("report.read",{investigationId:id}));}catch(e){setError(e.message);}}
 async function act(task,data,text){if(text&&!window.confirm(text))return null;setError("");setMsg("");try{const r=await call(task,data,true);setMsg("Saved.");await load();if(data.investigationId)await view(data.investigationId);return r;}catch(e){setError(e.message);return null;}}
 const who=r=><><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}</span></>;
 useSidebarSection(Boolean(w));
 return <Shell title={rad?"Radiology worklist":"Radiology reports"} staff={staff}>
  <section className="panel no-print"><p className="eyebrow">{staff?.name||"Radiology"}</p><p className="muted">{rad?"Start paid requests and release written reports to the requesting doctor.":"Read written reports for imaging you requested in the last 60 days."} Staging only. Use fictional records.</p>
   <button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel no-print">{msg}</p>}
  {open&&<section className="panel"><div className="actions no-print" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>{open.exam} · {open.patient?.firstName} {open.patient?.lastName}</h2><div className="actions"><button className="secondary" onClick={()=>window.print()}>Print report</button><button className="secondary" onClick={()=>setOpen(null)}>Close</button></div></div>
   <p>Accession {open.accession||"—"} · {lc(open.status)}{open.patient?.hospitalNumber?" · "+open.patient.hospitalNumber:""}{open.critical&&<b style={{color:"var(--red-400)"}}> · CRITICAL FINDING</b>}</p>
   {open.status==="COMPLETED"?<><h3>Findings</h3><p style={{whiteSpace:"pre-wrap"}}>{open.findings}</p><h3>Impression</h3><p style={{whiteSpace:"pre-wrap"}}><b>{open.impression}</b></p><p className="muted">Reported {when(open.reportedAt)} by {open.radiologist||"radiologist"}.</p></>:<p className="muted">Not yet reported.</p>}
   {rad&&open.status!=="COMPLETED"&&<div className="no-print">
    <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));act("report",{investigationId:open.investigationId,findings:v.findings,impression:v.impression,critical:v.critical==="yes"},"Sign this report? It is released to the requesting doctor and cannot be edited.");}}>
     <label>Findings<textarea name="findings" required minLength={5} maxLength={12000} rows={7}/></label><label>Impression<textarea name="impression" required minLength={3} maxLength={4000} rows={3}/></label>
     <label>Critical finding needing urgent attention<select name="critical" defaultValue="no"><option value="no">No</option><option value="yes">Yes</option></select></label><button disabled={busy}>Sign and release report</button></form></div>}
  </section>}
  {rad&&w&&<section id="requests" className="panel sidebar-target"><h2>Imaging Queue</h2>{!w.requests.length?<p className="muted">No paid imaging requests.</p>:<div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>Exam</th><th>Urgency</th><th>Ordered</th><th>Clinical details</th><th>Status</th><th></th></tr></thead><tbody>
   {w.requests.map(r=><tr key={r.investigationId}><td>{who(r)}</td><td>{r.exam}<br/><span className="muted">{lc(r.modality)} · {r.accession}</span></td><td>{r.urgency}</td><td>{when(r.orderedAt)}<br/><span className="muted">{r.orderedBy}</span></td><td style={{maxWidth:260}}>{r.clinicalDetails||"—"}</td><td>{lc(r.status)}</td>
    <td><div className="actions" style={{gap:".3rem"}}>{r.status==="PENDING"&&<button className="secondary" disabled={busy} onClick={()=>act("start",{investigationId:r.investigationId})}>Start</button>}<button className="secondary" onClick={()=>view(r.investigationId)}>{r.status==="COMPLETED"?"View":"Open"}</button></div></td></tr>)}</tbody></table></div>}</section>}
  {doc&&mine&&<section className="panel"><h2>My imaging requests</h2>{!mine.length?<p className="muted">No imaging requested in the last 60 days.</p>:<div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>Exam</th><th>Ordered</th><th>Status</th><th></th></tr></thead><tbody>
   {mine.map(r=><tr key={r.investigationId}><td>{who(r)}</td><td>{r.exam}</td><td>{when(r.orderedAt)}</td><td>{r.status==="COMPLETED"?"Reported "+when(r.reportedAt):lc(r.status)}{r.critical&&<b style={{color:"var(--red-400)"}}> · critical</b>}</td><td><button className="secondary" onClick={()=>view(r.investigationId)}>Open</button></td></tr>)}</tbody></table></div>}</section>}
 </Shell>;
}
