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
 async function load(range={from,to}){
  setError("");
  try{setReport({...range,rows:await call("report",range)});}catch(err){setError(err.message);}
 }
 useEffect(()=>{if(staff)load();},[staff]);
 const group=MEASURES.find(item=>item.name===active);
 const rows=(report?.rows||[]).filter(row=>group.roles.includes(row.role));
 const [primary,title]=group.columns[0];
 const total=rows.reduce((sum,row)=>sum+(row.metrics[primary]||0),0);
 const monthStart=localDate().slice(0,7)+"-01";
 const previousEnd=new Date(Date.parse(monthStart)-86400000).toISOString().slice(0,10);
 const presets=[
  ["This Month",monthStart,localDate()],
  ["Last Month",previousEnd.slice(0,7)+"-01",previousEnd],
 ];
 function applyPreset(start,end){setFrom(start);setTo(end);load({from:start,to:end});}
 return <Shell title="Staff Performance" subtitle="Cadre-specific KPIs per staff member" staff={staff}>
  <section className="glass emr-section-body"><form onSubmit={event=>{event.preventDefault();load();}}>
   <div className="grid">
    <label>From<input type="date" value={from} max={to} required onChange={e=>setFrom(e.target.value)}/></label>
    <label>To<input type="date" value={to} min={from} max={localDate()} required onChange={e=>setTo(e.target.value)}/></label>
   </div>
   <div className="actions">
    <button className="btn btn-primary" disabled={!staff||busy}>{busy?"Loading…":"Apply dates"}</button>
    {presets.map(([name,start,end])=><button key={name} type="button" className="btn btn-secondary btn-sm" disabled={!staff||busy} onClick={()=>applyPreset(start,end)}>{name}</button>)}
   </div>
  </form></section>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {report&&<section className="glass emr-section-body animate-fade-up">
   <nav className="actions" aria-label="Staff cadres">
    {MEASURES.map(item=><button key={item.name} className={"btn "+(active===item.name?"btn-primary":"btn-secondary")} aria-pressed={active===item.name} onClick={()=>setActive(item.name)}>{item.name}</button>)}
   </nav>
   <div className="grid" style={{margin:"16px 0"}}>
    <div className="glass stat-card"><span className="section-subtitle">Staff in {group.name}</span><div className="section-title">{rows.length}</div></div>
    <div className="glass stat-card"><span className="section-subtitle">{title}</span><div className="section-title">{total}</div></div>
   </div>
   <h2 className="section-title">{group.name}</h2>
   <p className="section-subtitle">{report.from} to {report.to} · recorded Cloud activity</p>
   <div className="table-scroll-container"><table className="emr-table">
    <thead><tr><th>Name</th>{group.columns.map(([key,title])=><th key={key} style={{textAlign:"right"}}>{title}</th>)}</tr></thead>
    <tbody>{rows.map(row=><tr key={row.staffId}><td>{row.firstName} {row.lastName}{!row.active&&" (Inactive)"}</td>
     {group.columns.map(([key])=><td key={key} style={{textAlign:"right"}}>{row.metrics[key]??0}</td>)}
    </tr>)}
    {!rows.length&&<tr><td colSpan={group.columns.length+1}>No staff in this cadre for the selected period.</td></tr>}</tbody>
   </table></div>
  </section>}
 </Shell>;
}
