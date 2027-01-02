"use client";
import { FactorField } from "./FactorField";
import { CloudMerchantWebhookSettings } from "./CloudMerchantWebhookSettings";
import { CloudMerchantSandbox } from "./CloudMerchantSandbox";
import { CloudPaystackTestPatients } from "./CloudPaystackTestPatients";
import { useState, useRef, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { hospitalCode } from "@/lib/hospital";
import { useAuthStore } from "@/store/authStore";

const configurations = [
  {provider:"PAYSTACK", name:"Paystack", guide:"Use API Keys & Webhooks → API Configuration – Test Mode. Enter the Test Secret Key (starts with sk_test_) privately. No test payment or reference is needed. Never use live credentials.", dashboard:"https://dashboard.paystack.com/"},
  {provider:"FLUTTERWAVE", name:"Flutterwave",guide:"In Flutterwave test mode, obtain a sandbox secret key (FLWSECK_TEST-…) and a successful fictional NGN transaction reference. Do not supply a live key.",dashboard:"https://dashboard.flutterwave.com/"},
  {provider:"MONNIFY",name:"Monnify",guide:"From your hospital’s Monnify sandbox dashboard, obtain a test API key (MK_TEST_…), secret and contract code. Provide a successful fictional NGN payment reference. The contract code must be checked during later checkout testing; this step verifies only the sandbox account and transaction.",dashboard:"https://app.monnify.com/"},
  {provider:"MONIEPOINT_POS",name:"Moniepoint POS",guide:"Ask Moniepoint for a sandbox API key scoped to your hospital's business and POS transaction access. Never enter your banking login, OTP or PIN.",dashboard:"https://docs.pos.moniepoint.com/"},
] as const;
type Provider = typeof configurations[number]["provider"];
type ConnectionStatus={sandboxEnabled:boolean;checkoutEnabled:boolean;webhookEnabled:boolean;liveEnabled:boolean;providers:{provider:Provider;verifiedAt:string|null}[]};
const endpoint="/cloud/merchant-connections";
export function CloudMerchantConnections() {
  const user=useAuthStore(s=>s.user);
  const [selected,setSelected]=useState<Provider|null>(null);
  const [operation,setOperation]=useState<"verify"|"disconnect">("verify");
  const [message,setMessage]=useState("");
  const [ok,setOk]=useState(false);
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const query=useQuery({
    queryKey:["cloud-merchant-connections",hospitalCode(),user?.id],
    queryFn:async()=>(await api.get<ConnectionStatus>(endpoint)).data,
    retry:false
  });
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!selected||inFlight.current)return;
    const form=event.currentTarget;
    const data=new FormData(form);
    inFlight.current=true;setBusy(true);setMessage("");
    try{
      await api.post(endpoint+"/"+selected+"/"+operation,operation==="verify"
        ? {hospitalCode:hospitalCode(),credential:selected==="MONNIFY"?{apiKey:data.get("monnifyApiKey"),secretKey:data.get("monnifySecretKey"),contractCode:data.get("monnifyContractCode")}:String(data.get("credential")||"").trim(),reference:data.get("reference"),factor:data.get("factor"),password:data.get("password"),sandboxOnly:data.get("sandbox")==="yes"}
        : {factor:data.get("factor"),password:data.get("password")});
      setOk(true);
      setMessage(operation==="verify"?"Connected. Paystack accepted your Test Secret Key. Next, copy the webhook URL below into Paystack. No live payments are enabled.":"Connection removed. Revoke the key in your provider dashboard too.");
      setSelected(null);
      void query.refetch();
    }catch(e:any){
      setOk(false);
      const reason=e?.response?.data?.error||(e?.response?"The server could not finish the connection (error "+e.response.status+").":"No answer from the server. Check your internet connection.");
      setMessage("Not connected. "+reason+(e?.response?.data?.codeUsed===false?" Fix this and try again; your code was not used.":" Codes work only once, so get a new code before trying again."));
    }finally{
      form.reset();inFlight.current=false;setBusy(false);
    }
  }
  const current=configurations.find(c=>c.provider===selected);
  return <div style={{maxWidth:900}} className="glass animate-fade-up">
    <div style={{padding:24}}>
      <MerchantEnrollment/>
      <p>Connect your hospital's own payment provider. Your merchant account stays under your control. Zakatech never needs your bank password, PIN or OTP.</p>
      <div role="status" style={{padding:12,border:"1px solid var(--border-color)",marginBottom:16}}>
        <strong>Automatic confirmation · Paystack TEST</strong>
        <p style={{marginBottom:0}}>After verification, copy the URL below into Paystack’s Test Webhook URL and save. Use a dedicated test account. Replacing the connection changes this URL.</p>
      </div>
      {query.isLoading&&<p>Loading connection settings…</p>}
      {query.isError&&<p role="alert">Connection settings unavailable. Manual payments are unaffected.</p>}
      {!query.data?.sandboxEnabled&&<p>Sandbox testing is not enabled by the platform yet. No credentials should be shared with support staff.</p>}
      {configurations.filter(c=>c.provider==="PAYSTACK").map(c=>{
        const connected=!!query.data?.providers.find(p=>p.provider===c.provider)?.verifiedAt;
        return <section key={c.provider} style={{borderTop:"1px solid var(--border-color)",padding:"16px 0"}}>
          <div style={{display:"flex",gap:12,justifyContent:"space-between",alignItems:"center",flexWrap:"wrap"}}>
            <strong>{c.name}</strong>
            <span className={connected?"badge badge-green":"badge badge-slate"}>{connected?"Sandbox verified":"Not connected"}</span>
          </div>
          <p style={{color:"var(--text-muted)"}}>{c.guide} Test only. Collection-only access has not been proven.</p>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <a href={c.dashboard} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">Open provider</a>
            <button type="button" className="btn btn-primary btn-sm" disabled={!query.data?.sandboxEnabled||busy} onClick={()=>{setSelected(c.provider);setOperation("verify");setMessage("");setOk(false);}}>{connected?"Replace test credential":"Test connection"}</button>
            {connected&&<button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>{setSelected(c.provider);setOperation("disconnect");setMessage("");}}>Disconnect</button>}
          </div>
        </section>;
      })}
      {current&&<form key={selected+operation} onSubmit={submit} style={{border:"1px solid var(--border-color)",padding:16,marginTop:12}}>
        <h3>{operation==="verify"?"Verify sandbox connection":"Disconnect"} — {current.name}</h3>
        {operation==="verify"&&<>
          {selected==="MONNIFY"?<>
            <label className="form-label" htmlFor="monnify-test-api">Sandbox API key</label>
            <input id="monnify-test-api" name="monnifyApiKey" type="password" autoComplete="off" maxLength={256} required className="form-control"/>
            <label className="form-label" htmlFor="monnify-test-secret">Sandbox secret key</label>
            <input id="monnify-test-secret" name="monnifySecretKey" type="password" autoComplete="off" maxLength={256} required className="form-control"/>
            <label className="form-label" htmlFor="monnify-test-contract">Sandbox contract code</label>
            <input id="monnify-test-contract" name="monnifyContractCode" inputMode="numeric" autoComplete="off" maxLength={20} required className="form-control"/>
          </>:<>
            <label className="form-label" htmlFor="merchant-test-credential">Paystack Test Secret Key</label>
            <input id="merchant-test-credential" name="credential" type="password" autoComplete="off" maxLength={512} required className="form-control"/>
          </>}
          {selected!=="MONIEPOINT_POS"&&selected!=="PAYSTACK"&&<>
            <label className="form-label" htmlFor="merchant-test-reference">Successful test transaction reference</label>
            <input id="merchant-test-reference" name="reference" maxLength={128} required className="form-control" autoComplete="off"/>
          </>}
          <label style={{display:"block",margin:"12px 0"}}><input type="checkbox" name="sandbox" value="yes" required/> I am using test credentials only. No real patient transaction will be credited.</label>
        </>}
        <label className="form-label" htmlFor="merchant-confirm-password">Your Zakatech administrator password (not your bank password)</label>
        <input id="merchant-confirm-password" name="password" type="password" autoComplete="current-password" className="form-control" required maxLength={128}/>
      <FactorField operation={operation==="verify"?"verify":"disconnect"}/>
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy?"Working…":operation==="verify"?"Verify and save test connection":"Confirm disconnect"}</button>
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setSelected(null)}>Cancel</button>
        </div>
        {busy&&<p role="status" style={{marginTop:12}}>Checking your key with Paystack…</p>}
      </form>}
      {message&&<div role={ok?"status":"alert"} style={{marginTop:12,padding:12,borderRadius:8,fontWeight:500,
        border:"1px solid "+(ok?"#16a34a":"#dc2626"),background:ok?"rgba(22,163,74,0.08)":"rgba(220,38,38,0.08)",color:ok?"#166534":"#991b1b"}}>{message}</div>}
      {query.data&&<CloudMerchantWebhookSettings key={query.data.providers.find(p=>p.provider==="PAYSTACK")?.verifiedAt||"none"} enabled={query.data.webhookEnabled} connected={query.data.providers.filter(p=>p.verifiedAt).map(p=>p.provider)}/>}
      {query.data?.checkoutEnabled&&<ReturnApprovals/>}
      {query.data&&<CloudPaystackTestPatients/>}
    </div>
  </div>;
}


