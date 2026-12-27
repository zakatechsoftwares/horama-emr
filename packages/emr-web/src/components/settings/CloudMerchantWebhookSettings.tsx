"use client";
import {useRef,useState,type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "@/lib/api";
import {hospitalCode} from "@/lib/hospital";
import {useAuthStore} from "@/store/authStore";

const endpoint="/cloud/merchant-connections/sandbox/webhooks";
const labels={PAYSTACK:"Paystack",FLUTTERWAVE:"Flutterwave",MONNIFY:"Monnify"} as const;
type Provider=keyof typeof labels;
type Configuration={provider:Provider;configuredAt:string;url:string|null};
export function CloudMerchantWebhookSettings({enabled,connected}:{enabled:boolean;connected:string[]}){
  const user=useAuthStore(s=>s.user);
  const [selection,setSelection]=useState<{provider:Provider;revoke:boolean}|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const locked=useRef(false);
  const query=useQuery({queryKey:["cloud-merchant-webhooks",hospitalCode(),user?.id],
    queryFn:async()=>(await api.get<{enabled:boolean;webhooks:Configuration[]}>(endpoint)).data,retry:false});
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!selection||locked.current)return;
    const form=e.currentTarget,data=new FormData(form);
    locked.current=true;setBusy(true);setMessage("");
    try{
      const {provider,revoke}=selection;
      if(revoke)await api.post(endpoint+"/"+provider+"/revoke",{factor:data.get("factor"),password:data.get("password")});
      else await api.post(endpoint+"/"+provider,{hospitalCode:hospitalCode(),sandboxOnly:data.get("sandbox")==="yes",signingSecret:provider==="MONNIFY"?undefined:data.get("signingSecret"),factor:data.get("factor"),password:data.get("password")});
      setMessage(revoke?"Test endpoint revoked. Remove the old URL in the provider dashboard.":"Test endpoint configured. Copy the new URL into your provider’s test-mode webhook settings. The old endpoint is revoked.");
      setSelection(null);
    }catch(e:any){setMessage(e?.response?.data?.error||"Webhook settings could not be updated.");}
    finally{form.reset();void query.refetch();locked.current=false;setBusy(false);}
  }
  return <section style={{borderTop:"1px solid var(--border-color)",marginTop:20,paddingTop:20}}>
    <h3>Sandbox payment notifications</h3>
    <p>Test-mode provider notifications trigger an independent verification and, if successful, issue a test receipt. Signed cashier checkouts update the fictional bill.</p>
    {!enabled&&<p>Sandbox notifications are disabled by the platform.</p>}
    {query.isError&&<p role="alert">Notification settings are unavailable.</p>}
    {Object.entries(labels).filter(([key])=>key==="PAYSTACK").map(([id,name])=>{
      const provider=id as Provider,configured=query.data?.webhooks.find(w=>w.provider===provider);
      return <div key={id} style={{borderTop:"1px solid var(--border-color)",padding:"12px 0"}}>
        <strong>{name} — {configured?"Endpoint configured":"Not configured"}</strong>
        {provider==="MONNIFY"&&<p>Monnify sandbox notifications do not carry a signature. Use Check payment for independent verification; unsigned callbacks are not accepted.</p>}
        {provider!=="MONNIFY"&&configured?.url&&<div style={{display:"flex",gap:8,margin:"8px 0",flexWrap:"wrap"}}>
          <input aria-label={name+" sandbox webhook URL"} readOnly value={configured.url} className="form-control" style={{flex:1,minWidth:180}}/>
          <button type="button" className="btn btn-secondary btn-sm" onClick={()=>{void navigator.clipboard.writeText(configured.url!).then(()=>setMessage("Test URL copied."),()=>setMessage("Select and copy the test URL manually."));}}>Copy URL</button>
        </div>}
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy||!enabled||!connected.includes(id)||provider==="MONNIFY"} onClick={()=>{setSelection({provider,revoke:false});setMessage("");}}>{provider==="MONNIFY"?"Manual verification only":configured?"Replace test endpoint":"Configure test endpoint"}</button>
          {configured&&<button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>{setSelection({provider,revoke:true});setMessage("");}}>Revoke</button>}
        </div>
      </div>;
    })}
    {selection&&<form key={selection.provider+String(selection.revoke)} onSubmit={submit} style={{border:"1px solid var(--border-color)",padding:16,display:"grid",gap:10}}>
      <strong>{selection.revoke?"Revoke":"Configure"} {labels[selection.provider]} test endpoint</strong>
      {!selection.revoke&&<>
        {selection.provider==="PAYSTACK"&&<><label htmlFor="sandbox-signing-secret">Paystack TEST webhook signing secret (whsec_…), not an API master key</label><input id="sandbox-signing-secret" name="signingSecret" type="password" autoComplete="off" required maxLength={256} className="form-control"/></>}
        {selection.provider==="FLUTTERWAVE"&&<><label htmlFor="sandbox-signing-secret">Flutterwave TEST secret hash (32–128 random letters, numbers, dots, underscores or hyphens)</label><input id="sandbox-signing-secret" name="signingSecret" type="password" autoComplete="off" required minLength={32} maxLength={128} className="form-control"/></>}
        {selection.provider==="MONNIFY"&&<p>Uses the already verified hospital sandbox secret. Do not enter it again.</p>}
        <label><input type="checkbox" name="sandbox" value="yes" required/> I will configure this URL in the provider’s test environment only.</label>
      </>}
      <label htmlFor="sandbox-webhook-password">Zakatech administrator password</label>
      <input id="sandbox-webhook-password" name="password" type="password" autoComplete="current-password" required maxLength={128} className="form-control"/>
      <label>Authenticator code <input className="form-control" name="factor" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
      <div style={{display:"flex",gap:8}}>
        <button className="btn btn-primary" disabled={busy} type="submit">{busy?"Working…":selection.revoke?"Confirm revoke":"Save test endpoint"}</button>
        <button className="btn btn-secondary" disabled={busy} type="button" onClick={()=>setSelection(null)}>Cancel</button>
      </div>
    </form>}
    {message&&<p role="status">{message}</p>}
  </section>;
}

