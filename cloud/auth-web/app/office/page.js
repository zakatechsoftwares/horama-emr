"use client";
import {useEffect,useState} from "react";
import {useStaff,useModule,Shell,when} from "../../lib/staff-shell.js";
const SHIFTS=["MORNING","AFTERNOON","NIGHT","DAY","ON_CALL","OFF","LEAVE"];
const iso=d=>d.toISOString().slice(0,10);
const lc=s=>String(s||"").replaceAll("_"," ").toLowerCase();
export default function Office(){
 const [staff,error,setError]=useStaff(null);
 const [call,busy]=useModule(staff,"office.call");
 const [week,setWeek]=useState(null),[from,setFrom]=useState(null),[mine,setMine]=useState(null),[notes,setNotes]=useState(null),[msg,setMsg]=useState(""),[cell,setCell]=useState(null),[dept,setDept]=useState("");
 async function load(f=from){setError("");try{const w=await call("roster.week",f?{from:f}:{});setWeek(w);setFrom(w.from);setMine(await call("roster.mine"));setNotes(await call("handover.list"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load(null);},[staff]);
 const ready=Boolean(notes);
 useEffect(()=>{
  if(ready&&new URLSearchParams(location.search).get("section")==="handovers")document.getElementById("handovers")?.scrollIntoView();
 },[ready]);
 const days=week?Array.from({length:7},(_,i)=>{const d=new Date(week.from+"T12:00:00");d.setDate(d.getDate()+i);return iso(d);}):[];
 const shift=(sid,day)=>week.shifts.find(s=>s.staffId===sid&&s.date===day);
 const move=n=>{const d=new Date(week.from+"T12:00:00");d.setDate(d.getDate()+7*n);load(iso(d));};
 async function write(task,data,confirmText){if(confirmText&&!window.confirm(confirmText))return;setError("");setMsg("");try{await call(task,data,true);setMsg("Saved.");setCell(null);await load(from);}catch(e){setError(e.message);}}
 const depts=week?[...new Set(week.shifts.map(s=>s.department))]:[];
 return <Shell title="Roster and handover" staff={staff}>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel no-print">{msg}</p>}
  {mine&&<section className="panel"><h2>My shifts · next 4 weeks</h2>{!mine.length?<p className="muted">No shifts rostered for you yet.</p>:<div className="actions">{mine.map(s=><div key={s.date} className="metric"><b>{when(s.date,true)}</b><br/>{lc(s.shift)}{s.shiftHours?" · "+s.shiftHours:""}<br/><span className="muted">{s.department}</span></div>)}</div>}</section>}
  {week&&<section className="panel"><div className="actions" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>Duty roster · {when(week.from,true)} – {when(week.to,true)}</h2><div className="actions no-print"><button className="secondary" onClick={()=>move(-1)} disabled={busy}>← Previous</button><button className="secondary" onClick={()=>load(null)} disabled={busy}>This week</button><button className="secondary" onClick={()=>move(1)} disabled={busy}>Next →</button><button className="secondary" onClick={()=>window.print()}>Print</button></div></div>
   {week.canEdit&&<p className="muted no-print">Click a cell to set or clear a shift.</p>}
   <div className="scroll"><table><thead><tr><th>Staff</th>{days.map(d=><th key={d}>{new Date(d+"T12:00:00").toLocaleDateString("en-NG",{weekday:"short",day:"numeric",month:"short"})}</th>)}</tr></thead><tbody>
   {week.staff.map(s=><tr key={s.staffId}><td style={{minWidth:150}}><b>{s.firstName} {s.lastName}</b><br/><span className="muted">{lc(s.role)}</span></td>{days.map(d=>{const x=shift(s.staffId,d);return <td key={d} onClick={()=>week.canEdit&&setCell({staff:s,day:d,entry:x})} style={{cursor:week.canEdit?"pointer":"default",background:x?(x.shift==="OFF"||x.shift==="LEAVE"?"#f4f4f4":"#eef6f7"):"",minWidth:90}}>{x?<>{lc(x.shift)}<br/><span className="muted">{x.department}</span></>:week.canEdit?<span className="muted">+</span>:""}</td>})}</tr>)}</tbody></table></div></section>}
  {cell&&<section className="panel no-print"><h2>{cell.staff.firstName} {cell.staff.lastName} · {when(cell.day,true)}</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));write("roster.set",{staffId:cell.staff.staffId,date:cell.day,...v});}}><div className="grid">
    <label>Shift<select name="shift" defaultValue={cell.entry?.shift||"MORNING"}>{SHIFTS.map(x=><option key={x} value={x}>{lc(x)}</option>)}</select></label><label>Department<input name="department" required minLength={2} maxLength={100} defaultValue={cell.entry?.department||""} list="depts"/></label>
    <label>Hours (optional)<input name="shiftHours" maxLength={40} defaultValue={cell.entry?.shiftHours||""} placeholder="08:00–14:00"/></label><label>Remarks (optional)<input name="remarks" maxLength={500} defaultValue={cell.entry?.remarks||""}/></label></div>
    <datalist id="depts">{depts.map(x=><option key={x} value={x}/>)}</datalist>
    <div className="actions"><button disabled={busy}>Save shift</button>{cell.entry&&<button type="button" className="secondary" disabled={busy} onClick={()=>write("roster.clear",{rosterId:cell.entry.rosterId},"Clear this shift?")}>Clear</button>}<button type="button" className="secondary" onClick={()=>setCell(null)}>Cancel</button></div></form></section>}
  <section id="handovers" className="panel no-print" style={{scrollMarginTop:"calc(var(--header-height) + 16px)"}}><h2>Shift handover</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));write("handover.submit",v,"Submit this handover for "+v.department+"?").then(()=>e.target.reset());}}><div className="grid">
    <label>Shift ending<select name="shift" defaultValue="MORNING">{SHIFTS.slice(0,5).map(x=><option key={x} value={x}>{lc(x)}</option>)}</select></label><label>Department<input name="department" required minLength={2} maxLength={100} list="depts"/></label></div>
    <label>Handover notes (patients to watch, pending tasks, equipment)<textarea name="notes" required minLength={5} maxLength={12000} rows={5}/></label><button disabled={busy||!staff}>Submit handover</button></form>
   <label>Filter by department<input value={dept} onChange={e=>setDept(e.target.value)} list="depts"/></label>
   {!notes?<p className="muted">Loading…</p>:!notes.length?<p className="muted">No handovers in the last 7 days.</p>:notes.filter(n=>!dept||n.department.toLowerCase().includes(dept.toLowerCase())).map(n=><article key={n.handoverId} className="metric" style={{marginTop:10}}>
    <p style={{margin:0}}><b>{n.department}</b> · {lc(n.shift)} shift · {when(n.createdAt)} · by {n.submittedBy}</p><p style={{whiteSpace:"pre-wrap"}}>{n.notes}</p>
    {n.takenOverBy?<p className="muted">Taken over by {n.takenOverBy} · {when(n.updatedAt)}{n.takeOverNotes?" — "+n.takeOverNotes:""}</p>:n.mine?<p className="muted">Waiting for the next shift to take over.</p>:
     <button className="secondary" disabled={busy} onClick={()=>{const t=window.prompt("Take over this handover. Notes (optional):","");if(t!==null)write("handover.takeover",{handoverId:n.handoverId,notes:t});}}>Take over</button>}</article>)}
  </section>
 </Shell>;
}