function MerchantEnrollment(){
  const user=useAuthStore(s=>s.user);
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState("");
  const url=endpoint+"/enrollment";
  const state=useQuery({queryKey:["merchant-enrollment",hospitalCode(),user?.id],retry:false,
    queryFn:async()=>(await api.get<{state:string}>(url)).data.state});
  const [issued,setIssued]=useState<{secret:string;qr:string}|null>(null);
  async function start(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending)return;
    const data=new FormData(event.currentTarget);
    event.currentTarget.reset();
    setPending(true);setNotice("");
    try{
      const {data:r}=await api.post<{uri:string;secret:string}>(url+"/start",{password:data.get("password")});
      const qr=await import("qrcode").then(q=>q.toDataURL(r.uri,{width:200})).catch(()=>"");
      setIssued({secret:r.secret,qr});
    }catch(error:any){setNotice(error?.response?.data?.error||"Could not set up the authenticator. Refresh before retrying.");}
    finally{setPending(false);}
  }
  async function activate(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending)return;
    const data=new FormData(event.currentTarget);
    event.currentTarget.reset();
    setPending(true);setNotice("");
    try{
      await api.post(url,{password:data.get("password"),factor:data.get("factor")});
      setNotice("Activated. Wait for the next code before changing payment settings.");
    }catch(error:any){setNotice(error?.response?.data?.error||"Could not confirm activation. Refresh before retrying.");}
    finally{await state.refetch();setPending(false);}
  }
  return <section style={{padding:16,border:"1px solid var(--border-color)",borderRadius:12}}>
    <strong>Payment authenticator</strong>
    {state.isLoading?<p>Checking enrollment…</p>:state.isError?<p>Enrollment unavailable.</p>:
      state.data==="ACTIVE"?<p>Authenticator app active. Use a fresh code for each change, or ask for an email code.</p>:
      state.data==="PENDING"?<form onSubmit={activate}>
        <p>Enter the 6-digit code from your authenticator app to switch it on.</p>
        <label>Administrator password<input className="form-control" name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        <label>Authenticator code<input className="form-control" name="factor" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required maxLength={6}/></label>
        <button className="btn btn-primary" disabled={pending}>Activate authenticator</button>
      </form>:issued?<div>
        <p>Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator or similar). It is shown once.</p>
        {issued.qr&&<img alt="Authenticator set-up code" src={issued.qr} width={200} height={200}/>}
        <p>Or type this key: <code style={{userSelect:"all"}}>{issued.secret}</code></p>
        <button className="btn btn-primary" type="button" onClick={()=>{setIssued(null);void state.refetch();}}>I have added it</button>
      </div>:<form onSubmit={start}>
        <p>Optional. You can confirm payment changes with a code sent to your email, or set up an authenticator app on your phone for stronger protection.</p>
        <label>Administrator password<input className="form-control" name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        <button className="btn btn-primary" disabled={pending}>Set up authenticator</button>
      </form>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}

