"use client";
import {useEffect,useRef,useState} from "react";
import {signOut} from "next-auth/react";
import Link from "next/link";
import {usePathname} from "next/navigation";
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
// Horama role menus, using routes backed by the Cloud workspace.
const NAV={
 DOCTOR:[
  ["/doctor","Dashboard","🏠"],["/clinical","My Queue","👤"],
  ["/maternity?section=antenatal","Maternity Clinic","🤰"],["/maternity?section=labour","Labour Ward","👶"],
  ["/documents","Certificates & Reports","📜"],["/radiology","Radiology Queue","🩻"],
  ["/rounds","Inpatients","🛏️"],["/theatre","Theater","🔪"],
 ],
 NURSE:[
  ["/clinical","Dashboard / Queue","🏠"],["/maternity?section=labour","Labour Ward","👶"],
  ["/departments?op=ward.list","Ward Rounds","🛏️"],["/worklist","Admissions","🏥"],["/theatre","Theater","🔪"],["/requisitions","Requisitions","🛒"],
 ],
 LAB_TECHNICIAN:[["/laboratory/dashboard","Dashboard","🏠"],["/worklist?section=test-queue","Test Queue","🔬"]],
 LAB_SCIENTIST:[["/laboratory/dashboard","Dashboard","📊"],["/worklist?section=test-queue","Test Queue","🔬"],["/requisitions","Requisitions","📝"]],
 PHARMACIST:[["/worklist","Dashboard & Queue","🏠"],["/setup?section=drugs","Stock Management","📦"],["/pharmacy/alerts","Stock Alerts","⚠️"],["/requisitions","Requisitions","🛒"]],
 CASHIER:[["/worklist","Dashboard","🏠"],["/departments?op=receipts","Payments","💰"]],
 RECEPTIONIST:[
  ["/reception","Dashboard","🏠"],["/clinical","Register Patient","➕"],
  ["/reception/tasks?section=patient-search","Patient Search","🔍"],["/documents","Certificates & Reports","📜"],["/hmo","HMO Desk","🏥"],
 ],
 PROPRIETOR:[
  ["/finance","Revenue Dashboard","📈"],["/accounts?section=expenses","Expenses","💸"],
  ["/accounts?section=payroll","Payroll","👥"],["/requisitions","Requisitions","🛒"],["/hmo?section=claims","HMO Claims","🏥"],
  ["/staff-performance","Staff Performance","📈"],
  ["/hospital?section=staff","Staff Users","👥"],["/hospital?section=settings","Settings","⚙️"],
 ],
 ACCOUNTANT:[
  ["/finance","Dashboard","🏠"],["/accounts?section=expenses","Expenses","💸"],
  ["/accounts?section=payroll","Payroll","👥"],["/requisitions","Requisitions","🛒"],
  ["/staff-performance","Staff Performance","📈"],["/finance?section=outstanding","Outstanding","⚠️"],
 ],
 RADIOLOGIST:[["/radiology/dashboard","Dashboard","🏠"],["/radiology?section=requests","Imaging Queue","🩻"]],
};
const ROLE_WORKSPACE_LINKS={
 RECEPTIONIST:[["/messages","WhatsApp","💬"],["/reception/tasks?section=appointments","Appointments Schedule","📅"]],
 LAB_TECHNICIAN:[["/laboratory","Enter structured result","🔬"]],
 LAB_SCIENTIST:[["/laboratory","Enter structured result","🔬"]],
 CASHIER:[["/hmo","HMO Claims","🏥"]],
 PROPRIETOR:[
  ["/setup","Hospital setup","⚙️"],["/laboratory","Lab report templates","🧪"],["/documents","Documents","📜"],
  ["/messages","WhatsApp","💬"],["/reception","Reception","🏠"],["/clinical","Register and check in","➕"],
 ],
};

