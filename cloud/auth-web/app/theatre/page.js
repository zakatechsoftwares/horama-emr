"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,when} from "../../lib/staff-shell.js";
// Stages follow the order the Cloud theatre services enforce. Each opens the existing task with the case filled in.
const STAGES=[
 ["Before the day",[["theatre.preop","Pre-op assessment","D"],["consent.draft","Draft consent","D"],["consent.decide","Record consent decision","D"],["consent.read","View consent","DN"]]],
 ["Sign in (before anaesthesia)",[["checks.review","Checklist review","D"],["checks.signIn","Sign in","D"],["native.observe","Pre-op vitals","DN"]]],
 ["Anaesthesia and time out",[["ana.start","Start anaesthesia","D"],["ana.timeOut","Time out","DN"],["log.observe","Anaesthetic observation","D"],["log.event","Drug / event","D"],["log.read","Anaesthetic log","DN"]]],
 ["Operation and sign out",[["operation.outcome","Operation note","D"],["operation.read","View operation note","DN"],["operation.signOut","Sign out","DN"]]],
 ["Recovery and handover",[["tc.end","End anaesthesia","DN"],["tc.counts","Count reconciliation","DN"],["tc.plan","Post-op plan","DN"],["tc.medication","Post-op medication","DN"],["tc.hand","Handover to ward","DN"],["tc.readRecovery","Recovery record","DN"]]],
 ["Close and bill",[["tc.complete","Complete case","D"],["tc.issue","Issue theatre bill","D"]]],
];
const STATUS={SCHEDULED:"Scheduled",READY:"Ready",CHECKED_IN:"Checked in",IN_PROGRESS:"In theatre",RECOVERY:"Recovery",COMPLETED:"Completed"};
export default function Theatre(){
 const [staff,error,setError]=useStaff(["DOCTOR","NURSE"]);
 const [run,busy]=useTask(staff);
 const [list,setList]=useState(null),[sel,setSel]=useState(null),[detail,setDetail]=useState(null);
 const role=staff?.staffRole==="DOCTOR"?"D":"N";
 async function load(){setError("");try{setList(await run("board.theatre"));}catch(e){setError(e.message);}}
 async function open(row){setSel(row);setDetail(null);try{setDetail(await run("theatre.read",[row.caseId]));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 const go=(op,row)=>"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(["caseId","encounterId","patientId","admissionId","hospitalNumber","firstName","lastName"].filter(k=>row[k]!=null).map(k=>[k,String(row[k])]))});
 return <Shell title="Theatre" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Theatre"}</p><p className="muted">Cases where you are on the theatre team (or on the receiving ward), from the last 14 days onward. Book new cases from a consultation with "Book theatre". Staging only — fictional records.</p>
   <button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {list&&<section className="panel"><h2>Theatre list</h2>{!list.length?<p className="muted">No cases.</p>:
   <div className="scroll"><table><thead><tr><th>When</th><th>Patient</th><th>Procedure</th><th>Priority</th><th>Surgeon</th><th>My role</th><th>Status</th><th></th></tr></thead><tbody>
   {list.map(r=><tr key={r.caseId} style={sel?.caseId===r.caseId?{background:"#eef6f7"}:{}}><td>{when(r.scheduledStart)}</td><td><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}</span></td><td>{r.procedure}</td><td>{r.priority}</td><td>{r.surgeon||"—"}</td><td>{r.myRole}</td><td>{STATUS[r.status]||r.status}</td>
    <td><button className="secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} onClick={()=>open(r)}>Open case</button></td></tr>)}</tbody></table></div>}</section>}
  {sel&&<section className="panel"><h2>{sel.procedure} · {sel.firstName} {sel.lastName}</h2>
   <p className="muted">{STATUS[sel.status]||sel.status} · {when(sel.scheduledStart)} · {sel.priority}{detail?.preoperativeAssessment?" · ASA "+(detail.preoperativeAssessment.asaGrade||"recorded"):" · pre-op assessment not yet recorded"}</p>
   <p className="notice">Each step is checked by the server: a step that is not yet due, or not permitted for your role on this case, is refused without changing the record.</p>
   {STAGES.map(([title,steps])=>{const mine=steps.filter(([, ,who])=>who.includes(role));if(!mine.length)return null;
    return <div key={title}><h3>{title}</h3><div className="actions" style={{gap:".4rem"}}>{mine.map(([op,label])=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={go(op,sel)}>{label}</a>)}</div></div>})}
  </section>}
 </Shell>;
}
