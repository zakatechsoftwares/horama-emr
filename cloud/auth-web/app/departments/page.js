"use client";
import {useState,useEffect,useRef} from "react";
import schema from "../../../server/department-actions.json";
import {RoleNav} from "../../lib/staff-shell.js";
const label=s=>({techniques:"Techniques, comma separated (GENERAL, SPINAL, EPIDURAL, REGIONAL_BLOCK, LOCAL, SEDATION)",monitors:"Monitors, comma separated",courseEndConfirmed:"I confirm this inpatient course has ended",revision:"Current revision (0 for new)",etco2:"End-tidal CO₂",fio2:"Inspired oxygen (%)",map:"Mean arterial pressure",systolicBp:"Systolic BP (mmHg)",diastolicBp:"Diastolic BP (mmHg)",temperatureC:"Temperature (°C)",pulseBpm:"Pulse (beats/min)",fhrBaseline:"Baseline fetal heart rate (beats/min)",fhrDeceleration:"Fetal heart rate deceleration",cervicalDilatationCm:"Cervical dilatation (cm)",babyBirthWeightG:"Birth weight (g)",babyApgar1Min:"Apgar at 1 minute",babyApgar5Min:"Apgar at 5 minutes",babyApgar10Min:"Apgar at 10 minutes",liveBirthConfirmed:"I verified the recorded live birth",escalationAttested:"I confirm escalation was performed separately",heartRate:"Heart rate (beats/min)",weightG:"Weight (g)",feedVolumeMl:"Feed volume (mL)",outcomeId:"Delivery outcome ID",observedAt:"Observation time",spo2:"SpO₂ (%)",systolic:"Systolic BP (mmHg)",diastolic:"Diastolic BP (mmHg)",temperature:"Temperature (°C)",pulse:"Pulse (/min)",respiratoryRate:"Respirations (/min)",amount:"Amount (₦)",investigationIds:"All billed investigation IDs, comma separated",criticalAcknowledged:"Critical findings acknowledged",reviewedResult:"Exact reviewed result",onsetAt:"Onset time (WAT)",lmp:"Last menstrual period",edd:"Estimated delivery date",egaAtBooking:"Gestation at booking",critical:"Critical result",handoverConfirmed:"Handover and bed readiness confirmed",departureAndBedReady:"Departure and bed readiness confirmed"}[s]||s.replace(/([A-Z])/g,' $1').replace(/Id\b/g,'ID').replace(/^./,x=>x.toUpperCase()));
function Field({field,prefix="",prefill={}}){
 const [name,type='text']=field.split(':'),required=!type.startsWith('optional');
 const preset=!prefix&&typeof prefill[name]==="string"?prefill[name]:undefined;
 const common={name:prefix+name,required,autoComplete:"off",...(preset!==undefined&&!type.includes(",")&&!['bool','yes'].includes(type)?{defaultValue:preset}:{})};
 return <label>{label(name)}{type==='time'||type==='optionalTime'?' · Lagos time':''}{!required?' (optional)':''}
 {type==='note'?<textarea {...common} rows={4} maxLength={name==="notes"?4000:12000}/>:type.includes(',')||['bool','yes'].includes(type)?<select {...common} defaultValue={preset&&(type.includes(",")?type.split(","):[]).includes(preset)?preset:""}><option disabled value="">Choose</option>{(type==='yes'?['Yes']:type==='bool'?['Yes','No']:type.split(',')).map(t=><option key={t}>{t}</option>)}</select>:<input {...common} type={type==='date'?'date':type==='time'||type==='optionalTime'?'datetime-local':type==='num'||type==='optionalNumber'||type==='money'?'number':'text'} step={type==='money'?'0.01':'any'}/>}</label>
}
function Outcomes({action}){
 const min=action.mode==='assessment'?0:1,max=['doses','assessment','plans','counts'].includes(action.mode)?100:20;
 const [count,setCount]=useState(min);
 const noun=({deliver:'Baby',doses:'Dose',plans:'Medication course',counts:'Dispensed batch',assessment:'Previous pregnancy',recovery:'Medication'})[action.mode]||'Fetus';
 return <><label>{noun} count<select name="rowCount" value={count} onChange={e=>setCount(Number(e.target.value))}>{Array.from({length:max-min+1},(_,i)=><option key={i}>{i+min}</option>)}</select></label>
 {['observe','deliver','fetuses'].includes(action.mode)&&<p>Match the number and order in the record. Check each entry before saving.</p>}
 {Array.from({length:count},(_,i)=><fieldset key={i}><legend>{noun} {i+1}</legend><div className="grid">{action.repeat.map(field=><Field field={field} key={field} prefix={i+'-'}/>)}</div></fieldset>)}</>
}
const LINK_KEYS=["encounterId","patientId","visitId","investigationId","invoiceId","admissionId","bookingId","labourRecordId","outcomeId","lineId","wardId","bedId","caseId","labourId","enrolmentId","authorizationId","claimId","planId","amount","hospitalNumber","firstName","lastName"];
function RecordView({value,onUse}){
 if(value===null||value===undefined)return <>—</>;
 if(typeof value!=='object')return <span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(value)}</span>;
 if(Array.isArray(value)){
  if(!value.length)return <p className="muted">No matching records.</p>;
  if(value.every(v=>v&&typeof v==='object'&&!Array.isArray(v))){
   const keys=Array.from(new Set(value.flatMap(Object.keys)));
   const usable=onUse&&keys.some(k=>LINK_KEYS.slice(0,18).includes(k));
   return <div className="scroll"><table><thead><tr>{usable&&<th>Select</th>}{keys.map(k=><th key={k}>{label(k)}</th>)}</tr></thead><tbody>{value.map((v,i)=><tr key={i}>{usable&&<td><button type="button" className="secondary" onClick={()=>onUse(v)}>Use</button></td>}{keys.map(k=><td key={k} style={{minWidth:k.toLowerCase().includes('id')?200:110}}><RecordView value={v[k]}/></td>)}</tr>)}</tbody></table></div>
  }return <ul>{value.map((v,i)=><li key={i}><RecordView value={v}/></li>)}</ul>;
 }
 return <dl>{Object.entries(value).map(([k,v])=><div key={k}><dt><b>{label(k)}</b></dt><dd style={{margin:0,marginBottom:12}}><RecordView value={v}/></dd></div>)}</dl>
}
export default function Departments(){
 const [staff,setStaff]=useState(null),[error,setError]=useState(''),[action,setAction]=useState(null),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[reference,setReference]=useState(null);
 const request=useRef(null);
 const [search,setSearch]=useState(''),[prefill,setPrefill]=useState({});
 function useRecord(row){setPrefill(Object.fromEntries(LINK_KEYS.filter(k=>row[k]!==null&&row[k]!==undefined).map(k=>[k,String(row[k])])));}
 function choose(task){if(busy||!task)return;setAction(task);setSearch('');setError('');setResult(null);request.current=null;}
 useEffect(()=>{const h=new URLSearchParams(location.search).get("hospital");fetch('/api/cloud/hospitals',{cache:'no-store'}).then(async r=>{
 if(!r.ok)throw Error('Sign in again through your hospital workspace.');
 const member=(await r.json()).hospitals.find(x=>x.id===h&&x.status==='ACTIVE');if(!member)throw Error('Select an active hospital first.');
 setStaff(member);const q=new URLSearchParams(location.search),mine=schema.filter(g=>g.roles.includes(member.staffRole)).map(g=>({...g,actions:g.actions.filter(a=>a.op!=='setup.save'&&!a.op.endsWith('.call'))})).filter(g=>g.actions.length),wanted=mine.flatMap(g=>g.actions).find(a=>a.op===q.get('op'));
 setAction(wanted||mine[0]?.actions[0]);setPrefill(Object.fromEntries(LINK_KEYS.filter(k=>q.get(k)&&q.get(k).length<=200).map(k=>[k,q.get(k)])));
 }).catch(e=>setError(e.message))},[]);
 const groups=schema.filter(g=>g.roles.includes(staff?.staffRole)).map(g=>({...g,actions:g.actions.filter(a=>a.op!=='setup.save'&&!a.op.endsWith('.call'))})).filter(g=>g.actions.length);
 async function submit(event){
  event.preventDefault();if(busy||!staff||!action)return;
  const form=new FormData(event.currentTarget),{op,fields,name,mode}=action;
  const readFields=(list,prefix="")=>list.map(field=>{const [k,t]=field.split(':'),v=form.get(prefix+k);if(!v)return null;
   if(t==='num'||t==='optionalNumber')return Number(v);if(t==='bool'||t==='yes')return v==='Yes';
   if(t==='time'||t==='optionalTime')return new Date(v+'+01:00').toISOString();return v});
  const values=readFields(fields);
  if(action.repeat)values.push(Array.from({length:Number(form.get('rowCount'))},(_,i)=>readFields(action.repeat,i+'-')));
  const write=!['read','query'].includes(mode);
  if(write&&!window.confirm(name+' at '+staff.name+'? Confirm the fictional record and all entries before saving.'))return;
  const sig=JSON.stringify([op,values]);if(request.current?.sig!==sig)request.current={sig,key:crypto.randomUUID()};
  setBusy(true);setResult(null);setError('');
  try{
   const r=await fetch('/api/cloud/clinical',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','x-hospital-id':staff.id},body:JSON.stringify({action:'DEPARTMENT',op,values,key:request.current.key})});
   if(!r.ok)throw Error(({400:'Check all entries and record identifiers.',401:'Your session expired. Sign in again.',403:'Your staff role or assignment does not permit this action.',404:'No eligible record was found in this hospital.',409:'The record has changed or a required earlier step is outstanding.'})[r.status]||'The request could not be confirmed. Check the record before trying again.');
   const data=await r.json();request.current=null;setResult({name,data});if(!write)setReference({name,data});else setReference(null);
  }catch(e){if(/expired|permit/.test(e.message))setReference(null);setError(e.message)}finally{setBusy(false)}
 }
 return <><header><div><p>Zakatech EMR Cloud</p><h1>Department tools</h1></div><div className="actions">{staff?.staffRole==='DOCTOR'&&<a className="button secondary" href={"/doctor?hospital="+encodeURIComponent(staff.id)}>My patients</a>}{['NURSE','LAB_TECHNICIAN','LAB_SCIENTIST','PHARMACIST','CASHIER'].includes(staff?.staffRole)&&<a className="button secondary" href={"/worklist?hospital="+encodeURIComponent(staff.id)}>My worklist</a>}<a className="button secondary" href="/hospital">Hospital workspace</a></div></header>
 <RoleNav staff={staff}/><main className="shell"><section className="panel"><p className="eyebrow">{staff?.staffRole?.replaceAll('_',' ')}</p><h2>{staff?.name||'Select hospital'}</h2>
 <p>Staging only · Use fictional records. Record IDs come from this hospital’s worklists. Some actions require a configured service, ward or staff assignment.</p>
 {action&&<><label>Find a task<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by department or task" /></label>
 <nav aria-label="Department tasks" style={{display:'grid',gap:8,marginTop:12}}>{groups.map(g=>{
 const list=g.actions.filter(a=>(g.group+' '+a.name).toLowerCase().includes(search.trim().toLowerCase()));
 if(!list.length)return null;
 return <details key={g.group+search+action.op} open={!!search||list.includes(action)}><summary style={{cursor:'pointer',padding:8,fontWeight:600}}>{g.group} ({list.length})</summary><div className="actions">{list.map(a=><button type="button" key={a.op} aria-pressed={a===action} className={a===action?'':'secondary'} disabled={busy} onClick={()=>choose(a)}>{a.name}</button>)}</div></details>})}</nav>
 {search&&!groups.some(g=>g.actions.some(a=>(g.group+' '+a.name).toLowerCase().includes(search.trim().toLowerCase())))&&<p role="status">No matching tasks for your role.</p>}</>}</section>
 {reference&&reference!==result&&reference.name!==result?.name&&<section className="panel"><details open><summary>Previous lookup · {reference.name}</summary><RecordView value={reference.data} onUse={useRecord}/></details></section>}
 {Object.keys(prefill).length>0&&<section className="panel notice" role="status"><b>Selected record</b>{prefill.lastName?' · '+(prefill.firstName||'')+' '+prefill.lastName:''}{prefill.hospitalNumber?' · '+prefill.hospitalNumber:''} — matching fields are filled in. Check them before saving. <button type="button" className="secondary" onClick={()=>setPrefill({})}>Clear</button></section>}
 {action&&<section className="panel"><h2>{action.name}</h2>
 {action.op.startsWith('imaging.')&&<p>External imaging documentation only. No order is sent. The ordering doctor can record a report once.</p>}
 {action.op==='operation.outcome'&&<p>For performed or interrupted procedures, complete the operative note through specimen details. For an unperformed procedure enter the outcome and notes only.</p>}
 {action.op==='consent.decide'&&<p>Enter a reference only for verified paper consent.</p>}
 {action.op==='stock'&&<p>Up to 250 active drug batches, sorted by earliest expiry. Dates use Lagos time.</p>}
 {action.op==='assessment.record'&&<p>Include prior pregnancies when applicable. Review all entries before saving the initial assessment.</p>}<form key={action.op+JSON.stringify(prefill)} onSubmit={submit}><div className="grid">{action.fields.map(field=><Field field={field} key={field} prefill={prefill}/>)}</div>{action.repeat&&<Outcomes action={action}/>}{(action.op.startsWith('lcg.')||action.op==='labour.observe')&&<p className="notice">Test observations only. Alert evaluation runs separately. No notifications are sent.</p>}<button disabled={busy}>{busy?'Working…':action.name}</button></form></section>}
 {error&&<p role="alert" className="panel">{error}</p>}
 {result&&<section className="panel" role="status"><div className="print-only"><h1 style={{margin:0}}>{staff?.name}</h1><p>Printed {new Date().toLocaleString('en-NG',{timeZone:'Africa/Lagos'})} WAT · {staff?.staffRole?.replaceAll('_',' ')}</p></div><div className="actions" style={{justifyContent:'space-between'}}><h2 style={{margin:0}}>{result.name} · Result</h2><button type="button" className="secondary no-print" onClick={()=>window.print()}>Print</button></div><RecordView value={result.data} onUse={useRecord}/></section>}</main></>
}