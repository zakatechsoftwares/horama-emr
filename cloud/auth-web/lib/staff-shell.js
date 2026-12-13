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
// Menu per role, with the same icons as the Enterprise sidebar.
const NAV={
 DOCTOR:[["/doctor","My patients","🏠"],["/clinical","Consultation queue","👤"],["/rounds","Ward rounds","🛏️"],["/maternity","Maternity","🤰"],["/theatre","Theatre","🔪"],["/documents","Reports and certificates","📜"],["/radiology","Radiology reports","🩻"]],
 NURSE:[["/worklist","Ward worklist","🏠"],["/clinical","Triage queue","🩺"],["/maternity","Maternity","👶"],["/theatre","Theatre","🔪"]],
 LAB_TECHNICIAN:[["/worklist","Lab worklist","🏠"],["/laboratory","Enter structured result","🔬"]],LAB_SCIENTIST:[["/worklist","Lab worklist","📊"],["/laboratory","Enter structured result","🔬"]],
 PHARMACIST:[["/worklist","Pharmacy worklist","🏠"],["/setup","Drugs and stock","📦"]],CASHIER:[["/worklist","Cashier worklist","🏠"],["/hmo","HMO claims","🏥"]],
 RECEPTIONIST:[["/reception","Reception","🏠"],["/clinical","Register and check in","➕"],["/hmo","HMO desk","🏥"],["/documents","Print documents","📜"],["/messages","WhatsApp","💬"]],
 PROPRIETOR:[["/setup","Hospital setup","⚙️"],["/laboratory","Lab report templates","🧪"],["/finance","Finance","📈"],["/accounts","Payroll and expenses","💸"],["/hmo","HMO","🏥"],["/documents","Documents","📜"],["/messages","WhatsApp","💬"],["/reception","Reception","🏠"],["/clinical","Register and check in","➕"]],
 PHYSIOTHERAPIST:[],
 ACCOUNTANT:[["/accounts","Payroll and expenses","💸"],["/finance","Finance","📈"]],
 RADIOLOGIST:[["/radiology","Radiology worklist","🩻"]],
};

const ADMIN_NAV=[
 ["/hospital","Dashboard","🏠"],
 ["/hospital?section=staff","Staff Users","👥"],
 ["/setup?section=services","Service Prices","💲"],
 ["/departments?op=config.list","HMO Companies","🏥"],
 ["/setup?section=wards","Wards & Beds","🛏️"],
 ["/setup?section=rooms","Theater Rooms","🔪"],
 ["/finance","Service Analytics","🧾"],
 ["/hospital?section=settings","Settings","⚙️"],
 ["/office","Duty Roster","📅"],
 ["/office?section=handovers","Handovers","📋"],
];
const ADMIN_TOOLS=[
 ["/reception","Reception","🏠"],
 ["/clinical","Register and check in","➕"],
 ["/hmo","HMO Desk","🏥"],
 ["/laboratory","Lab report templates","🧪"],
 ["/accounts","Payroll and expenses","💸"],
 ["/documents","Documents","📜"],
 ["/messages","WhatsApp","💬"],
 ["/setup?section=drugs","Drugs and stock","📦"],
 ["/departments","All tasks","🗂️"],
];
const ROLE_LABEL={RECEPTIONIST:"Health Record Officer",LAB_SCIENTIST:"Laboratory Scientist",ADMIN:"Administrator"};
const roleLabel=r=>ROLE_LABEL[r]||String(r||"").toLowerCase().replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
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
// Loads the membership when a page only knows the hospital id from the address bar.
function useMember(staff,hospital){
 const [member,setMember]=useState(null);
 useEffect(()=>{
  if(staff)return;
  const h=hospital||new URLSearchParams(location.search).get("hospital");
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
export function Shell({title,subtitle,staff,hospital,navSection,children}){
 const member=useMember(staff,hospital),[open,setOpen]=useState(false),[today,setToday]=useState("");
 useEffect(()=>setToday(new Date().toLocaleDateString("en-GB",{timeZone:"Africa/Lagos",weekday:"short",day:"numeric",month:"short",year:"numeric"})),[]);
 const here=usePathname(),[search,setSearch]=useState("");
 const admin=member?.staffRole==="ADMIN";
 const links=member?[...(NAV[member.staffRole]||[]),["/office","Duty roster and handover","📅"],["/departments","All tasks","🗂️"]]:[];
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
 const groups=admin?[["Navigation",ADMIN_NAV.filter(([href])=>!href.startsWith("/hospital?")||member.membershipRole==="HOSPITAL_ADMIN")],["Cloud tools",ADMIN_TOOLS]]:[["Navigation",links]];
 function renderLink([href,label,icon]){
  const [path,query]=href.split("?");
  const params=new URLSearchParams(query);
  const samePath=here===path||here?.startsWith(path+"/");
  let active=samePath;
  if(admin){
   if(query)active=samePath&&[...params].every(([key,value])=>(current.get(key)||(path==="/setup"&&key==="section"?"services":null))===value);
   else if(path==="/office"||path==="/hospital")active=samePath&&!current.has("section");
   else if(path==="/departments")active=samePath&&current.get("op")!=="config.list";
  }
  params.set("hospital",member.id);
  const Tag=admin?"a":Link;
  return <Tag key={href} className="nav-link" href={path+"?"+params} aria-current={active?"page":undefined} onClick={()=>setOpen(false)}><span className="nav-icon" aria-hidden="true">{icon}</span>{label}</Tag>;
 }
 return <div className={"dashboard-layout"+(open?" sidebar-open":"")}>
  {open&&<div className="sidebar-overlay" onClick={()=>setOpen(false)}/>}
  <aside className={"sidebar"+(open?" open":"")} aria-label="Staff menu" onMouseEnter={()=>{if(hover())setOpen(true)}} onMouseLeave={()=>{if(hover())setOpen(false)}}>
   <div className="sidebar-brand"><div className="sidebar-logo" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</div>
    <div><div className="sidebar-name">{name}</div><div className="sidebar-edition">Medical Records System</div></div></div>
   {member&&<div className="sidebar-user"><span className="badge badge-teal" style={{fontSize:".65rem"}}>{roleLabel(member.staffRole)}</span></div>}
   <nav className="sidebar-nav">
    {groups.map(([heading,items])=><div key={heading}><div className="sidebar-heading">{heading}</div>{items.map(renderLink)}</div>)}
   </nav>
   <div className="sidebar-foot">
    <a className="button secondary" href="/hospital">🏥 Change hospital</a>
    <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>🚪 Sign out</button>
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
   <main className="page-content">{children}</main>
  </div>
 </div>;
}
export function when(v,dateOnly){if(!v)return "—";const d=new Date(String(v).replace(" ","T"));if(isNaN(d))return String(v);return d.toLocaleString("en-NG",dateOnly?{day:"numeric",month:"short",year:"numeric"}:{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
export function naira(v){const n=Number(v);return isNaN(n)?"—":"₦"+n.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});}
