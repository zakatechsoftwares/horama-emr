"use client";
import {useEffect,useState} from "react";
import {hospitalSignInPath,isHospitalSlug} from "../../lib/hospital-sign-in.mjs";

export default function ActivateStaff(){
 const [invite,setInvite]=useState(null),[ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[staffId,setStaffId]=useState("");
 useEffect(()=>{
  const url=new URL(location.href),token=url.hash.slice(1),site=url.searchParams.get("site");
  if(isHospitalSlug(site)&&/^[A-Za-z0-9_-]{43}$/.test(token))setInvite({token,site});
  setReady(true);
 },[]);
 async function submit(event){
  event.preventDefault();
  if(!invite||busy)return;
  const form=new FormData(event.currentTarget),password=form.get("password");
  if(password!==form.get("confirm")){setError("Passwords must match.");return;}
  setBusy(true);setError("");
  try{
   const result=await fetch("/api/cloud/activate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...invite,password})});
   const data=await result.json();
   if(!result.ok)throw Error(data.error);
   history.replaceState(null,"",location.pathname+location.search);
   setStaffId(data.staffId);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <main className="shell landing"><section className="glass login-card">
  <h1>Set up your staff account</h1>
  {error&&<p role="alert" className="notice error">{error}</p>}
  {staffId?<><p>Your password is set. Use this staff ID when signing in.</p><p><strong>{staffId}</strong></p><a className="btn btn-primary" href={hospitalSignInPath(invite.site)}>Sign in</a></>:
   invite?<form onSubmit={submit}>
    <label>New password<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>
    <label>Confirm password<input name="confirm" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>
    <button className="btn btn-primary" disabled={busy}>Set password</button>
   </form>:ready?<p>Open the full invitation link sent by your hospital. If the link has expired, ask your administrator for a replacement.</p>:null}
 </section></main>;
}
