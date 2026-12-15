"use client";
import {useEffect,useState} from "react";
import {Shell,useStaff,useModule,naira,when} from "./staff-shell.js";

const SEVERITIES=["LOW","MEDIUM","HIGH","CRITICAL"];
const INCIDENT_STATUSES=["OPEN","INVESTIGATING","RESOLVED","CLOSED"];
const REQUISITION_STATUSES=["PENDING","APPROVED","REJECTED","DELIVERY_ACKNOWLEDGED","RECEIPTS_VERIFIED","RECEIPTS_REJECTED"];
const DECISIONS={
 status:INCIDENT_STATUSES,review:["APPROVED","REJECTED"],verify:["RECEIPTS_VERIFIED","RECEIPTS_REJECTED"]
};
const stateColors={
 OPEN:"badge-amber",INVESTIGATING:"badge-teal",RESOLVED:"badge-green",CLOSED:"badge-slate",
 PENDING:"badge-amber",APPROVED:"badge-green",REJECTED:"badge-slate",DELIVERY_ACKNOWLEDGED:"badge-teal",
 RECEIPTS_VERIFIED:"badge-green",RECEIPTS_REJECTED:"badge-amber"
};
const label=value=>String(value||"").toLowerCase().replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const eventLabel={
 "incident.create":"Incident reported","incident.respond":"Response","incident.status":"Status updated",
 "requisition.create":"Requisition raised","requisition.review":"Decision recorded",
 "requisition.deliver":"Delivery acknowledged","requisition.verify":"Receipt reviewed"
};
function available(row,reviewer){
 if(row.kind==="incident"){
  return [...(reviewer?[["status","Update status"]]:[]),...(row.status!=="CLOSED"?[["respond","Add response"]]:[])];
 }
 if(reviewer&&row.status==="PENDING")return [["review","Review requisition"]];
 if(reviewer&&row.status==="DELIVERY_ACKNOWLEDGED")return [["verify","Verify receipt"]];
 if(row.own&&["APPROVED","RECEIPTS_REJECTED"].includes(row.status))return [["deliver","Acknowledge delivery"]];
 return [];
}

