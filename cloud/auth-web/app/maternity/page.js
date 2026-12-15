"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,useSidebarSection,when} from "../../lib/staff-shell.js";
import {Partograph} from "../../lib/partograph.js";
const name=r=>(r.firstName||r.motherFirstName||"")+" "+(r.lastName||r.motherLastName||"");
export default function Maternity(){
 const [staff,error,setError]=useStaff(["DOCTOR","NURSE"]);
 const [run,busy]=useTask(staff);
 const [board,setBoard]=useState(null),[labour,setLabour]=useState(null),[sel,setSel]=useState(null);
 const doc=staff?.staffRole==="DOCTOR";
 const go=(op,row)=>"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(Object.entries(row).filter(([k,v])=>v!=null&&["bookingId","labourId","admissionId","outcomeId","patientId","hospitalNumber","firstName","lastName"].includes(k)).map(([k,v])=>[k,String(v)]))});
 async function load(){setError("");try{setBoard(await run("board.maternity"));}catch(e){setError(e.message);}}
 async function open(row){setSel(row);setLabour(null);setError("");try{setLabour(await run("labour.read",[row.labourId]));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 useEffect(()=>{if(!board||!staff)return;const id=new URLSearchParams(location.search).get("labourId");const row=id&&board.labour.find(r=>r.labourId===id);if(row)open(row);},[board]);
 const btn=(op,label,row)=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={go(op,row)}>{label}</a>;
 const latest=labour?.observations?.at(-1);
 useSidebarSection(Boolean(board));
 return <Shell title="Maternity" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Maternity"}</p><p className="muted">Your antenatal bookings, labour on your wards or under your care, and babies born in the last 14 days. Staging only — fictional records.</p>
   <button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {board&&<section id="labour" className="panel sidebar-target"><h2>Labour Ward</h2>{!board.labour.length?<p className="muted">No active labour.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Mother</th><th>Parity</th><th>Fetuses</th><th>Active labour</th><th>Last cervix</th><th>Last observation</th><th>Status</th><th></th></tr></thead><tbody>
   {board.labour.map(r=><tr key={r.labourId} style={sel?.labourId===r.labourId?{background:"#eef6f7"}:{}}><td><b>{name(r)}</b><br/><span className="muted">{r.hospitalNumber}</span></td><td>{r.parity}</td><td>{r.fetuses}</td><td>{when(r.activeLabourAt)}</td><td>{r.lastDilatationCm!=null?r.lastDilatationCm+" cm":"—"}</td><td>{when(r.lastObservationAt)}</td><td>{(r.status||"").toLowerCase()}</td>
    <td><div className="actions" style={{gap:".4rem"}}><button className="secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} onClick={()=>open(r)}>Partograph</button>{r.status==="ACTIVE"&&btn("labour.observe","Record observation",r)}</div></td></tr>)}</tbody></table></div>}</section>}
  {sel&&<section className="panel"><h2>Partograph · {name(sel)}</h2>
   {!labour?<p className="muted">Loading…</p>:<>
    <Partograph record={labour.record} observations={labour.observations}/>
    {latest&&<p className="muted">Latest: {when(latest.observationTime)} · stage {latest.stage||"—"} · amniotic fluid {latest.amnioticFluid||"—"} · moulding {latest.moulding||"—"} · urine protein {latest.urineProtein||"—"}</p>}
    <div className="actions">{sel.status==="ACTIVE"&&btn("labour.observe","Record observation",sel)}{btn("lcg.read","Labour care guide alerts",sel)}{doc&&sel.status==="ACTIVE"&&btn("labour.deliver","Record delivery",sel)}{doc&&btn("post.mother","Postnatal check (mother)",sel)}{doc&&btn("delivery.issue","Issue delivery bill",sel)}</div>
    {labour.deliveries?.length>0&&<><h3>Deliveries</h3><div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Baby</th><th>Time</th><th>Mode</th><th>Outcome</th><th>Weight (g)</th><th>Apgar 1/5</th><th>Blood loss (mL)</th></tr></thead><tbody>
    {labour.deliveries.map(d=><tr key={d.id}><td>{d.cloud_baby_number}</td><td>{when(d.deliveryDatetime)}</td><td>{d.modeOfDelivery}</td><td>{d.babyOutcome}</td><td>{d.babyBirthWeightG??"—"}</td><td>{d.babyApgar1Min??"—"}/{d.babyApgar5Min??"—"}</td><td>{d.bloodLossMl??"—"}</td></tr>)}</tbody></table></div></>}</>}
  </section>}
  {board&&<section className="panel"><h2>Babies · last 14 days</h2>{!board.babies.length?<p className="muted">No recent deliveries.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Mother</th><th>Baby</th><th>Born</th><th>Outcome</th><th>Sex</th><th>Weight (g)</th><th>Registered</th><th></th></tr></thead><tbody>
   {board.babies.map(r=><tr key={r.outcomeId}><td><b>{name(r)}</b><br/><span className="muted">{r.hospitalNumber}</span></td><td>{r.babyNumber}</td><td>{when(r.deliveredAt)}</td><td>{r.babyOutcome}</td><td>{r.babySex||"—"}</td><td>{r.birthWeightG||"—"}</td><td>{r.registered?"Yes":"No"}</td>
    <td><div className="actions" style={{gap:".4rem"}}>{btn("newborn.record","Newborn obs",r)}{btn("newborn.read","Obs chart",r)}{doc&&!r.registered&&r.babyOutcome==="LIVE_BIRTH"&&btn("post.newborn","Register baby",r)}{doc&&btn("scbu.request","Request SCBU",r)}</div></td></tr>)}</tbody></table></div>}</section>}
  {board&&doc&&<section id="antenatal" className="panel sidebar-target"><h2>Antenatal bookings</h2>{!board.antenatal.length?<p className="muted">No open bookings under your care. Book from a consultation with "Book ANC".</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>ANC no.</th><th>G/P</th><th>Gestation</th><th>EDD</th><th></th></tr></thead><tbody>
   {board.antenatal.map(r=><tr key={r.bookingId}><td><b>{name(r)}</b><br/><span className="muted">{r.hospitalNumber}</span></td><td>{r.ancNumber}</td><td>G{r.gravida}P{r.para}</td><td>{r.gestationWeeks!=null?r.gestationWeeks+" wks":"—"}</td><td>{when(r.edd,true)}</td>
    <td><div className="actions" style={{gap:".4rem"}}>{btn("anc.read","Booking",r)}{btn("assessment.record","Initial assessment",r)}{btn("extra.fetuses","Fetal presentation",r)}{btn("extra.pelvic","Pelvic assessment",r)}{btn("labour.start","Start labour",r)}</div></td></tr>)}</tbody></table></div>}</section>}
 </Shell>;
}
