"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,useSidebarSection,when,naira} from "../../lib/staff-shell.js";
const KEYS=["enrolmentId","authorizationId","claimId","planId","invoiceId","patientId","hospitalNumber","firstName","lastName"];
export default function Hmo(){
 const [staff,error,setError]=useStaff(["RECEPTIONIST","ADMIN","PROPRIETOR","CASHIER"]);
 const [run,busy]=useTask(staff);const [b,setB]=useState(null),[q,setQ]=useState("");
 const admin=["ADMIN","PROPRIETOR"].includes(staff?.staffRole),cashier=staff?.staffRole==="CASHIER";
 async function load(){setError("");try{setB(await run("board.hmo"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 const go=(op,r={})=>"/departments?"+new URLSearchParams({hospital:staff.id,op,...Object.fromEntries(KEYS.filter(k=>r[k]!=null).map(k=>[k,String(r[k])]))});
 const btn=(op,l,r)=><a key={op} className="button secondary" style={{padding:".35rem .6rem",fontSize:".85rem"}} href={go(op,r)}>{l}</a>;
 const match=r=>!q||Object.values(r).join(" ").toLowerCase().includes(q.toLowerCase());
 const who=r=>r.firstName||r.lastName?<><b>{r.firstName} {r.lastName}</b><br/><span className="muted">{r.hospitalNumber}</span></>:"—";
 useSidebarSection(Boolean(b));
 return <Shell title={cashier?"HMO claims":"HMO desk"} staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"HMO"}</p>
   <div className="actions">{!cashier&&staff&&btn("hmo.enrol","Enrol patient",{})}{admin&&btn("config.list","Insurers and plans",{})}{admin&&btn("config.company","Add insurer",{})}{admin&&btn("claims.draft","Prepare claim",{})}<button className="secondary" disabled={busy||!staff} onClick={load}>{busy?"Loading…":"Refresh"}</button></div>
   <label>Find<input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Patient, membership number, insurer or status"/></label>
   <p className="muted">Eligibility and authorization decisions are documented here after checking with the insurer. No message is sent to the insurer. Staging only — fictional records.</p></section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {b&&!cashier&&<section className="panel"><h2>Enrolments</h2>{!b.enrolments.length?<p className="muted">No enrolments yet.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>Insurer / plan</th><th>Membership</th><th>Valid until</th><th>Eligibility</th><th></th></tr></thead><tbody>
   {b.enrolments.filter(match).map(r=><tr key={r.enrolmentId}><td>{who(r)}</td><td>{r.insurer}<br/><span className="muted">{r.plan}</span></td><td>{r.membershipNo}</td><td>{when(r.validUntil,true)}<br/><span className="muted">{r.validity}</span></td><td>{r.eligibility?r.eligibility.toLowerCase():"Not verified"}</td>
    <td><div className="actions" style={{gap:".4rem"}}>{btn("hmo.verify","Verify",r)}{btn("hmo.request","Request authorization",r)}{btn("tariff.quote","Tariff",r)}{btn("hmo.read","History",r)}</div></td></tr>)}</tbody></table></div>}</section>}
  {b&&!cashier&&<section className="panel"><h2>Authorizations</h2>{!b.authorizations.length?<p className="muted">No authorization requests.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Patient</th><th>Service</th><th>Requested</th><th>Status</th><th>Code</th><th>Expires</th><th></th></tr></thead><tbody>
   {b.authorizations.filter(match).map(r=><tr key={r.authorizationId}><td>{who(r)}</td><td>{r.service||"—"}</td><td>{when(r.requestedAt)}</td><td>{String(r.status||"").toLowerCase()}</td><td>{r.code||"—"}</td><td>{when(r.expiresAt)}</td>
    <td><div className="actions" style={{gap:".4rem"}}>{btn("hmo.authorization","Details",r)}{admin&&r.status==="PENDING"&&btn("hmo.decision","Record decision",r)}</div></td></tr>)}</tbody></table></div>}</section>}
  {b&&<section id="claims" className="panel sidebar-target"><h2>Claims</h2>{!b.claims.length?<p className="muted">No claims yet.</p>:
   <div className="table-scroll-container"><table className="emr-table"><thead><tr><th>Insurer</th><th>Claimed</th><th>Received</th><th>Status</th><th>Created</th><th>Submitted</th><th></th></tr></thead><tbody>
   {b.claims.filter(match).map(r=><tr key={r.claimId}><td>{r.insurer}{r.authCode?<><br/><span className="muted">Auth {r.authCode}</span></>:null}</td><td>{naira(r.claimAmount)}</td><td>{naira(r.received)}</td><td>{String(r.status).toLowerCase()}</td><td>{when(r.createdAt,true)}</td><td>{when(r.submittedAt,true)}</td>
    <td><div className="actions" style={{gap:".4rem"}}>{btn("claims.read","Detail",r)}{btn("claims.revisions","Revisions",r)}{admin&&btn("claims.stage","Record decision",r)}{admin&&r.status==="APPROVED"&&btn("claims.partialApproval","Partial approval",r)}{cashier&&r.status==="APPROVED"&&btn("claims.installment","Record instalment",r)}{cashier&&r.status==="APPROVED"&&btn("claims.settle","Reconcile remittance",r)}</div></td></tr>)}</tbody></table></div>}</section>}
 </Shell>;
}
