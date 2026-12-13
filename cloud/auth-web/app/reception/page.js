"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,when} from "../../lib/staff-shell.js";
export default function Reception(){
 const [staff,error,setError]=useStaff(["RECEPTIONIST","ADMIN","PROPRIETOR"]);
 const [run,busy]=useTask(staff);
 const [query,setQuery]=useState(""),[found,setFound]=useState(null),[appointments,setAppointments]=useState(null);
 const clinical=number=>"/clinical?"+new URLSearchParams({hospital:staff.id,...(number?{number}:{})});
 async function loadAppointments(){try{setAppointments(await run("front.appointments"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)loadAppointments();},[staff]);
 async function search(e){e.preventDefault();setError("");try{setFound(await run("front.search",[query.trim()]));}catch(err){setError(err.message);setFound(null);}}
 const who=r=><><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}{r.phone?" · "+r.phone:""}</span></>;
 return <Shell title="Reception" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?staff.name:"Front desk"}</p>
   <div className="actions">{staff&&<a className="button" href={clinical()}>Register or check in</a>}</div>
   <form onSubmit={search} style={{marginTop:12}}><label>Find patient<input type="search" required minLength={2} maxLength={80} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Part of the name, hospital number or phone"/></label>
   <button disabled={busy||!staff}>{busy?"Searching…":"Search"}</button></form>
   <p className="muted">Up to 25 matches. Confirm identity with date of birth and phone before check-in. Staging only — fictional records.</p>
  </section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {found&&<section className="panel"><h2>Search results</h2>{!found.length?<p className="muted">No patients match. Register a new patient from the check-in screen.</p>:
   <div className="scroll"><table><thead><tr><th>Patient</th><th>Sex / age</th><th>Payment</th><th>Last visit</th><th></th></tr></thead><tbody>
   {found.map(r=><tr key={r.patientId}><td>{who(r)}</td><td>{(r.gender||"—").toLowerCase()}{r.ageYears!=null?" · "+r.ageYears+" yrs":""}</td><td>{(r.paymentType||"").replaceAll("_"," ").toLowerCase()}</td><td>{when(r.lastVisit,true)}</td>
    <td><a className="button secondary" href={clinical(r.hospitalNumber)}>Check in</a></td></tr>)}</tbody></table></div>}</section>}
  <section className="panel"><div className="actions" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>Appointments · today and next 7 days</h2><button className="secondary" disabled={busy||!staff} onClick={loadAppointments}>Refresh</button></div>
   {!appointments?<p className="muted">Loading…</p>:!appointments.length?<p className="muted">No open appointments in the next 7 days.</p>:
   <div className="scroll"><table><thead><tr><th>When</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
   {appointments.map(r=><tr key={r.appointmentId}><td>{when(r.appointmentTime)}</td><td>{who(r)}</td><td>{r.doctor||"—"}</td><td>{r.reason}</td><td>{(r.status||"").toLowerCase()}</td>
    <td>{r.hospitalNumber&&<a className="button secondary" href={clinical(r.hospitalNumber)}>Check in</a>}</td></tr>)}</tbody></table></div>}
  </section>
 </Shell>;
}