function NewRecord({incident,onSubmit,busy,onClose}){
 const [items,setItems]=useState([0]);
 const [nextItem,setNextItem]=useState(1);
 function submit(event){
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const core={title:data.get("title"),department:data.get("department"),description:data.get("description")};
  onSubmit(incident?{...core,severity:data.get("severity")}:{...core,items:items.map(i=>({
   name:data.get("name-"+i),quantity:data.get("quantity-"+i),unitPrice:data.get("price-"+i)
  }))});
 }
 return <section className="glass emr-section-body">
  <h2 className="section-title">{incident?"Report an Incident":"New Requisition"}</h2>
  <form onSubmit={submit}>
   <div className="grid">
    <label>Title<input name="title" required maxLength={200}/></label>
    <label>Department<input name="department" required maxLength={100}/></label>
    {incident&&<label>Severity<select name="severity" defaultValue="MEDIUM">{SEVERITIES.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>}
   </div>
   <label>{incident?"Description":"Reason for purchase"}<textarea name="description" required maxLength={4000}/></label>
   {!incident&&<fieldset><legend>Items</legend>
    {items.map((id,index)=><div className="grid" key={id}>
     <label>Item {index+1}<input name={"name-"+id} required maxLength={150}/></label>
     <label>Quantity<input name={"quantity-"+id} type="number" min="1" max="9999" step="1" required defaultValue="1"/></label>
     <label>Unit price (₦)<input name={"price-"+id} type="number" min="0" max="9999999.99" step="0.01" required/></label>
     {items.length>1&&<button className="btn btn-secondary btn-sm" type="button" onClick={()=>setItems(items.filter(item=>item!==id))}>Remove item {index+1}</button>}
    </div>)}
    <button className="btn btn-secondary btn-sm" type="button" disabled={items.length===20} onClick={()=>{setItems([...items,nextItem]);setNextItem(nextItem+1);}}>Add item</button>
   </fieldset>}
   <div className="actions">
    <button className="btn btn-primary" disabled={busy}>{incident?"Submit report":"Submit requisition"}</button>
    <button className="btn btn-secondary" type="button" onClick={onClose}>Cancel</button>
   </div>
  </form>
 </section>;
}

export default function OperationsBoard({kind}){
 const [staff,error,setError]=useStaff(null);
 const [call,busy]=useModule(staff,"operations.call");
 const [board,setBoard]=useState(null),[record,setRecord]=useState(null);
 const [creating,setCreating]=useState(false),[filter,setFilter]=useState(""),[message,setMessage]=useState("");
 const incident=kind==="incident";
 const title=incident?board?.canReview?"Incident Management":"Incident Reports":"Purchase Requisitions";
 const sectionTitle=incident?board?.canReview?"All Incident Reports":"My Incident Reports":"Purchase Requisitions";
 async function refresh(){
  setBoard(await call(kind+".list"));
 }
 useEffect(()=>{if(staff)refresh().catch(err=>setError(err.message));},[staff]);
 async function open(id){
  setError("");
  try{setRecord(await call(kind+".read",{id}));}catch(err){setError(err.message);}
 }
 async function submit(task,data){
  setError("");setMessage("");
  try{
   const result=await call(kind+"."+task,data,true);
   setCreating(false);
   setMessage(eventLabel[kind+"."+task]+".");
   await refresh();
   await open(result.id);
   return true;
  }catch(err){setError(err.message);return false;}
 }
 const statuses=incident?INCIDENT_STATUSES:REQUISITION_STATUSES;
 const rows=(board?.records||[]).filter(row=>!filter||row.status===filter);
 return <Shell title={title} subtitle={incident?board?.canReview?"Review and respond to facility incidents":"Report incidents or follow up on existing reports":staff?.staffRole==="ACCOUNTANT"?"Requisitions Archive":"Purchase requests, approvals and receipt verification"} staff={staff}>
  <section className="panel">
   <div className="actions">
    {staff&&(incident||staff.staffRole!=="ACCOUNTANT")&&<button className="btn btn-primary" onClick={()=>setCreating(true)}>{incident?"Report Incident":"New Requisition"}</button>}
    <button className="btn btn-secondary" disabled={!staff||busy} onClick={()=>refresh().catch(err=>setError(err.message))}>Refresh</button>
   </div>
   <label>Status<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All statuses</option>
    {statuses.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>
  </section>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {message&&<p className="notice success" role="status">{message}</p>}
  {creating&&<NewRecord incident={incident} busy={busy} onSubmit={data=>submit("create",data)} onClose={()=>setCreating(false)}/>}
  <section className="table-scroll-container animate-fade-up">
   <div className="emr-section-header"><h2 className="section-title">{sectionTitle}</h2></div>
   <table className="emr-table"><thead><tr><th>Date</th><th>Department</th><th>Title</th><th>{incident?"Severity":"Est. Cost"}</th><th>Status</th><th>Action</th></tr></thead>
    <tbody>{rows.map(row=><tr key={row.id}>
     <td>{when(row.created_at,true)}</td><td>{row.department}</td><td>{row.title}</td>
     <td>{incident?<span className={"badge "+(["HIGH","CRITICAL"].includes(row.severity)?"badge-amber":"badge-slate")}>{label(row.severity)}</span>:naira(row.total)}</td>
     <td><span className={"badge "+stateColors[row.status]}>{label(row.status)}</span></td>
     <td><button className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>open(row.id)}>View</button></td>
    </tr>)}
    {!rows.length&&<tr><td colSpan={6}>{board?"No matching records.":error?"Records unavailable.":"Loading…"}</td></tr>}</tbody>
   </table>
  </section>
  {record&&<section className="glass emr-section-body" key={record.id}>
   <div className="actions"><h2 className="section-title">{record.title}</h2><button className="btn btn-secondary btn-sm" onClick={()=>setRecord(null)}>Close details</button></div>
   <p className="section-subtitle">{record.department} · {label(record.status)} · {when(record.created_at)}</p>
   <p style={{whiteSpace:"pre-wrap"}}>{record.description}</p>
   {record.items&&<div className="table-scroll-container"><table className="emr-table">
    <thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th></tr></thead>
    <tbody>{record.items.map((item,index)=><tr key={index}><td>{item.name}</td><td>{item.quantity}</td><td>{naira(item.unitPrice)}</td></tr>)}</tbody>
   </table></div>}
   <h3>History</h3>
   <ol>{record.events.map((event,index)=><li key={index}>
    {eventLabel[event.task]} · {label(event.status)} · {when(event.at)}
    {event.note&&<p style={{whiteSpace:"pre-wrap"}}>{event.note}</p>}
   </li>)}</ol>
   {available(record,board?.canReview).map(([task,action])=><form key={record.status+task} onSubmit={async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    if(await submit(task,{id:record.id,status:data.get("status"),note:data.get("note")}))form.reset();
   }}>
    {DECISIONS[task]&&<label>Decision<select name="status" required defaultValue=""><option value="" disabled>Select</option>
     {DECISIONS[task].filter(value=>value!==record.status).map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>}
    <label>{task==="deliver"?"Receipt reference and delivery note":task==="respond"?"Response":"Notes (required when rejecting)"}<textarea name="note" maxLength={4000} required={["deliver","respond"].includes(task)}/></label>
    <button className="btn btn-primary" disabled={busy}>{action}</button>
   </form>)}
  </section>}
 </Shell>;
}
