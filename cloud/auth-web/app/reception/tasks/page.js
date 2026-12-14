"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,useSidebarSection,when} from "../../../lib/staff-shell.js";
export default function Reception(){
 const [staff,error,setError]=useStaff(["RECEPTIONIST","ADMIN","PROPRIETOR"]);
 const [run,busy]=useTask(staff);
 const [query,setQuery]=useState(""),[found,setFound]=useState(null),[appointments,setAppointments]=useState(null),[visits,setVisits]=useState(null),[queueError,setQueueError]=useState("");
 const clinical=number=>"/clinical?"+new URLSearchParams({hospital:staff.id,...(number?{number}:{})});
 async function loadAppointments(){try{setAppointments(await run("front.appointments"));}catch(e){setError(e.message);}}
 async function loadQueue(){
  setQueueError("");
  try {
   const result=await fetch("/api/cloud/clinical",{cache:"no-store",headers:{"x-hospital-id":staff.id}});
   if(!result.ok)throw Error("Today's queue could not be loaded.");
   setVisits((await result.json()).worklist);
  } catch(e){setQueueError(e.message);}
 }
 useEffect(()=>{if(staff){loadAppointments();loadQueue();}},[staff]);
 async function search(e){e.preventDefault();setError("");try{setFound(await run("front.search",[query.trim()]));}catch(err){setError(err.message);setFound(null);}}
 const who=r=><><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}{r.phone?" · "+r.phone:""}</span></>;
 const stats=[
  ["Open Today",visits?.length,"👥","teal"],
  ["Waiting",visits?.filter(v=>v.status==="WAITING_TRIAGE"||v.status==="WAITING_DOCTOR").length,"⏳","amber"],
  ["In Consultation",visits?.filter(v=>v.status==="WITH_DOCTOR").length,"🔄","green"],
  ["Appointments",appointments?.length,"📅","slate"]
 ];
 useSidebarSection(true);
 return <Shell title="Reception" subtitle="Patient registration & queue management" staff={staff}>
  <div className="reception-stats">
   {stats.map(([label,value,icon,color])=><div key={label} className="glass stat-card animate-fade-up">
    <div className="reception-stat-value"><span aria-hidden="true">{icon}</span><strong style={{color:"var(--"+color+"-400)"}}>{value??"—"}</strong></div>
    <div className="reception-stat-label">{label}</div>
   </div>)}
  </div>
  {staff&&<div className="reception-actions">
   <a className="btn btn-primary" href={clinical()}>➕ Register New Patient</a>
   <a className="btn btn-secondary" href="#patient-search">🔍 Search Patients</a>
   <a className="btn btn-secondary" href="#appointments">📅 Appointments Schedule</a>
  </div>}
  <section className="table-scroll-container animate-fade-up">
   <div className="emr-section-header"><div><div className="section-title">Today's Queue</div><div className="section-subtitle">Open visits</div></div>
    <button className="btn btn-secondary btn-sm" disabled={!staff} onClick={loadQueue}>↻ Refresh</button>
   </div>
   {queueError&&<p className="emr-section-body" role="alert">{queueError}</p>}
   <table className="emr-table">
    <thead><tr><th>#</th><th>Hospital No.</th><th>Patient Name</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>
     {!visits?.length&&<tr><td colSpan={5} className="queue-empty">{visits?"No open visits today":queueError?"Queue unavailable":"Loading…"}</td></tr>}
     {visits?.map(v=><tr key={v.visitId}>
      <td><div className="queue-number reception-queue-number">{v.queueNumber}</div></td><td>{v.hospitalNumber}</td><td>{v.firstName} {v.lastName}</td>
      <td><span className={"badge "+(v.status==="WITH_DOCTOR"?"badge-green":"badge-amber")}>{v.status.replaceAll("_"," ")}</span></td>
      <td><a className="btn btn-secondary btn-sm" href={clinical(v.hospitalNumber)}>Open check-in</a></td>
     </tr>)}
    </tbody>
   </table>
  </section>
  <section id="patient-search" className="panel"><h2 className="section-title">Search Patients</h2>
   <form onSubmit={search} style={{marginTop:12}}><label>Find patient<input type="search" required minLength={2} maxLength={80} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Part of the name, hospital number or phone"/></label>
   <button disabled={busy||!staff}>{busy?"Searching…":"Search"}</button></form>
   <p className="muted">Up to 25 matches. Confirm identity with date of birth and phone before check-in. Staging only — fictional records.</p>
  </section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {found&&<section className="panel"><h2>Search results</h2>{!found.length?<p className="muted">No patients match. Register a new patient from the check-in screen.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>Sex / age</th><th>Payment</th><th>Last visit</th><th></th></tr></thead><tbody>
   {found.map(r=><tr key={r.patientId}><td>{who(r)}</td><td>{(r.gender||"—").toLowerCase()}{r.ageYears!=null?" · "+r.ageYears+" yrs":""}</td><td>{(r.paymentType||"").replaceAll("_"," ").toLowerCase()}</td><td>{when(r.lastVisit,true)}</td>
    <td><a className="button secondary" href={clinical(r.hospitalNumber)}>Check in</a></td></tr>)}</tbody></table></div>}</section>}
  <section id="appointments" className="panel"><div className="actions" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>Appointments · today and next 7 days</h2><button className="secondary" disabled={busy||!staff} onClick={loadAppointments}>Refresh</button></div>
   {!appointments?<p className="muted">Loading…</p>:!appointments.length?<p className="muted">No open appointments in the next 7 days.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>When</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
   {appointments.map(r=><tr key={r.appointmentId}><td>{when(r.appointmentTime)}</td><td>{who(r)}</td><td>{r.doctor||"—"}</td><td>{r.reason}</td><td>{(r.status||"").toLowerCase()}</td>
    <td>{r.hospitalNumber&&<a className="button secondary" href={clinical(r.hospitalNumber)}>Check in</a>}</td></tr>)}</tbody></table></div>}
  </section>
 </Shell>;
}
