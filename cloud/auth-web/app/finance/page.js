"use client";
import {useEffect,useState} from "react";
import {useStaff,useTask,Shell,useSidebarSection,when,naira} from "../../lib/staff-shell.js";
function Table({rows,cols}){if(!rows?.length)return <p className="muted">Nothing recorded.</p>;
 return <div className="table-scroll-container"><table className="emr-table"><thead><tr>{cols.map(([k,l])=><th key={k}>{l}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{cols.map(([k,,f])=><td key={k}>{f?f(r[k]):String(r[k]??"—").replaceAll("_"," ")}</td>)}</tr>)}</tbody></table></div>;}
export default function Finance(){
 const [staff,error,setError]=useStaff(["ADMIN","PROPRIETOR","ACCOUNTANT"]);
 const [run,busy]=useTask(staff);const [d,setD]=useState(null);
 async function load(){setError("");try{setD(await run("finance.summary"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff)load();},[staff]);
 useSidebarSection(Boolean(d));
 return <Shell title="Finance overview" staff={staff}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Hospital"}{d?" · as of "+when(d.asOf,true):""}</p>
   <div className="grid">
    <div className="metric"><span>Collected today</span><strong>{d?naira(d.todayTotal):"…"}</strong><span className="muted">{d?d.todayReceipts+" receipts":""}</span></div>
    <div className="metric"><span>Collected, last 30 days</span><strong>{d?naira(d.last30Total):"…"}</strong><span className="muted">{d?d.last30Receipts+" receipts":""}</span></div>
    <div className="metric"><span>Outstanding bills</span><strong>{d?naira((d.outstanding||[]).reduce((a,r)=>a+Number(r.balance||0),0)):"…"}</strong><span className="muted">{d?(d.outstanding||[]).reduce((a,r)=>a+Number(r.invoices||0),0)+" invoices":""}</span></div>
   </div>
   <p className="muted">Payments recorded in Zakatech EMR Cloud. Staging only — fictional amounts. <button className="secondary" disabled={busy||!staff} onClick={load}>Refresh</button></p>
  </section>
  {error&&<p role="alert" className="panel">{error}</p>}
  {d&&<><section className="panel"><h2>Collections by service · last 30 days</h2><Table rows={d.byService} cols={[["service","Service"],["receipts","Receipts"],["total","Total",naira]]}/></section>
  <section className="panel"><h2>Collections by payment method · last 30 days</h2><Table rows={d.byMethod} cols={[["method","Method"],["receipts","Receipts"],["total","Total",naira]]}/></section>
  <section id="outstanding" className="panel sidebar-target"><h2>Outstanding bills</h2><Table rows={d.outstanding} cols={[["service","Service"],["paymentType","Payer"],["invoices","Invoices"],["balance","Balance",naira]]}/></section>
  <section className="panel"><h2>Daily collections</h2><Table rows={d.daily} cols={[["day","Day",v=>when(v,true)],["receipts","Receipts"],["total","Total",naira]]}/></section></>}
 </Shell>;
}
