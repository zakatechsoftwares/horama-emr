"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,when} from "../../lib/staff-shell.js";
const ACTIONS=[["round.round","Record ward round"],["round.rounds","Round history"],["ward.readVitals","Vitals"],["round.fluids","Fluid chart"],["mar.read","Medication chart"],["move.summary","Summary"],["move.requestMove","Transfer"],["reconcile.request","Discharge (with medicines)"],["move.requestDischarge","Discharge"]];
export default function Rounds(){
 const [staff,error,setError]=useStaff(["DOCTOR"]);
 const [run,busy]=useTask(staff);const [rows,setRows]=useState(null);
 async function load(){setError("");try{const id=new URLSearchParams(location.search).get("admissionId");const result=await run("ward.mine");setRows(id?result.filter(row=>row.admissionId===id):result);}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 const go=(op,r)=>"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(["admissionId","patientId","encounterId","hospitalNumber","firstName","lastName"].filter(k=>r[k]!=null).map(k=>[k,String(r[k])]))});
 const wards=rows?[...new Set(rows.map(r=>r.ward||"Awaiting bed"))]:[];
 return <Shell title="Ward rounds" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Doctor"}</p><p className="muted">Patients you admitted who are still on the ward or awaiting a bed. To prescribe for inpatients, record the ward round first, then use “Inpatient prescribing” with the round. Staging only — fictional records.</p>
   <button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {rows&&!rows.length&&<section className="panel"><p className="muted">No current inpatients under your care.</p></section>}
  {wards.map(w=><section key={w} className="panel"><h2>{w}</h2><div className="scroll"><table><thead><tr><th>Bed</th><th>Patient</th><th>Diagnosis</th><th>Admitted</th><th></th></tr></thead><tbody>
   {rows.filter(r=>(r.ward||"Awaiting bed")===w).map(r=><tr key={r.admissionId}><td>{r.bedNo||"—"}</td><td style={{minWidth:170}}><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}</span></td><td>{r.diagnosis||"—"}</td><td>{when(r.admittedAt,true)}<br/><span className="muted">day {Number(r.daysAdmitted)+1}</span></td>
    <td><div className="actions" style={{gap:".4rem"}}>{(r.status==="ACTIVE"?ACTIONS:ACTIONS.slice(1,2)).map(([op,l])=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={go(op,r)}>{l}</a>)}</div></td></tr>)}
   </tbody></table></div></section>)}
 </Shell>;
}