const ADMIN_NAV=[
 ["/admin","Dashboard","🏠"],
 ["/hospital?section=staff","Staff Users","👥"],
 ["/admin/services","Service Prices","💲"],
 ["/admin/hmo","HMO Companies","🏥"],
 ["/setup?section=wards","Wards & Beds","🛏️"],
 ["/admin/theater-rooms","Theater Rooms","🔪"],
 ["/requisitions","Requisitions","🛒"],
 ["/staff-performance","Staff Performance","📈"],
 ["/finance","Service Analytics","🧾"],
 ["/hospital?section=settings","Settings","⚙️"],
];
const STAFF_NAV=[["/office","Duty Roster","📅"],["/staff/handovers","Handovers","📋"],["/staff/incidents","Incidents","🚨"]];
const ADMIN_WORKSPACE_LINKS=[
 ["/reception","Reception","🏠"],
 ["/clinical","Register and check in","➕"],
 ["/hmo","HMO Desk","🏥"],
 ["/laboratory","Lab report templates","🧪"],
 ["/accounts","Payroll and expenses","💸"],
 ["/documents","Documents","📜"],
 ["/messages","WhatsApp","💬"],
 ["/setup?section=drugs","Drugs and stock","📦"],
];
const ROLE_LABEL={RECEPTIONIST:"Health Record Officer",LAB_SCIENTIST:"Laboratory Scientist",ADMIN:"Administrator"};
const roleLabel=r=>ROLE_LABEL[r]||String(r||"").toLowerCase().replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
// Role menu shown on every staff screen. Loads the membership itself when only the hospital id is known.
// Calls one of the Cloud module functions (documents, staff office, finance office). Writes reuse the same request key
// until they succeed, so a retried click cannot record the same change twice.
export function WorkspaceTasks({staff}){
 if(!staff)return null;
 const entries=staff.staffRole==="ADMIN"?ADMIN_WORKSPACE_LINKS:ROLE_WORKSPACE_LINKS[staff.staffRole]||[];
 return <section className="panel"><h2>Department tools</h2><div className="actions">
  {[...entries,["/departments","All tasks","🗂️"]].map(([href,label,icon])=>{
   const [path,query]=href.split("?");
   const params=new URLSearchParams(query);params.set("hospital",staff.id);
   return <a className="button secondary" key={href} href={path+"?"+params}><span aria-hidden="true">{icon}</span> {label}</a>;
  })}
 </div></section>;
}
export function useModule(staff,op){
 const [run,busy]=useTask(staff),pending=useRef(null);
 async function call(task,data={},write=false){
  let key=crypto.randomUUID();
  if(write){const sig=JSON.stringify([task,data]);if(pending.current?.sig!==sig)pending.current={sig,key};key=pending.current.key;}
  const out=await run(op,[task,JSON.stringify(data)],key);if(write)pending.current=null;return out;
 }
 return [call,busy];
}
// Loads the membership when a page only knows the hospital id from the address bar.
function useMember(staff,hospital){
 const [member,setMember]=useState(null);
 useEffect(()=>{
  if(staff)return;
  const h=hospital??new URLSearchParams(location.search).get("hospital");
  if(!h){setMember(null);return;}
  const controller=new AbortController();
  setMember(null);
  fetch("/api/cloud/hospitals",{cache:"no-store",signal:controller.signal}).then(r=>r.ok?r.json():null)
   .then(v=>{if(!controller.signal.aborted)setMember(v?.hospitals?.find(x=>x.id===h)||null);}).catch(()=>{});
  return ()=>controller.abort();
 },[staff,hospital]);
 return staff||member;
}
// Kept for pages that still render their own layout; the sidebar in Shell replaces it.
export function RoleNav(){return null;}
const hover=()=>typeof window!=="undefined"&&window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 769px)").matches;
// Staff layout matching the Enterprise app: a slide-out sidebar (opens on hover or the ☰ button) and a sticky top bar.
export function Shell({title,subtitle,staff,hospital,navSection,nativePage=false,children}){
 const member=useMember(staff,hospital),[open,setOpen]=useState(false),[today,setToday]=useState("");
 useEffect(()=>setToday(new Date().toLocaleDateString("en-GB",{timeZone:"Africa/Lagos",weekday:"short",day:"numeric",month:"short",year:"numeric"})),[]);
 const here=usePathname(),[search,setSearch]=useState("");
 const admin=member?.staffRole==="ADMIN";

 const name=member?.name||"Zakatech EMR Cloud";
 useEffect(()=>{setOpen(false);setSearch(location.search);},[here]);
 useEffect(()=>{
  if(!open)return;
  function closeMenu(event){if(event.key==="Escape")setOpen(false);}
  document.addEventListener("keydown",closeMenu);
  return ()=>document.removeEventListener("keydown",closeMenu);
 },[open]);
 const current=new URLSearchParams(search);
 if(navSection)current.set("section",navSection);
 const role=member?.staffRole;
 const mainLinks=(admin?ADMIN_NAV:NAV[role]||[]).filter(([href])=>!href.startsWith("/hospital?")||member?.membershipRole==="HOSPITAL_ADMIN");
 const staffLinks=admin||role==="PROPRIETOR"?STAFF_NAV.map(([href,label,icon])=>[href.startsWith("/staff/")?href.replace("/staff/","/admin/"):href,label,icon]):STAFF_NAV;
 const items=member?[...mainLinks,...staffLinks]:[];
 function matches(href){
  const [path,query]=href.split("?");
  if(here!==path&&!here?.startsWith(path+"/"))return false;
  return [...new URLSearchParams(query)].every(([key,value])=>current.get(key)===value);
 }
 const activeHref=items.map(([href])=>href).filter(matches).sort((a,b)=>{
  const [first,firstQuery]=a.split("?"),[second,secondQuery]=b.split("?");
  return second.length-first.length||Number(Boolean(secondQuery))-Number(Boolean(firstQuery));
 })[0];
 function renderLink([href,label,icon]){
  const [path,query]=href.split("?");
  const params=new URLSearchParams(query);
  params.set("hospital",member.id);
  const Tag=query||items.some(([other])=>other.startsWith(path+"?"))?"a":Link;
  return <Tag key={href} className="nav-link" href={path+"?"+params} aria-current={activeHref===href?"page":undefined} onClick={()=>setOpen(false)}><span className="nav-icon" aria-hidden="true">{icon}</span>{label}</Tag>;
 }
 return <div className={"dashboard-layout"+(open?" sidebar-open":"")}>
  {open&&<div className="sidebar-overlay" onClick={()=>setOpen(false)}/>}
  <aside className={"sidebar"+(open?" open":"")} aria-label="Staff menu" onMouseEnter={()=>{if(hover())setOpen(true)}} onMouseLeave={()=>{if(hover())setOpen(false)}}>
   <a className="sidebar-brand" href="/hospital" title="Hospital workspace" style={{color:"inherit",textDecoration:"none"}}><div className="sidebar-logo" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</div>
    <div><div className="sidebar-name">{name}</div><div className="sidebar-edition">Medical Records System</div></div></a>
   {member&&<div className="sidebar-user"><span className="badge badge-teal" style={{fontSize:".65rem"}}>{roleLabel(member.staffRole)}</span></div>}
   <nav className="sidebar-nav">
    <div className="sidebar-heading">Navigation</div>
    {items.map(renderLink)}
   </nav>
   <div className="sidebar-foot">
    <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>🚪 Sign Out</button>
   </div>
   <div className="sidebar-copy">© {today.slice(-4)} Zakatech Software</div>
  </aside>
  <div className="main-area">
   <header className="top-bar">
    <button type="button" className="hamburger" aria-label="Navigation menu" aria-expanded={open} onMouseEnter={()=>{if(hover())setOpen(true)}} onClick={()=>setOpen(hover()?true:!open)}>☰</button>
    <div className="top-title"><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>
    <div className="topbar-time">{today}</div>
    {member&&<div className="avatar" title={roleLabel(member.staffRole)}>{roleLabel(member.staffRole).charAt(0)}</div>}
   </header>
   <main className={nativePage?undefined:"page-content"}>{children}</main>
  </div>
 </div>;
}
export function useSidebarSection(ready=true){
 useEffect(()=>{
  if(!ready)return;
  const section=new URLSearchParams(location.search).get("section");
  if(section)document.getElementById(section)?.scrollIntoView();
 },[ready]);
}
export function when(v,dateOnly){if(!v)return "—";const d=new Date(String(v).replace(" ","T"));if(isNaN(d))return String(v);return d.toLocaleString("en-NG",dateOnly?{day:"numeric",month:"short",year:"numeric"}:{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
export function naira(v){const n=Number(v);return isNaN(n)?"—":"₦"+n.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});}
