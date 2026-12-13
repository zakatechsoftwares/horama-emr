"use client";
import {useEffect,useState,useRef} from "react";
import {Shell} from "../../lib/staff-shell.js";
const TASKS=[
 ["orders.lab","Request lab","encounterId"],
 ["orders.prescribe","Prescribe","encounterId"],
 ["imaging.request","Imaging","encounterId"],
 ["orders.read","Orders","encounterId"],
 ["bill.submit","Send to billing","encounterId"],
 ["finish.review","Review results","encounterId"],
 ["finish.complete","Complete visit","encounterId"],
 ["history","Past visits","patientId"],
 ["ward.request","Admit","encounterId"],
 ["anc.book","Book ANC","encounterId"],
 ["theatre.book","Book theatre","encounterId"],
];
const LINK=["encounterId","patientId","visitId","hospitalNumber","firstName","lastName"];
function when(v){if(!v)return "—";const d=new Date(String(v).replace(" ","T"));return isNaN(d)?String(v):d.toLocaleString("en-NG",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
const STATUS={DRAFT:"In consultation",SUBMITTED:"Awaiting payment or results"};
export default function Doctor(){
 const [staff,setStaff]=useState(null),[rows,setRows]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[filter,setFilter]=useState(""),[queue,setQueue]=useState(null);
 const locked=useRef(false);
 async function load(member){
  if(locked.current)return;locked.current=true;setBusy(true);setError("");
  try{
   const [r,worklist]=await Promise.all([fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":member.id},body:JSON.stringify({action:"DEPARTMENT",op:"worklist",values:[],key:crypto.randomUUID()})}),fetch("/api/cloud/clinical",{cache:"no-store",headers:{"x-hospital-id":member.id}})]);
   if(!r.ok)throw Error(({401:"Your session expired. Sign in again.",403:"Only doctors can open this list."})[r.status]||"The worklist could not be loaded ("+r.status+").");
   setRows(await r.json());
   if(worklist.ok)setQueue((await worklist.json()).worklist.filter(visit=>visit.status==="WAITING_DOCTOR"));
   else setQueue(null);
  }catch(e){setError(e.message);setRows(null);}finally{locked.current=false;setBusy(false);}
 }
 useEffect(()=>{const h=new URLSearchParams(location.search).get("hospital");fetch("/api/cloud/hospitals",{cache:"no-store"}).then(async r=>{
  if(!r.ok)throw Error("Sign in again through your hospital workspace.");
  const member=(await r.json()).hospitals.find(x=>x.id===h&&x.status==="ACTIVE");
  if(!member)throw Error("Select an active hospital first.");
  if(member.staffRole!=="DOCTOR")throw Error("This screen is for doctors. Use Department tools for your role.");
  setStaff(member);await load(member);
 }).catch(e=>setError(e.message))},[]);
 const link=(row,op)=>"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(LINK.filter(k=>row[k]!=null).map(k=>[k,String(row[k])]))});
 const q=filter.trim().toLowerCase();
 const shown=(rows||[]).filter(r=>!q||[r.firstName,r.lastName,r.hospitalNumber].join(" ").toLowerCase().includes(q));
 const workspace=staff?"/clinical?hospital="+encodeURIComponent(staff.id):"";
 return <Shell title="Doctor's Workstation" subtitle={staff?staff.name+" · Today's Queue":"Today's Queue"} staff={staff}>
  {error&&<p role="alert" className="panel">{error}</p>}
  <div className="workstation-grid">
   <section className="glass animate-fade-up">
    <div className="emr-section-header"><div><div className="section-title">My Patient Queue</div>
     {queue&&<div className="section-subtitle">{queue.length} patient{queue.length===1?"":"s"} waiting</div>}</div>
     <button className="btn btn-secondary btn-sm" aria-label="Refresh queue" disabled={busy||!staff} onClick={()=>load(staff)}>↻</button></div>
    <div className="emr-section-body">
     {queue?.map(visit=><div key={visit.visitId} className="workstation-row">
      <div className="queue-number">{visit.queueNumber}</div>
      <div className="workstation-identity"><strong>{visit.firstName} {visit.lastName}</strong><div className="section-subtitle">{visit.hospitalNumber}</div></div>
     </div>)}
     {!queue?.length&&<p className="queue-empty">{queue?"No patients in queue":busy?"Loading queue…":"Queue unavailable"}</p>}
    </div>
   </section>
   <section className="glass animate-fade-up emr-section-body">
    <h2 className="section-title">Quick Actions</h2>
    {staff&&<a className="btn btn-primary" href={workspace}>Open Consultation Queue</a>}
    <label className="form-label" htmlFor="doctor-search">Find an open encounter</label>
    <input id="doctor-search" className="form-control" type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Name or hospital number"/>
   </section>
  </div>
  {rows&&<section className="glass emr-section-body open-encounters"><h2 className="section-title">Open outpatient encounters</h2>
   {!shown.length?<p className="muted">{rows.length?"No patient matches your search.":"No open encounters. Start a patient from the consultation queue."}</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Queue</th><th>Patient</th><th>Seen</th><th>Status</th><th>Next step</th></tr></thead><tbody>
   {shown.map(r=><tr key={r.encounterId}>
    <td>{r.queueNumber??"—"}</td>
    <td style={{minWidth:180}}><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}{r.gender?" · "+r.gender.toLowerCase():""}{r.ageYears!=null?" · "+r.ageYears+" yrs":""}</span></td>
    <td>{when(r.visitTime)}</td>
    <td>{STATUS[r.encounterStatus]||r.encounterStatus}<br/><span className="muted">{(r.visitStatus||"").replaceAll("_"," ").toLowerCase()}</span></td>
    <td><div className="actions" style={{gap:".4rem"}}>{TASKS.map(([op,name])=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={link(r,op)}>{name}</a>)}<a className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={"/documents?"+new URLSearchParams({hospital:staff.id,new:"report",patientId:r.patientId})}>Medical report</a><a className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={"/messages?"+new URLSearchParams({hospital:staff.id,patientId:r.patientId})}>WhatsApp</a></div></td>
   </tr>)}</tbody></table></div>}
  </section>}
 </Shell>;
}