function ReturnApprovals(){
  const user=useAuthStore(s=>s.user);
  const url=endpoint+"/returns";
  type Item={id:string;requester:string;kind:string;refund_id:string;amount_kobo:number;transaction_id:string;receipt_no:string;resolution:string|null};
  const queue=useQuery({queryKey:["return-approval",hospitalCode(),user?.id],retry:false,queryFn:async()=>(await api.get<Item[]>(url)).data});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  return <section>
    {message&&<p role="status">{message}</p>}
    {queue.data?.map(row=><form key={row.id} onSubmit={async e=>{
      e.preventDefault();
      const form=e.currentTarget,data=new FormData(form);
      const approve=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value==="approve";
      setBusy(true);form.reset();
      try{
        const result=await api.post(url+"/"+row.id,{password:data.get("password"),factor:data.get("factor"),sandboxOnly:true,approve});
        setMessage(result.data.approved?"Credit recorded · "+result.data.receipt:"Request rejected.");
      }catch{setMessage("Unable to confirm. Check provider evidence and use a fresh code.");}
      finally{setBusy(false);void queue.refetch();}
    }}>
      <h4>Paystack test {row.kind} · ₦{(row.amount_kobo/100).toFixed(2)}</h4>
      <p>Requested by {row.requester} · Receipt {row.receipt_no} · Transaction {row.transaction_id} · Refund {row.refund_id}</p>
      <p>{row.resolution==="CANCELLED"?"Late payment after cancellation. Record credit only.":"Approval reverses the test payment and reopens the bill."}</p>
      <label>Current password<input required type="password" name="password" autoComplete="off"/></label>
      <FactorField operation="returns"/>
      <button disabled={busy} value="approve">Verify and approve</button>
      <button disabled={busy} value="reject">Reject request</button>
    </form>)}
  </section>;
}
