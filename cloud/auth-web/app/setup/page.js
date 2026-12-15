"use client";
import {useEffect,useRef,useState} from "react";
import {useStaff,useTask,Shell,when,naira} from "../../lib/staff-shell.js";
const TABS=[["services","Service Prices"],["wards","Wards & Beds"],["rooms","Theater Rooms"],["drugs","Drugs and stock"],["staff","Staff"]];
const label=s=>String(s||"").replaceAll("_"," ").toLowerCase().replace(/^./,c=>c.toUpperCase());
export default function Setup(){
 const [staff,error,setError]=useStaff(["ADMIN","PROPRIETOR","PHARMACIST"]);
 const [run,busy]=useTask(staff);
 const [d,setD]=useState(null),[tab,setTab]=useState("services"),[msg,setMsg]=useState(""),[edit,setEdit]=useState(null);
 const pharm=staff?.staffRole==="PHARMACIST";
 const pending=useRef(null);
 async function load(){try{setD(await run("setup.list"));}catch(e){setError(e.message);}}
 useEffect(()=>{
  if(!staff)return;
  const section=new URLSearchParams(location.search).get("section");
  if(staff.staffRole==="PHARMACIST")setTab("drugs");
  else if(TABS.some(([key])=>key===section))setTab(section);
  load();
 },[staff]);
 const loaded=Boolean(d);
 useEffect(()=>{
  if(!loaded||tab!=="drugs")return;
  const drugId=new URLSearchParams(location.search).get("drugId");
  if(drugId)document.getElementById("stock-"+drugId)?.scrollIntoView({block:"center"});
 },[loaded,tab]);
 async function save(task,data,confirmText){
  if(confirmText&&!window.confirm(confirmText))return false;
  const sig=JSON.stringify([task,data]);if(pending.current?.sig!==sig)pending.current={sig,key:crypto.randomUUID()};
  setError("");setMsg("");
  try{
   const r=await fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":staff.id},body:JSON.stringify({action:"DEPARTMENT",op:"setup.save",values:[task,JSON.stringify(data)],key:pending.current.key})});
   if(!r.ok)throw Error(({400:"Check the entries. Names must be unique and amounts valid.",403:"Only an active hospital administrator can change setup.",404:"That record was not found.",409:"A record with that name already exists."})[r.status]||"Save failed ("+r.status+").");
   pending.current=null;setMsg("Saved.");setEdit(null);await load();return true;
  }catch(e){setError(e.message);return false;}
 }
 const f=e=>{e.preventDefault();return Object.fromEntries(new FormData(e.currentTarget));};
 const nurses=(d?.staff||[]).filter(s=>s.role==="NURSE"&&s.active);
 const today=new Date().toISOString().slice(0,10);
 return <Shell title={staff?.staffRole==="ADMIN"?(TABS.find(([key])=>key===tab)?.[1]||"Hospital setup"):pharm?"Drugs and stock":"Hospital setup"} staff={staff} navSection={tab}>
  <section className="panel"><p className="eyebrow">{staff?.name||"Hospital"}</p><p className="muted">Configure what this hospital offers. Every change is recorded in the audit log. Staging only — use fictional prices and stock.</p>
   <nav className="actions" aria-label="Setup sections">{TABS.filter(([k])=>!pharm||k==="drugs").map(([k,l])=><button key={k} className={tab===k?"":"secondary"} aria-pressed={tab===k} onClick={()=>{setTab(k);setEdit(null);setMsg("");}}>{l}</button>)}</nav></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel">{msg}</p>}
  {!d?<section className="panel"><p className="muted">{busy?"Loading…":"—"}</p></section>:<>
  {tab==="services"&&<section className="panel"><h2>Price list</h2>
   <form key={edit?.serviceId||"new"} onSubmit={e=>{const v=f(e);save("service.save",{serviceId:edit?.serviceId||"",name:v.name,category:v.category,price:Number(v.price).toFixed(2),active:v.active==="yes"},edit?"Update "+v.name+" to "+naira(v.price)+"?":null);}}>
    <div className="grid"><label>Service name<input name="name" required minLength={2} maxLength={200} defaultValue={edit?.name}/></label>
    <label>Category<select name="category" required defaultValue={edit?.category||""} disabled={!!edit}><option value="" disabled>Choose</option>{d.categories.map(c=><option key={c} value={c}>{label(c)}</option>)}</select>{edit&&<input type="hidden" name="category" value={edit.category}/>}</label>
    <label>Price (₦)<input name="price" type="number" min="0" step="0.01" required defaultValue={edit?.price}/></label>
    <label>Available<select name="active" defaultValue={edit?(edit.active?"yes":"no"):"yes"}><option value="yes">Yes</option><option value="no">No</option></select></label></div>
    <div className="actions"><button disabled={busy}>{edit?"Update service":"Add service"}</button>{edit&&<button type="button" className="secondary" onClick={()=>setEdit(null)}>Cancel</button>}</div></form>
   <div className="scroll"><table><thead><tr><th>Service</th><th>Category</th><th>Price</th><th>Available</th><th></th></tr></thead><tbody>{d.services.map(s=><tr key={s.serviceId}><td>{s.name}</td><td>{label(s.category)}</td><td>{naira(s.price)}</td><td>{s.active?"Yes":"No"}</td><td>{s.category!=="REGISTRATION"&&<button className="secondary" onClick={()=>setEdit(s)}>Edit</button>}</td></tr>)}</tbody></table></div>
   <p className="muted">Registration stays free and is managed by the platform. Price changes apply to new bills only.</p></section>}
  {tab==="wards"&&<section className="panel"><h2>Wards and beds</h2>
   <form onSubmit={e=>{const v=f(e);save("ward.create",{name:v.name,description:v.description}).then(ok=>ok&&e.target.reset());}}><div className="grid"><label>New ward name<input name="name" required minLength={2} maxLength={120}/></label><label>Description (optional)<input name="description" maxLength={500}/></label></div><button disabled={busy}>Add ward</button></form>
   {d.wards.map(w=><article key={w.wardId} className="metric" style={{marginTop:12}}><h3 style={{marginTop:0}}>{w.name}</h3>{w.description&&<p className="muted">{w.description}</p>}
    <p><b>Beds:</b> {w.beds.length?w.beds.map(b=>b.bedNo+(b.status!=="AVAILABLE"?" ("+label(b.status)+")":"")).join(", "):"none yet"}</p>
    <form className="actions" onSubmit={e=>{const v=f(e);save("bed.add",{wardId:w.wardId,bedNo:v.bedNo}).then(ok=>ok&&e.target.reset());}}><label style={{margin:0}}>Bed number<input name="bedNo" required maxLength={40}/></label><button disabled={busy} className="secondary">Add bed</button></form>
    <p style={{marginBottom:4}}><b>Nurses on this ward</b></p>{!nurses.length?<p className="muted">No active nurses yet. Invite nurses from the hospital workspace.</p>:
    <div className="actions">{nurses.map(n=>{const on=w.nurses.includes(n.staffId);return <label key={n.staffId} style={{margin:0,fontWeight:400}}><input type="checkbox" checked={on} disabled={busy} onChange={()=>save("nurse.assign",{wardId:w.wardId,staffId:n.staffId,assigned:!on},(on?"Remove ":"Assign ")+n.firstName+" "+n.lastName+(on?" from ":" to ")+w.name+"?")}/>{n.firstName} {n.lastName}</label>})}</div>}
   </article>)}{!d.wards.length&&<p className="muted">No wards yet.</p>}</section>}
  {tab==="rooms"&&<section className="panel"><h2>Theatre rooms</h2>
   <form onSubmit={e=>{const v=f(e);save("room.save",{name:v.name,active:true}).then(ok=>ok&&e.target.reset());}}><label>New room name<input name="name" required minLength={2} maxLength={120}/></label><button disabled={busy}>Add room</button></form>
   <div className="scroll"><table><thead><tr><th>Room</th><th>In use</th><th></th></tr></thead><tbody>{d.rooms.map(r=><tr key={r.roomId}><td>{r.name}</td><td>{r.active?"Yes":"No"}</td><td><button className="secondary" disabled={busy} onClick={()=>save("room.save",{roomId:r.roomId,name:r.name,active:!r.active},(r.active?"Take ":"Return ")+r.name+(r.active?" out of use?":" to use?"))}>{r.active?"Take out of use":"Return to use"}</button></td></tr>)}</tbody></table></div></section>}
  {tab==="drugs"&&<section className="panel"><h2>Drugs and stock</h2>
   <form key={edit?.drugItemId||"newdrug"} onSubmit={e=>{const v=f(e);save("drug.save",{drugItemId:edit?.drugItemId||"",genericName:v.genericName,brandName:v.brandName,form:v.form,strength:v.strength,unit:v.unit,sellingPrice:Number(v.sellingPrice).toFixed(2),minimumStock:Number(v.minimumStock),active:v.active==="yes"});}}>
    <div className="grid"><label>Generic name<input name="genericName" required minLength={2} maxLength={200} defaultValue={edit?.genericName}/></label><label>Brand (optional)<input name="brandName" maxLength={200} defaultValue={edit?.brandName||""}/></label>
    <label>Form<select name="form" required defaultValue={edit?.form||""}><option value="" disabled>Choose</option>{d.forms.map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label><label>Strength (optional)<input name="strength" maxLength={80} defaultValue={edit?.strength||""} placeholder="500 mg"/></label>
    <label>Dispensing unit<input name="unit" required maxLength={40} defaultValue={edit?.unit} placeholder="tablet"/></label><label>Selling price per unit (₦)<input name="sellingPrice" type="number" min="0" step="0.01" required defaultValue={edit?.sellingPrice}/></label>
    <label>Reorder level<input name="minimumStock" type="number" min="0" step="1" required defaultValue={edit?.minimumStock??10}/></label><label>Available<select name="active" defaultValue={edit?(edit.active?"yes":"no"):"yes"}><option value="yes">Yes</option><option value="no">No</option></select></label></div>
    <div className="actions"><button disabled={busy}>{edit?"Update drug":"Add drug"}</button>{edit&&<button type="button" className="secondary" onClick={()=>setEdit(null)}>Cancel</button>}</div></form>
   <h3>Receive stock</h3>
   <form onSubmit={e=>{const v=f(e),drug=d.drugs.find(x=>x.drugItemId===v.drugItemId);save("stock.receive",{drugItemId:v.drugItemId,batchNumber:v.batchNumber,expiryDate:v.expiryDate,quantity:Number(v.quantity)},"Receive "+v.quantity+" × "+(drug?.genericName||"")+" batch "+v.batchNumber+", expiring "+v.expiryDate+"?").then(ok=>ok&&e.target.reset());}}>
    <div className="grid"><label>Drug<select name="drugItemId" required defaultValue=""><option value="" disabled>Choose</option>{d.drugs.filter(x=>x.active).map(x=><option key={x.drugItemId} value={x.drugItemId}>{x.genericName} {x.strength||""} ({x.unit})</option>)}</select></label>
    <label>Batch number<input name="batchNumber" required maxLength={128}/></label><label>Expiry date<input name="expiryDate" type="date" required min={today}/></label><label>Quantity (units)<input name="quantity" type="number" min="1" step="1" required/></label></div>
    <button disabled={busy}>Receive stock</button></form>
   <div className="scroll"><table><thead><tr><th>Drug</th><th>Form</th><th>Price</th><th>In stock</th><th>Nearest expiry</th><th>Alerts</th><th></th></tr></thead><tbody>{d.drugs.map(x=>{const low=x.stock<=x.minimumStock,soon=x.nearestExpiry&&new Date(x.nearestExpiry)-Date.now()<90*86400000;
    return <tr id={"stock-"+x.drugItemId} key={x.drugItemId}><td><b>{x.genericName}</b> {x.strength||""}{x.brandName?<><br/><span className="muted">{x.brandName}</span></>:null}</td><td>{label(x.form)}</td><td>{naira(x.sellingPrice)} / {x.unit}</td><td>{x.stock}</td><td>{when(x.nearestExpiry,true)}</td><td>{[low&&"Low stock",soon&&"Expires within 90 days",!x.active&&"Not available"].filter(Boolean).join(" · ")||"—"}</td><td><button className="secondary" onClick={()=>{setEdit(x);window.scrollTo(0,0);}}>Edit</button></td></tr>})}</tbody></table></div></section>}
  {tab==="staff"&&<section className="panel"><h2>Staff</h2><p className="muted">Invite, pause or restore staff access from the hospital workspace.</p>
   <div className="scroll"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th></tr></thead><tbody>{d.staff.map(s=><tr key={s.staffId}><td>{s.firstName} {s.lastName}</td><td>{label(s.role)}</td><td>{s.active?"Active":"Inactive"}</td></tr>)}</tbody></table></div>
   <a className="button secondary" href={"/hospital"}>Open hospital workspace</a></section>}
  </>}
 </Shell>;
}
