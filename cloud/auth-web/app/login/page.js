"use client";

import {useEffect,useState} from "react";
import {signIn} from "next-auth/react";

function destination(){
 const raw=new URLSearchParams(window.location.search).get("callbackUrl");
 if(!raw)return "/hospital";
 try{const next=new URL(raw,window.location.origin);return next.origin===window.location.origin?next.href:"/hospital";}
 catch{return "/hospital";}
}

export default function Login(){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{if(new URLSearchParams(location.search).has("error"))setError("Sign-in was unsuccessful. Check your credentials and hospital access.");},[]);
 async function submit(event){
  event.preventDefault();if(busy)return;
  const credentials=Object.fromEntries(new FormData(event.currentTarget));
  setBusy(true);setError("");
  try{
   const result=await signIn("credentials",{...credentials,callbackUrl:destination(),redirect:false});
   if(!result?.ok||result.error){setError("Check the hospital code, staff ID and password.");setBusy(false);return;}
   window.location.assign(result.url||destination());
  }catch{setError("Unable to reach the sign-in service.");setBusy(false);}
 }
 async function google(){
  if(busy)return;setBusy(true);
  try{await signIn("google",{callbackUrl:destination()});}
  catch{setError("Unable to start Google sign-in.");setBusy(false);}
 }
  return (
    <div style={{
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "linear-gradient(135deg, var(--navy-950) 0%, var(--navy-800) 50%, #0a2240 100%)",
      padding: "24px",
    }}>
      {/* Background decoration */}
      <div style={{
        position: "fixed", inset: 0, overflow: "hidden", pointerEvents: "none",
      }}>
        <div style={{
          position: "absolute", top: "15%", left: "10%",
          width: 400, height: 400, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(26,94,140,0.12) 0%, transparent 70%)",
        }} />
        <div style={{
          position: "absolute", bottom: "15%", right: "10%",
          width: 300, height: 300, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(26,94,140,0.08) 0%, transparent 70%)",
        }} />
      </div>

      <div className="animate-fade-up" style={{ width: "100%", maxWidth: 420, position: "relative" }}>

        <div style={{textAlign:"center",marginBottom:40}}>
          <div className="login-mark" aria-hidden="true">Z</div>
          <h1 style={{fontSize:"1.875rem",fontWeight:800,margin:"0 0 8px",letterSpacing:"-0.03em"}}>Zakatech EMR Cloud</h1>
          <p style={{color:"var(--text-muted)",fontSize:"0.875rem",margin:0}}>Electronic Medical Records Portal</p>
        </div>
        <div className="glass login-card">
          <h2 style={{fontSize:"1.125rem",fontWeight:700,marginBottom:28,marginTop:0}}>Sign in to your account</h2>
          {error&&<p className="notice error" role="alert">{error}</p>}
          <form onSubmit={submit}>
            <div style={{marginBottom:20}}><label className="form-label" htmlFor="hospital">Hospital Code</label>
              <input id="hospital" name="hospital" className="form-control" placeholder="Hospital code" required autoComplete="organization"/></div>
            <div style={{marginBottom:20}}><label className="form-label" htmlFor="staffId">Staff ID</label>
              <input id="staffId" name="staffId" className="form-control" placeholder="Staff ID" required autoComplete="username"/></div>
            <div style={{marginBottom:20}}><label className="form-label" htmlFor="password">Password</label>
              <input id="password" name="password" type="password" className="form-control" placeholder="••••••••" required autoComplete="current-password"/></div>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy?"Signing in…":"Sign In"}</button>
          </form>
          <button type="button" className="btn btn-secondary" style={{marginTop:12}} onClick={google} disabled={busy}>Sign in with Google</button>
        </div>
        <p style={{textAlign:"center",marginTop:20,color:"var(--text-muted)",fontSize:"0.8rem"}}>Staging workspace · Use fictional records</p>
      </div>
    </div>
 );
}
