"use client";
import {useEffect,useState,useRef} from "react";
import {signOut} from "next-auth/react";
import {RoleNav} from "../../lib/staff-shell.js";
// Per-role worklists. Every button opens an existing department task with this row's record filled in.
const lab={op:"queue.lab",title:"Laboratory worklist",intro:"Paid requests waiting for specimen, result or verification. STAT and urgent requests first.",
 columns:[["test","Test"],["urgency","Urgency"],["orderedAt","Ordered","time"],["nextStep","Next step"]],
 actions:r=>r.nextStep==="Collect specimen"?[["lab.collect","Collect specimen"]]:r.nextStep==="Enter result"?[["template","Enter template result"],["lab.enter","Enter manual result"]]:r.nextStep==="Verify result"?[["lab.review","Review"],["lab.verify","Verify"]]:[]};
const ROLES={
 LAB_TECHNICIAN:lab,LAB_SCIENTIST:lab,
 PHARMACIST:{op:"queue.pharmacy",title:"Pharmacy worklist",intro:"Paid prescription lines waiting to be dispensed, oldest first. Check batches before dispensing.",
  columns:[["drugName","Drug"],["dose","Dose"],["frequency","Frequency"],["duration","Duration"],["route","Route"],["quantity","Qty"],["dispensedQty","Dispensed"],["prescribedAt","Prescribed","time"]],
  actions:()=>[["pharm.lots","Batches"],["pharm.dispense","Dispense"]]},
 NURSE:{op:"queue.ward",title:"Ward worklist",intro:"Patients awaiting a bed and current admissions on your assigned wards.",
  columns:[["ward","Ward"],["bedNo","Bed"],["diagnosis","Diagnosis"],["admittedAt","Admitted","time"],["status","Status","status"]],
  actions:r=>r.status==="PENDING_BED_ASSIGNMENT"?[["ward.beds","Free beds"],["ward.allocate","Allocate bed"]]:[["ward.vitals","Vitals"],["round.fluid","Fluid chart"],["mar.read","Medication chart"],["round.rounds","Ward rounds"],["move.summary","Summary"],["move.checkout","Check out"]]},
 CASHIER:{op:"queue.cash",title:"Cashier worklist",intro:"Unpaid self-pay bills for consultations, theatre and delivery, oldest first. Amounts are filled in from the balance — confirm the cash received before saving.",
  columns:[["billType","Bill"],["invoiceNo","Invoice"],["amount","Balance (₦)","money"],["issuedAt","Issued","time"]],
  actions:r=>r.billType==="Theatre"?[["tc.invoice","View"],["tc.settle","Receive payment"]]:r.billType==="Delivery"?[["delivery.read","View"],["delivery.settle","Receive payment"]]:[["bill.settle","Receive payment"]]},
};
const LINK=["investigationId","lineId","admissionId","wardId","bedId","invoiceId","encounterId","patientId","amount","hospitalNumber","firstName","lastName"];
function show(v,kind){if(v==null||v==="")return "—";if(kind==="time"){const d=new Date(String(v).replace(" ","T"));return isNaN(d)?String(v):d.toLocaleString("en-NG",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
 if(kind==="money"){const n=Number(v);return isNaN(n)?String(v):n.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});}
 if(kind==="status")return String(v).replaceAll("_"," ").toLowerCase();return String(v);}
export default function Worklist(){
 const [staff,setStaff]=useState(null),[rows,setRows]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[filter,setFilter]=useState("");
 const locked=useRef(false);const cfg=ROLES[staff?.staffRole];
 async function load(member){
  const c=ROLES[member.staffRole];if(!c||locked.current)return;locked.current=true;setBusy(true);setError("");
  try{
   const r=await fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":member.id},body:JSON.stringify({action:"DEPARTMENT",op:c.op,values:[],key:crypto.randomUUID()})});
   if(!r.ok)throw Error(({401:"Your session expired. Sign in again.",403:"Your role or assignment does not include this worklist."})[r.status]||"The worklist could not be loaded ("+r.status+").");
   setRows(await r.json());
  }catch(e){setError(e.message);setRows(null);}finally{locked.current=false;setBusy(false);}
 }
 useEffect(()=>{const h=new URLSearchParams(location.search).get("hospital");fetch("/api/cloud/hospitals",{cache:"no-store"}).then(async r=>{
  if(!r.ok)throw Error("Sign in again through your hospital workspace.");
  const member=(await r.json()).hospitals.find(x=>x.id===h&&x.status==="ACTIVE");
  if(!member)throw Error("Select an active hospital first.");
  setStaff(member);
  if(!ROLES[member.staffRole])throw Error(member.staffRole==="DOCTOR"?"Doctors use the My patients screen.":"No worklist for your role yet. Use Department tools.");
  await load(member);
 }).catch(e=>setError(e.message))},[]);
 const link=(row,op)=>op==="template"?"/laboratory?"+new URLSearchParams({hospital:staff.id,investigationId:row.investigationId}):"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(LINK.filter(k=>row[k]!=null).map(k=>[k,String(row[k])]))});
 const q=filter.trim().toLowerCase();
 const shown=(rows||[]).filter(r=>!q||Object.values(r).join(" ").toLowerCase().includes(q));
 return <><header><div><p>Zakatech EMR Cloud</p><h1>{cfg?.title||"My worklist"}</h1></div><div className="actions">
  {staff?.staffRole==="DOCTOR"&&<a className="button secondary" href={"/doctor?hospital="+encodeURIComponent(staff.id)}>My patients</a>}
  {staff&&<a className="button secondary" href={"/departments?hospital="+encodeURIComponent(staff.id)}>All tasks</a>}
  <a className="button secondary" href="/hospital">Change hospital</a>
  <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>Sign out</button></div></header>
 <RoleNav staff={staff}/><main className="shell">
  <section className="panel"><p className="eyebrow">{staff?(staff.staffRole||"").replaceAll("_"," ")+" · "+staff.name:"Worklist"}</p>
   {cfg&&<p className="muted">{cfg.intro} Up to 100 items. Staging only — fictional records.</p>}
   <div className="actions"><label style={{flex:1,margin:0}}>Find<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Patient name, hospital number or item"/></label>
   <button disabled={busy||!cfg} onClick={()=>load(staff)}>{busy?"Loading…":"Refresh"}</button></div>
  </section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {rows&&cfg&&<section className="panel">
   {!shown.length?<p className="muted">{rows.length?"Nothing matches your search.":"Nothing waiting right now."}</p>:
   <div className="scroll"><table><thead><tr><th>Patient</th>{cfg.columns.map(([k,l])=><th key={k}>{l}</th>)}<th>Action</th></tr></thead><tbody>
   {shown.map((r,i)=><tr key={i}>
    <td style={{minWidth:170}}><b>{r.firstName||r.lastName?(r.firstName||"")+" "+(r.lastName||""):"Name not available"}</b><br/><span className="muted">{r.hospitalNumber||""}</span></td>
    {cfg.columns.map(([k,,kind])=><td key={k}>{show(r[k],kind)}</td>)}
    <td><div className="actions" style={{gap:".4rem"}}>{cfg.actions(r).map(([op,name])=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={link(r,op)}>{name}</a>)}</div></td>
   </tr>)}</tbody></table></div>}
  </section>}
 </main></>;
}
