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
 async function run(op,values=[]){
  if(locked.current)throw Error("Please wait for the current request.");locked.current=true;setBusy(true);
  try{
   const r=await fetch("/api/cloud/clinical",{method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json","x-hospital-id":staff.id},body:JSON.stringify({action:"DEPARTMENT",op,values,key:crypto.randomUUID()})});
   if(!r.ok)throw Error(({400:"Check what you entered.",401:"Your session expired. Sign in again.",403:"Your role does not permit this."})[r.status]||"Request failed ("+r.status+").");
   return await r.json();
  }finally{locked.current=false;setBusy(false);}
 }
 return [run,busy];
}
export function Shell({title,staff,children}){
 const q=staff?"?hospital="+encodeURIComponent(staff.id):"";
 return <><header><div><p>Zakatech EMR Cloud</p><h1>{title}</h1></div><div className="actions">
  {staff&&<a className="button secondary" href={"/departments"+q}>All tasks</a>}
  <a className="button secondary" href="/hospital">Change hospital</a>
  <button className="secondary" onClick={()=>signOut({callbackUrl:"/"})}>Sign out</button></div></header>
  <main className="shell">{children}</main></>;
}
export function when(v,dateOnly){if(!v)return "—";const d=new Date(String(v).replace(" ","T"));if(isNaN(d))return String(v);return d.toLocaleString("en-NG",dateOnly?{day:"numeric",month:"short",year:"numeric"}:{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
export function naira(v){const n=Number(v);return isNaN(n)?"—":"₦"+n.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2});}
