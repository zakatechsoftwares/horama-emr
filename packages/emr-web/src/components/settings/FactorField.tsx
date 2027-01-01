"use client";
import { useState, type MouseEvent } from "react";
import { api } from "@/lib/api";

// A code from the administrator's authenticator app, or a one-time code emailed to them.
// The email button uses the password typed in the same form.
export type FactorOperation = "verify" | "disconnect" | "webhooks" | "revoke" | "intents" | "simulate" | "resolve" | "recover" | "returns";
// The emailed code works only for the kind of change this form makes.
export function FactorField({ operation }: { operation: FactorOperation }){
  const [busy,setBusy]=useState(false),[note,setNote]=useState("");
  async function send(e:MouseEvent<HTMLButtonElement>){
    const password=(e.currentTarget.form?.elements.namedItem("password") as HTMLInputElement|null)?.value||"";
    if(!password){setNote("Type your password first, then ask for the email code.");return;}
    setBusy(true);setNote("");
    try{
      const {data}=await api.post<{sentTo:string;minutes:number}>("/cloud/merchant-connections/email-code",{password,operation});
      setNote(`Code sent to ${data.sentTo}. Use it within ${data.minutes} minutes.`);
    }catch(err:unknown){
      const r=(err as {response?:{data?:{error?:string}}})?.response?.data?.error;
      setNote(r||"Could not send the code. Try again, or use your authenticator app.");
    }finally{setBusy(false);}
  }
  return <div style={{marginTop:8}}>
    <label>Code from your authenticator app or email
      <input className="form-control" name="factor" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/>
    </label>
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={send} style={{marginTop:6}}>
      {busy?"Sending…":"Email me a code"}
    </button>
    {note&&<p role="status" style={{fontSize:"0.8rem"}}>{note}</p>}
  </div>;
}
