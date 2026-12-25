"use client";
import {signIn} from "next-auth/react";
import {useEffect,useState} from "react";
export default function PlatformSignIn(){
 const [ready,setReady]=useState(false);
 useEffect(()=>setReady(new URLSearchParams(location.search).get("verify")==="1"),[]);
 return <main className="shell"><section className="panel"><p className="eyebrow">Zakatech EMR Cloud · Staging</p><h1>Platform administration</h1><p>Only the designated operator can continue. Sign in with Google, then use a six-digit authenticator code.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"center",margin:"8px 0 16px"}}>
  {ready?<form method="post" action="/platform/verify" style={{margin:0}}><button>Continue to authenticator</button></form>:null}
  <button className={ready?"secondary":undefined} onClick={()=>signIn("google",{callbackUrl:"/platform?verify=1"})}>{ready?"Use a different Google account":"Sign in with Google"}</button>
 </div><p><a href="/hospital">Hospital workspace</a></p></section></main>
}