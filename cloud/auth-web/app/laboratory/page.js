"use client";
import {useEffect,useState} from "react";
import {Shell,useStaff,useTask} from "../../lib/staff-shell.js";

const emptyParameter=()=>({label:"",unit:"",ranges:[]});
export default function Laboratory(){
 const [staff,error,setError]=useStaff(["ADMIN","PROPRIETOR","LAB_TECHNICIAN","LAB_SCIENTIST"]);
 const [run,busy]=useTask(staff),[catalog,setCatalog]=useState([]),[service,setService]=useState(""),
 [parameters,setParameters]=useState([emptyParameter()]),[order,setOrder]=useState(""),[entry,setEntry]=useState(null),[message,setMessage]=useState("");
 const admin=staff&&["ADMIN","PROPRIETOR"].includes(staff.staffRole);
 const selected=catalog.find(item=>item.id===service);
 const call=(task,data={})=>run("templates.call",[task,JSON.stringify(data)]);
 useEffect(()=>{setOrder(new URLSearchParams(location.search).get("investigationId")||"");},[]);
 async function perform(fn){setError("");setMessage("");try{await fn()}catch(e){setError(e.message)}}
 function choose(id,list=catalog){
  setService(id);setParameters(structuredClone(list.find(item=>item.id===id)?.parameters||[emptyParameter()]));
 }
 function setParameter(i,key,value){setParameters(list=>list.map((item,j)=>i===j?{...item,[key]:value}:item))}
 async function publish(event){
  event.preventDefault();const form=new FormData(event.currentTarget);
  await perform(async()=>{
   const template={serviceId:service,expected:selected.revision,method:form.get("method"),approvalRef:form.get("approvalRef"),parameters};
   const result=await call("publish",template);
   const next=await call("catalog");setCatalog(next);choose(service,next);
   setMessage("Published revision "+result.revision+".");
  });
 }
 async function submit(event){
  event.preventDefault();const form=new FormData(event.currentTarget);
  await perform(async()=>{
   const result=await call("submit",{investigationId:order.trim(),revision:entry.revision,values:entry.rows.map((_,i)=>form.get("result-"+i)),critical:form.get("critical")==="yes"});
   if(result.status!=="PARTIAL")throw Error("The result was not submitted. Reload the order.");
   setEntry(null);setMessage("Submitted for review by a different laboratory scientist.");
  });
 }
 return <Shell title="Laboratory report templates" staff={staff}>{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status">{message}</p>}
 {admin?<section className="panel"><h2>Publish laboratory templates</h2>
 <p>Use ranges approved for the hospital’s method and units. Age intervals are inclusive and measured in days at specimen collection.</p>
 <button disabled={busy} onClick={()=>perform(async()=>{const list=await call("catalog");setCatalog(list);choose(service,list)})}>Load laboratory services</button>
 {catalog.length>0&&<label>Laboratory service<select value={service} disabled={busy} onChange={e=>choose(e.target.value)}><option value="">Choose a service</option>{catalog.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>}
 {selected&&<form onSubmit={publish} key={service+":"+selected.revision}><fieldset disabled={busy}>
 <legend>{selected.name} · revision {selected.revision}</legend>
 <label>Analytical method<input name="method" required maxLength={200} defaultValue={selected.method||""}/></label>
 <label>Laboratory approval reference<input name="approvalRef" required maxLength={240} defaultValue={selected.approval_ref||""}/></label>
 {parameters.map((parameter,i)=><fieldset key={i}><legend>Parameter {i+1}</legend>
 <label>Name<input required maxLength={120} value={parameter.label} onChange={e=>setParameter(i,"label",e.target.value)}/></label>
 <label>Unit<input maxLength={40} value={parameter.unit} onChange={e=>setParameter(i,"unit",e.target.value)}/></label>
 {parameter.ranges.map((range,j)=><div key={j} className="grid">
 <label>Minimum age in days<input type="number" min="0" max="99999" required value={range.minDays} onChange={e=>setParameter(i,"ranges",parameter.ranges.map((r,k)=>j===k?{...r,minDays:e.target.value}:r))}/></label>
 <label>Maximum age in days<input type="number" min="0" max="99999" required value={range.maxDays} onChange={e=>setParameter(i,"ranges",parameter.ranges.map((r,k)=>j===k?{...r,maxDays:e.target.value}:r))}/></label>
 <label>Reference text<input required maxLength={160} value={range.reference} onChange={e=>setParameter(i,"ranges",parameter.ranges.map((r,k)=>j===k?{...r,reference:e.target.value}:r))}/></label>
 <button type="button" className="secondary" onClick={()=>setParameter(i,"ranges",parameter.ranges.filter((_,k)=>k!==j))}>Remove range</button></div>)}
 <div className="actions"><button type="button" className="secondary" disabled={parameter.ranges.length>=12} onClick={()=>setParameter(i,"ranges",[...parameter.ranges,{minDays:"",maxDays:"",reference:""}])}>Add age range</button>
 <button type="button" className="secondary" disabled={parameters.length===1} onClick={()=>setParameters(list=>list.filter((_,j)=>j!==i))}>Remove parameter</button></div></fieldset>)}
 <div className="actions"><button type="button" className="secondary" disabled={parameters.length>=20} onClick={()=>setParameters(list=>[...list,emptyParameter()])}>Add parameter</button><button>Publish template</button></div>
 </fieldset></form>}</section>:staff&&<section className="panel"><h2>Record collected results</h2>
 <form onSubmit={e=>{e.preventDefault();setEntry(null);perform(()=>call("entry",{investigationId:order.trim()}).then(setEntry))}}>
  <label>Investigation ID<input required disabled={busy} maxLength={128} value={order} onChange={e=>{setOrder(e.target.value);setEntry(null)}}/></label>
  <button disabled={busy}>Load result template</button>
 </form>
 {entry?.template===false&&<p>No template has been published. <a className="button secondary" href={"/departments?"+new URLSearchParams({hospital:staff.id,op:"lab.enter",investigationId:order.trim()})}>Enter result manually</a></p>}
 {entry?.template&&<form onSubmit={submit}><fieldset disabled={busy}><legend>Revision {entry.revision} · {entry.method}</legend>
  {entry.rows.map((row,i)=><label key={i}>{row.label}{row.unit?" ("+row.unit+")":""}<input name={"result-"+i} maxLength={160} required/><small>Reference range {row.reference??"unavailable for recorded age"}</small></label>)}
  <label>Critical result identified<select name="critical" required defaultValue=""><option value="">Choose</option><option value="no">No</option><option value="yes">Yes</option></select></label>
  <button>Send for independent verification</button>
 </fieldset></form>}
 </section>}</Shell>;
}
