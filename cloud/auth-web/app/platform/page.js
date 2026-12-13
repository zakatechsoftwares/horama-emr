"use client";
import {signIn} from "next-auth/react";
import {useEffect,useState} from "react";
export default function Platform(){
 const [ready,setReady]=useState(false);
 useEffect(()=>setReady(new URLSearchParams(location.search).get("verify")==="1"),[]);
 return <main className="shell"><section className="panel"><p className="eyebrow">Zakatech EMR Cloud · Staging</p><h1>Platform administration</h1><p>Only the designated operator can continue. Sign in with Google, then use a six-digit authenticator code.</p>
 {ready?<form method="post" action="/platform/verify"><button>Continue to authenticator</button></form>:null}
 <button onClick={()=>signIn("google",{callbackUrl:"/platform?verify=1"})}>Sign in with Google</button><p><a href="/hospital">Hospital workspace</a></p></section></main>
}