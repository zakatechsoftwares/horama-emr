"use client";
import {useEffect,useState} from "react";
import {Shell,useStaff,useModule} from "../../lib/staff-shell.js";

const ROLES=["ADMIN","PROPRIETOR","ACCOUNTANT"];
const MEASURES=[
 {name:"Doctors",roles:["DOCTOR"],columns:[
  ["CONSULTATION_SUBMITTED","Encounters submitted"],["INVESTIGATION_DRAFT_ORDERED","Investigations ordered"],["PRESCRIPTION_DRAFT_ORDERED","Prescriptions"]]},
 {name:"Nurses",roles:["NURSE"],columns:[["TRIAGE_RECORDED","Vitals recorded"],["MAR_DOSE_RECORDED","Medication administration entries"]]},
 {name:"Lab Staff",roles:["LAB_SCIENTIST","LAB_TECHNICIAN"],columns:[["LAB_RESULT_ENTERED","Results entered"],["LAB_RESULT_VERIFIED","Results verified"]]},
 {name:"Pharmacists",roles:["PHARMACIST"],columns:[["PRESCRIPTION_DISPENSED","Dispenses"]]},
 {name:"Cashiers",roles:["CASHIER"],columns:[["CONSULTATION_PAYMENT_RECORDED","Consultation payments"],["THEATRE_PAYMENT_RECORDED","Theatre payments"]]},
 {name:"Records Clerks",roles:["RECEPTIONIST"],columns:[["PATIENT_REGISTERED","Registrations"]]},
];
function localDate(offset=0){
 const now=new Date(Date.now()+offset*86400000);
 return now.toLocaleDateString("en-CA",{timeZone:"Africa/Lagos"});
}

export default function StaffPerformance(){
 const [staff,error,setError]=useStaff(ROLES);
 const [call,busy]=useModule(staff,"performance.call");
 const [from,setFrom]=useState(()=>localDate(-29)),[to,setTo]=useState(()=>localDate());
 const [active,setActive]=useState(MEASURES[0].name);
 const [report,setReport]=useState(null);
 async function load(){
  setError("");
  try{setReport({from,to,rows:await call("report",{from,to})});}catch(err){setError(err.message);}
 }
 useEffect(()=>{if(staff)load();},[staff]);
 const group=MEASURES.find(item=>item.name===active);
 const rows=(report?.rows||[]).filter(row=>group.roles.includes(row.role));
 return <Shell title="Staff Performance" subtitle="Cadre-specific activity per staff member" staff={staff}>
  <section className="panel"><form onSubmit={event=>{event.preventDefault();load();}}>
   <div className="grid">
    <label>From<input type="date" value={from} max={to} required onChange={e=>setFrom(e.target.value)}/></label>
    <label>To<input type="date" value={to} min={from} max={localDate()} required onChange={e=>setTo(e.target.value)}/></label>
   </div>
   <button className="btn btn-primary" disabled={!staff||busy}>{busy?"Loading…":"Apply dates"}</button>
  </form></section>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {report&&<section className="glass emr-section-body animate-fade-up">
   <nav className="actions" aria-label="Staff cadres">
    {MEASURES.map(item=><button key={item.name} className={"btn "+(active===item.name?"btn-primary":"btn-secondary")} aria-pressed={active===item.name} onClick={()=>setActive(item.name)}>{item.name}</button>)}
   </nav>
   <h2 className="section-title">{group.name}</h2>
   <p className="section-subtitle">{report.from} to {report.to} · recorded Cloud activity</p>
   <div className="table-scroll-container"><table className="emr-table">
    <thead><tr><th>Staff member</th>{group.columns.map(([key,title])=><th key={key}>{title}</th>)}</tr></thead>
    <tbody>{rows.map(row=><tr key={row.staffId}><td>{row.firstName} {row.lastName}{!row.active&&" (Inactive)"}</td>
     {group.columns.map(([key])=><td key={key}>{row.metrics[key]??0}</td>)}
    </tr>)}
    {!rows.length&&<tr><td colSpan={group.columns.length+1}>No staff in this cadre for the selected period.</td></tr>}</tbody>
   </table></div>
  </section>}
 </Shell>;
}
