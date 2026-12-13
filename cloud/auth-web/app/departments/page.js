"use client";
import {useState,useEffect,useRef} from "react";
import schema from "../../../server/department-actions.json";
const label=s=>({systolicBp:"Systolic BP (mmHg)",diastolicBp:"Diastolic BP (mmHg)",temperatureC:"Temperature (°C)",pulseBpm:"Pulse (beats/min)",fhrBaseline:"Baseline fetal heart rate (beats/min)",fhrDeceleration:"Fetal heart rate deceleration",cervicalDilatationCm:"Cervical dilatation (cm)",babyBirthWeightG:"Birth weight (g)",babyApgar1Min:"Apgar at 1 minute",babyApgar5Min:"Apgar at 5 minutes",babyApgar10Min:"Apgar at 10 minutes",liveBirthConfirmed:"I verified the recorded live birth",escalationAttested:"I confirm escalation was performed separately",heartRate:"Heart rate (beats/min)",weightG:"Weight (g)",feedVolumeMl:"Feed volume (mL)",outcomeId:"Delivery outcome ID",observedAt:"Observation time",spo2:"SpO₂ (%)",systolic:"Systolic BP (mmHg)",diastolic:"Diastolic BP (mmHg)",temperature:"Temperature (°C)",pulse:"Pulse (/min)",respiratoryRate:"Respirations (/min)",amount:"Amount (₦)",investigationIds:"All billed investigation IDs, comma separated",criticalAcknowledged:"Critical findings acknowledged",reviewedResult:"Exact reviewed result",onsetAt:"Onset time (WAT)",lmp:"Last menstrual period",edd:"Estimated delivery date",egaAtBooking:"Gestation at booking",critical:"Critical result",handoverConfirmed:"Handover and bed readiness confirmed",departureAndBedReady:"Departure and bed readiness confirmed"}[s]||s.replace(/([A-Z])/g,' $1').replace(/Id\b/g,'ID').replace(/^./,x=>x.toUpperCase()));
function Field({field,prefix=""}){
 const [name,type='text']=field.split(':'),required=!type.startsWith('optional');
 const common={name:prefix+name,required,autoComplete:"off"};
 return <label>{label(name)}{type==='time'||type==='optionalTime'?' · Lagos time':''}{!required?' (optional)':''}
 {type==='note'?<textarea {...common} rows={4} maxLength={name==="notes"?4000:12000}/>:type.includes(',')||['bool','yes'].includes(type)?<select {...common} defaultValue=""><option disabled value="">Choose</option>{(type==='yes'?['Yes']:type==='bool'?['Yes','No']:type.split(',')).map(t=><option key={t}>{t}</option>)}</select>:<input {...common} type={type==='date'?'date':type==='time'||type==='optionalTime'?'datetime-local':type==='num'||type==='optionalNumber'||type==='money'?'number':'text'} step={type==='money'?'0.01':'any'}/>}</label>
}
function Outcomes({action}){
 const [count,setCount]=useState(1);
 const baby=action.mode==='deliver';
 return <><label>{baby?'Number of babies':'Number of fetuses'}<select name="rowCount" value={count} onChange={e=>setCount(Number(e.target.value))}>{Array.from({length:20},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
 <p>Match the number and order in the labour record. {baby?'Review all outcomes before submitting together.':'Record at least one finding per fetus.'}</p>
 {Array.from({length:count},(_,i)=><fieldset key={i}><legend>{baby?'Baby':'Fetus'} {i+1}</legend><div className="grid">{action.repeat.map(field=><Field field={field} key={field} prefix={i+'-'}/>)}</div></fieldset>)}</>
}
function RecordView({value}){
 if(value===null||value===undefined)return <>—</>;
 if(typeof value!=='object')return <span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(value)}</span>;
 if(Array.isArray(value)){
  if(!value.length)return <p className="muted">No matching records.</p>;
  if(value.every(v=>v&&typeof v==='object'&&!Array.isArray(v))){
   const keys=Array.from(new Set(value.flatMap(Object.keys)));
   return <div className="scroll"><table><thead><tr>{keys.map(k=><th key={k}>{label(k)}</th>)}</tr></thead><tbody>{value.map((v,i)=><tr key={i}>{keys.map(k=><td key={k} style={{minWidth:k.toLowerCase().includes('id')?200:110}}><RecordView value={v[k]}/></td>)}</tr>)}</tbody></table></div>
  }return <ul>{value.map((v,i)=><li key={i}><RecordView value={v}/></li>)}</ul>;
 }
 return <dl>{Object.entries(value).map(([k,v])=><div key={k}><dt><b>{label(k)}</b></dt><dd style={{margin:0,marginBottom:12}}><RecordView value={v}/></dd></div>)}</dl>
}
export default function Departments(){
 const [staff,setStaff]=useState(null),[error,setError]=useState(''),[action,setAction]=useState(null),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[reference,setReference]=useState(null);
 const request=useRef(null);
 useEffect(()=>{const h=new URLSearchParams(location.search).get("hospital");fetch('/api/cloud/hospitals',{cache:'no-store'}).then(async r=>{
 if(!r.ok)throw Error('Sign in again through your hospital workspace.');
 const member=(await r.json()).hospitals.find(x=>x.id===h&&x.status==='ACTIVE');if(!member)throw Error('Select an active hospital first.');
 setStaff(member);setAction(schema.find(g=>g.roles.includes(member.staffRole))?.actions[0]);
 }).catch(e=>setError(e.message))},[]);
 const groups=schema.filter(g=>g.roles.includes(staff?.staffRole));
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
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <><header><div><p>Zakatech EMR Cloud</p><h1>Department tools</h1></div><a className="button secondary" href="/hospital">Hospital workspace</a></header>
 <main className="shell"><section className="panel"><p className="eyebrow">{staff?.staffRole?.replaceAll('_',' ')}</p><h2>{staff?.name||'Select hospital'}</h2>
 <p>Staging only · Use fictional records. Record IDs come from this hospital’s worklists. Some actions require a configured service, ward or staff assignment.</p>
 {action&&<label>Task<select disabled={busy} value={action.op} onChange={e=>{setAction(groups.flatMap(g=>g.actions).find(a=>a.op===e.target.value));setError('');setResult(null)}}>{groups.map(g=><optgroup key={g.group} label={g.group}>{g.actions.map(a=><option value={a.op} key={a.op}>{a.name}</option>)}</optgroup>)}</select></label>}</section>
 {reference&&reference!==result&&reference.name!==result?.name&&<section className="panel"><details open><summary>Previous lookup · {reference.name}</summary><RecordView value={reference.data}/></details></section>}
 {action&&<section className="panel"><h2>{action.name}</h2><form key={action.op} onSubmit={submit}><div className="grid">{action.fields.map(field=><Field field={field} key={field}/>)}</div>{action.repeat&&<Outcomes action={action}/>}{(action.op.startsWith('lcg.')||action.op==='labour.observe')&&<p className="notice">Test observations only. Alert evaluation runs separately. No notifications are sent.</p>}<button disabled={busy}>{busy?'Working…':action.name}</button></form></section>}
 {error&&<p role="alert" className="panel">{error}</p>}
 {result&&<section className="panel" role="status"><h2>{result.name} · Result</h2><RecordView value={result.data}/></section>}</main></>
}