"use client";
import {useEffect,useRef,useState} from "react";
import {signOut} from "next-auth/react";
// Shared loader for Cloud staff screens: resolves the selected hospital membership and runs department tasks.
export function useStaff(allowed){
 const [staff,setStaff]=useState(null),[error,setError]=useState("");
 useEffect(()=>{const h=new URLSearchParams(location.search).get("hospital");fetch("/api/cloud/hospitals",{cache:"no-store"}).then(async r=>{
  if(!r.ok)throw Error("Sign in again through your hospital workspace.");
  const member=(await r.json()).hospitals.find(x=>x.id===h&&x.status==="ACTIVE");
  if(!member)throw Error("Select an active hospital first.");
  if(allowed&&!allowed.includes(member.staffRole))throw Error("This screen is not available for your role. Use Department tools.");
  setStaff(member);
 }).catch(e=>setError(e.message))},[]);
 return [staff,error,setError];
}
export function useTask(staff){
 const locked=useRef(false),[busy,setBusy]=useState(false);
 async function run(op,values=[],key=crypto.randomUUID()){
  if(locked.current)throw Error("Please wait for the current request.");locked.current=true;setBusy(true);
  try{
   const r=await fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":staff.id},body:JSON.stringify({action:"DEPARTMENT",op,values,key})});
   if(!r.ok)throw Error(({400:"Check what you entered.",401:"Your session expired. Sign in again.",403:"Your role does not permit this."})[r.status]||"Request failed ("+r.status+").");
   return await r.json();
  }finally{locked.current=false;setBusy(false);}
 }
 return [run,busy];
}
const NAV={
 DOCTOR:[["/doctor","My patients"],["/clinical","Consultation queue"],["/rounds","Ward rounds"],["/maternity","Maternity"],["/theatre","Theatre"],["/documents","Reports and certificates"],["/radiology","Imaging results"]],
 NURSE:[["/worklist","Ward worklist"],["/clinical","Triage queue"],["/maternity","Maternity"],["/theatre","Theatre"]],
 LAB_TECHNICIAN:[["/worklist","Lab worklist"],["/laboratory","Enter structured result"]],LAB_SCIENTIST:[["/worklist","Lab worklist"],["/laboratory","Enter structured result"]],
 PHARMACIST:[["/worklist","Pharmacy worklist"],["/setup","Drugs and stock"]],CASHIER:[["/worklist","Cashier worklist"],["/hmo","HMO claims"]],
 RECEPTIONIST:[["/reception","Reception"],["/clinical","Register and check in"],["/hmo","HMO desk"],["/documents","Print documents"],["/messages","WhatsApp"]],
 ADMIN:[["/setup","Hospital setup"],["/laboratory","Lab report templates"],["/finance","Finance"],["/accounts","Payroll and expenses"],["/hmo","HMO"],["/documents","Documents"],["/radiology","Scanner relay"],["/messages","WhatsApp"],["/reception","Reception"],["/clinical","Register and check in"]],
 PHYSIOTHERAPIST:[],
 ACCOUNTANT:[["/accounts","Payroll and expenses"],["/finance","Finance"]],
 RADIOLOGIST:[["/radiology","Radiology worklist"]],
};
NAV.PROPRIETOR=NAV.ADMIN;
// Role menu shown on every staff screen. Loads the membership itself when only the hospital id is known.
// Calls one of the Cloud module functions (documents, staff office, finance office). Writes reuse the same request key
// until they succeed, so a retried click cannot record the same change twice.
export function useModule(staff,op){
 const [run,busy]=useTask(staff),pending=useRef(null);
 async function call(task,data={},write=false){
  let key=crypto.randomUUID();
  if(write){const sig=JSON.stringify([task,data]);if(pending.current?.sig!==sig)pending.current={sig,key};key=pending.current.key;}
  const out=await run(op,[task,JSON.stringify(data)],key);if(write)pending.current=null;return out;
 }
 return [call,busy];
}
export function RoleNav({staff,hospital}){
 const [member,setMember]=useState(staff||null);
 useEffect(()=>{if(staff){setMember(staff);return;}if(!hospital)return;fetch("/api/cloud/hospitals",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(v=>setMember(v?.hospitals?.find(x=>x.id===hospital)||null)).catch(()=>{});},[staff,hospital]);
 if(!member)return null;
 const here=typeof location!=="undefined"?location.pathname:"",q="?hospital="+encodeURIComponent(member.id);
 const links=[...(NAV[member.staffRole]||[]),["/office","Roster and handover"],["/departments","All tasks"],["/hospital","Hospital workspace"]];
 return <nav aria-label="Staff menu" style={{background:"#0f2a3d",padding:".4rem max(1.2rem,calc((100% - 1120px)/2))",display:"flex",gap:".25rem",flexWrap:"wrap",alignItems:"center"}}>
  <span style={{color:"#9fbfd3",fontSize:".8rem",marginRight:".5rem",textTransform:"uppercase",letterSpacing:".08em"}}>{String(member.staffRole||"").replaceAll("_"," ")}</span>
  {links.map(([href,label])=><a key={href} href={href==="/hospital"?href:href+q} aria-current={here===href?"page":undefined} style={{color:"white",textDecoration:"none",padding:".35rem .7rem",borderRadius:6,fontSize:".9rem",background:here===href?"#17646b":"transparent"}}>{label}</a>)}
 </nav>;
}
export function Shell({title,staff,children}){
 return <><header><div><p>Zakatech EMR Cloud</p><h1>{title}</h1></div><div className="actions">
  <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>Sign out</button></div></header>
  <RoleNav staff={staff}/>
  <main className="shell">{children}</main></>;
}
export function when(v,dateOnly){if(!v)return "—";const d=new Date(String(v).replace(" ","T"));if(isNaN(d))return String(v);return d.toLocaleString("en-NG",dateOnly?{day:"numeric",month:"short",year:"numeric"}:{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
export function naira(v){const n=Number(v);return isNaN(n)?"—":"₦"+n.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});}
