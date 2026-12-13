"use client";
import {useEffect,useState,useRef} from "react";
import {signOut} from "next-auth/react";
import {RoleNav} from "../../lib/staff-shell.js";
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
 const [staff,setStaff]=useState(null),[rows,setRows]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[filter,setFilter]=useState("");
 const locked=useRef(false);
 async function load(member){
  if(locked.current)return;locked.current=true;setBusy(true);setError("");
  try{
   const r=await fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":member.id},body:JSON.stringify({action:"DEPARTMENT",op:"worklist",values:[],key:crypto.randomUUID()})});
   if(!r.ok)throw Error(({401:"Your session expired. Sign in again.",403:"Only doctors can open this list."})[r.status]||"The worklist could not be loaded ("+r.status+").");
   setRows(await r.json());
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
 return <><header><div><p>Zakatech EMR Cloud</p><h1>My patients</h1></div><div className="actions">
  {staff&&<a className="button secondary" href={"/clinical?hospital="+encodeURIComponent(staff.id)}>Consultation queue</a>}
  {staff&&<a className="button secondary" href={"/maternity?hospital="+encodeURIComponent(staff.id)}>Maternity</a>}{staff&&<a className="button secondary" href={"/theatre?hospital="+encodeURIComponent(staff.id)}>Theatre</a>}{staff&&<a className="button secondary" href={"/departments?hospital="+encodeURIComponent(staff.id)}>All tasks</a>}
  <a className="button secondary" href="/hospital">Change hospital</a>
  <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>Sign out</button></div></header>
 <RoleNav staff={staff}/><main className="shell">
  <section className="panel"><p className="eyebrow">{staff?.name||"Doctor"}</p><h2>Open outpatient encounters</h2>
   <p className="muted">Patients you have started seeing and not yet completed, newest first (up to 100). Start new patients from the consultation queue. Staging only — fictional records.</p>
   <div className="actions"><label style={{flex:1,margin:0}}>Find patient<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Name or hospital number"/></label>
   <button disabled={busy||!staff} onClick={()=>load(staff)}>{busy?"Loading…":"Refresh"}</button></div>
  </section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {rows&&<section className="panel">
   {!shown.length?<p className="muted">{rows.length?"No patient matches your search.":"No open encounters. Start a patient from the consultation queue."}</p>:
   <div className="scroll"><table><thead><tr><th>Queue</th><th>Patient</th><th>Seen</th><th>Status</th><th>Next step</th></tr></thead><tbody>
   {shown.map(r=><tr key={r.encounterId}>
    <td>{r.queueNumber??"—"}</td>
    <td style={{minWidth:180}}><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}{r.gender?" · "+r.gender.toLowerCase():""}{r.ageYears!=null?" · "+r.ageYears+" yrs":""}</span></td>
    <td>{when(r.visitTime)}</td>
    <td>{STATUS[r.encounterStatus]||r.encounterStatus}<br/><span className="muted">{(r.visitStatus||"").replaceAll("_"," ").toLowerCase()}</span></td>
    <td><div className="actions" style={{gap:".4rem"}}>{TASKS.map(([op,name])=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={link(r,op)}>{name}</a>)}<a className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={"/documents?"+new URLSearchParams({hospital:staff.id,new:"report",patientId:r.patientId})}>Medical report</a><a className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={"/messages?"+new URLSearchParams({hospital:staff.id,patientId:r.patientId})}>WhatsApp</a></div></td>
   </tr>)}</tbody></table></div>}
  </section>}
 </main></>;
}
