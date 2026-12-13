"use client";
import {useEffect,useState} from "react";
import {useStaff,useModule,Shell,when} from "../../lib/staff-shell.js";
const KINDS=[["RESULT_READY","Result ready"],["DOCUMENT_READY","Document ready"],["PAYMENT_RECEIPT","Payment received"],["GENERAL","General"]];
const STATUS={QUEUED:"Queued",SENT:"Sent",FAILED:"Failed",NOT_SENT_STAGING:"Not sent (sending is off)",CANCELLED:"Cancelled"};
export default function Messages(){
 const [staff,error,setError]=useStaff(["ADMIN","PROPRIETOR","RECEPTIONIST","DOCTOR","CASHIER"]);
 const [call,busy]=useModule(staff,"messages.call");
 const role=staff?.staffRole,admin=["ADMIN","PROPRIETOR"].includes(role),desk=admin||role==="RECEPTIONIST";
 const [cfg,setCfg]=useState(null),[box,setBox]=useState(null),[msg,setMsg]=useState("");
 const pid=typeof location!=="undefined"?new URLSearchParams(location.search).get("patientId")||"":"";
 async function load(){setError("");try{if(admin)setCfg(await call("settings.read"));setBox(await call("outbox"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 async function act(task,data,text,done){if(text&&!window.confirm(text))return;setError("");setMsg("");try{const r=await call(task,data,true);setMsg(done?done(r):"Done.");await load();}catch(e){setError(e.message);}}
 return <Shell title="WhatsApp messages" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Hospital"}</p><p className="muted">Text messages to the phone number in the patient's record, sent from the hospital's own WhatsApp Business number. Messages are only sent when sending is switched on for this environment and the hospital; otherwise they are recorded as not sent. Staging only — sending is off.</p></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel">{msg}</p>}
  <section className="panel"><h2>Send a message</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));act("queue",{patientId:v.patientId,kind:v.kind,body:v.body},"Send this WhatsApp message to the patient's recorded phone number?",r=>"Message to "+r.to+": "+(STATUS[r.status]||r.status)+".").then(()=>e.target.reset());}}>
    <div className="grid"><label>Patient ID<input name="patientId" required defaultValue={pid} placeholder="From the patient's record"/></label><label>Type<select name="kind" defaultValue="GENERAL">{KINDS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
    <label>Message (no clinical details — ask the patient to come in or call)<textarea name="body" required minLength={2} maxLength={1000} rows={3}/></label><button disabled={busy||!staff}>Send</button></form></section>
  {desk&&<section className="panel"><h2>Appointment reminders</h2><p className="muted">Queues one reminder for each appointment tomorrow whose patient has a phone number. Running it twice does not send twice.</p>
   <button disabled={busy} onClick={()=>act("reminders.queue",{},"Queue WhatsApp reminders for tomorrow's appointments?",r=>r.queued+" reminder(s) queued for "+when(r.date,true)+".")}>Queue tomorrow's reminders</button></section>}
  {admin&&cfg&&<section className="panel"><h2>WhatsApp Business settings</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));act("settings.save",{phoneNumberId:v.phoneNumberId,businessNumber:v.businessNumber||null,enabled:v.enabled==="yes",...(v.token?{token:v.token}:{})},"Save WhatsApp settings?");}}>
    <div className="grid"><label>Phone number ID (from Meta)<input name="phoneNumberId" required pattern="[0-9]{5,30}" defaultValue={cfg.phoneNumberId||""}/></label><label>Business phone number<input name="businessNumber" defaultValue={cfg.businessNumber||""} placeholder="0806…"/></label>
    <label>Access token {cfg.tokenStored?"(stored — leave blank to keep)":""}<input name="token" type="password" autoComplete="off" minLength={20} maxLength={1000} required={!cfg.tokenStored}/></label>
    <label>Sending<select name="enabled" defaultValue={cfg.enabled?"yes":"no"}><option value="no">Off</option><option value="yes">On</option></select></label></div>
    <button disabled={busy}>Save settings</button></form><p className="muted">The token is encrypted before it is stored and is never shown again.</p></section>}
  <section className="panel"><div className="actions" style={{justifyContent:"space-between"}}><h2 style={{margin:0}}>Outbox · last 14 days</h2><div className="actions">{desk&&<button className="secondary" disabled={busy} onClick={()=>act("send",{},"Retry all queued messages now?",r=>r.results.length+" processed.")}>Retry queued</button>}<button className="secondary" disabled={busy} onClick={load}>Refresh</button></div></div>
   {!box?<p className="muted">Loading…</p>:!box.length?<p className="muted">No messages.</p>:<div className="scroll"><table><thead><tr><th>Created</th><th>Patient</th><th>To</th><th>Message</th><th>Status</th><th></th></tr></thead><tbody>
   {box.map(m=><tr key={m.messageId}><td>{when(m.createdAt)}</td><td>{m.firstName} {m.lastName}<br/><span className="muted">{m.hospitalNumber}</span></td><td>{m.to}</td><td style={{maxWidth:340}}>{m.body}</td><td>{STATUS[m.status]||m.status}{m.error&&<><br/><span className="muted">{m.error}</span></>}</td>
    <td>{["QUEUED","FAILED"].includes(m.status)&&(m.mine||desk)&&<button className="secondary" disabled={busy} onClick={()=>act("cancel",{messageId:m.messageId},"Cancel this message?")}>Cancel</button>}</td></tr>)}</tbody></table></div>}</section>
 </Shell>;
}
