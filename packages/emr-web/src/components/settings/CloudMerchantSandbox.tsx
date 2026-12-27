"use client";
import {useRef,useState,type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "@/lib/api";
import {hospitalCode} from "@/lib/hospital";
import {useAuthStore} from "@/store/authStore";

const endpoint="/cloud/merchant-connections/sandbox/intents";
const providers={PAYSTACK:"Paystack",FLUTTERWAVE:"Flutterwave",MONNIFY:"Monnify"} as const;
const purposes={INVOICE:"Sample patient invoice",FAMILY_DEPOSIT:"Sample family deposit",WALLET_DEPOSIT:"Sample patient wallet deposit"} as const;
type Provider=keyof typeof providers;
type Purpose=keyof typeof purposes;
type Intent={resolution?:string;canResolve?:boolean;holdReason?:string;attempts?:number;recoverable?:boolean;posting?:string;events:string[];id:string;provider:Provider;purpose:Purpose;reference:string;amount_kobo:number;status:string;checkout_url:string|null;receipt_no:string|null;created_at:string;verified_at:string|null;verification_source:string|null;connection_current:boolean};
const statuses:Record<string,string>={INITIALIZING:"Initializing / check history",PENDING:"Awaiting verification",REVIEW:"Needs review",VERIFIED:"Sandbox receipt issued"};
function amount(kobo:number){return new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(kobo/100);}
export function CloudMerchantSandbox({enabled,connected}:{enabled:boolean;connected:string[]}) {
  const user=useAuthStore(s=>s.user);
  const [provider,setProvider]=useState<Provider>("PAYSTACK");
  const [purpose,setPurpose]=useState<Purpose>("INVOICE");
  const [value,setValue]=useState("100.00");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const locked=useRef(false);
  const request=useRef<{key:string;id:string}|null>(null);
  const history=useQuery({queryKey:["cloud-merchant-sandbox",hospitalCode(),user?.id],
    queryFn:async()=>(await api.get<{intents:Intent[];checkoutEnabled:boolean}>(endpoint)).data,retry:false,refetchInterval:60000});
  async function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(locked.current||!enabled||!connected.includes(provider))return;
    const form=event.currentTarget, data=new FormData(form);
    const key=JSON.stringify([provider,purpose,value]);
    if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()};
    locked.current=true;setBusy(true);setMessage("");
    try{
      const {data:result}=await api.post<{intent:Intent}>(endpoint,{provider,purpose,amount:value,requestId:request.current.id,sandboxOnly:data.get("sandbox")==="yes",factor:data.get("factor"),password:data.get("password")});
      request.current=null;
      setMessage(result.intent.status==="PENDING"?"Test checkout prepared. Open it from the history below and use only provider test instruments.":"Check the result in the test history. No patient payment was recorded.");
    }catch(e:any){
      setMessage(e?.response?.data?.error||"Request could not be confirmed. Review history before retrying.");
    }finally{
      form.reset();void history.refetch();locked.current=false;setBusy(false);
    }
  }
  async function simulate(event:FormEvent<HTMLFormElement>,id:string){
    event.preventDefault();
    if(locked.current||!enabled)return;
    const form=event.currentTarget,data=new FormData(form);
    locked.current=true;setBusy(true);setMessage("");
    try{
      await api.post(endpoint+"/"+id+"/simulate",{kind:data.get("kind"),sandboxOnly:true,factor:data.get("factor"),password:data.get("password")});
      setMessage("Simulation recorded. No money moved.");
    }catch(e:any){setMessage(e?.response?.data?.error||"Review the test history before retrying.");}
    finally{form.reset();void history.refetch();locked.current=false;setBusy(false);}
  }
  async function verify(id:string){
    if(locked.current||!enabled)return;
    locked.current=true;setBusy(true);setMessage("");
    try{
      const {data}=await api.post<{intent:Intent}>(endpoint+"/"+id+"/check");
      setMessage(statuses[data.intent.status]||"Review the latest status.");
    }catch(e:any){setMessage(e?.response?.data?.error||"Could not check the provider. Try later.");}
    finally{void history.refetch();locked.current=false;setBusy(false);}
  }
  const [attentionOnly,setAttentionOnly]=useState(false);
  const intents=history.data?.intents||[];
  const delayed=(i:Intent)=>!i.resolution&&["INITIALIZING","PENDING"].includes(i.status)&&Date.now()-Date.parse(i.created_at)>=900000;
  const attention=(i:Intent)=>i.resolution?i.resolution==="CANCELLED"&&i.status==="VERIFIED":i.status==="REVIEW"||delayed(i)||i.recoverable||
    (i.status!=="VERIFIED"&&!i.connection_current)||i.posting==="Not posted — review required";
  async function resolve(event:FormEvent<HTMLFormElement>,id:string){
    event.preventDefault();
    if(locked.current)return;
    const data=new FormData(event.currentTarget);
    event.currentTarget.reset();
    locked.current=true;setBusy(true);setMessage("");
    try{
      await api.post(endpoint+"/"+id+"/resolve",{providerChecked:data.has("checked"),outcome:data.get("outcome"),
        receipt:data.get("receipt"),password:data.get("password"),factor:data.get("factor")});
      setMessage("Resolution recorded. Refresh the invoice and verify its outstanding balance.");
    }catch(error:any){setMessage(error?.response?.data?.error||"Refresh history before retrying.");}
    finally{await history.refetch();locked.current=false;setBusy(false);}
  }
  async function recover(event:FormEvent<HTMLFormElement>,id:string){
    event.preventDefault();
    if(locked.current)return;
    const data=new FormData(event.currentTarget);
    event.currentTarget.reset();
    locked.current=true;setBusy(true);setMessage("");
    try{
      await api.post(endpoint+"/"+id+"/recover",{password:data.get("password"),factor:data.get("factor")});
      setMessage("Posting completed. Check the invoice before taking any further payment.");
    }catch(error:any){setMessage(error?.response?.data?.error||"Refresh history and review the invoice.");}
    finally{await history.refetch();locked.current=false;setBusy(false);}
  }
  return <section style={{borderTop:"1px solid var(--border-color)",paddingTop:20,marginTop:20}}>
    <h3>Sandbox checkout &amp; reconciliation</h3>
    <p><strong>Test only.</strong> Use fictional transactions and provider test cards. These records are separate from patient invoices, family accounts, wallets, subscription billing and financial reports. Do not enter real patient details or use a real card.</p>
    <p>Moniepoint POS connection testing is available above. Automated POS checkout requires an approved sandbox terminal and remains disabled.</p>
    {!enabled&&<p>Hosted sandbox checkout is not enabled by the platform.</p>}
    {enabled&&<form onSubmit={create} style={{display:"grid",gap:10,marginBottom:20}}>
      <label className="form-label" htmlFor="sandbox-provider">Provider</label>
      <select id="sandbox-provider" className="form-control" value={provider} onChange={e=>setProvider(e.target.value as Provider)} disabled={busy}>
        {Object.entries(providers).filter(([key])=>key==="PAYSTACK").map(([id,name])=><option key={id} value={id}>{name}{!connected.includes(id)?" — not connected":""}</option>)}
      </select>
      <label className="form-label" htmlFor="sandbox-purpose">Fictional scenario</label>
      <select id="sandbox-purpose" className="form-control" value={purpose} onChange={e=>setPurpose(e.target.value as Purpose)} disabled={busy}>
        {Object.entries(purposes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
      <label className="form-label" htmlFor="sandbox-amount">Test amount in NGN (100–10,000)</label>
      <input id="sandbox-amount" className="form-control" inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)} maxLength={10} required disabled={busy}/>
      <label className="form-label" htmlFor="sandbox-password">Zakatech administrator password</label>
      <input id="sandbox-password" name="password" type="password" autoComplete="current-password" className="form-control" maxLength={128} required disabled={busy}/>
      <label>Authenticator code <input className="form-control" name="factor" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
      <label><input type="checkbox" name="sandbox" value="yes" required disabled={busy}/> I will use fictional test data and no real payment instrument.</label>
      <button type="submit" className="btn btn-primary" disabled={busy||!connected.includes(provider)}>Create sandbox checkout</button>
    </form>}
    <div style={{display:"flex",gap:10,alignItems:"center",justifyContent:"space-between"}}>
      <h4>Recent sandbox transactions</h4>
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>void history.refetch()}>Refresh</button>
    </div>
    {message&&<p role="status">{message}</p>}
    {history.isError&&<p role="alert">History unavailable. Do not assume any payment was verified.</p>}
    {history.isLoading&&<p>Loading test history…</p>}
    {history.data?.intents.length===0&&<p>No fictional transactions yet.</p>}
    {history.data&&<p role="status">{intents.filter(attention).length} need attention · {intents.filter(delayed).length} delayed · {intents.filter(i=>i.recoverable).length} eligible for recovery (latest {intents.length})</p>}
    <label><input type="checkbox" checked={attentionOnly} onChange={e=>setAttentionOnly(e.target.checked)}/> Show only orders needing attention</label>
    {intents.filter(i=>!attentionOnly||attention(i)).map(i=><article key={i.id} style={{borderTop:"1px solid var(--border-color)",padding:"12px 0",overflowWrap:"anywhere"}}>
      <strong>{providers[i.provider]} · {purposes[i.purpose]} · {amount(i.amount_kobo)}</strong>
      <p>{statuses[i.status]||i.status} · {new Date(i.created_at).toLocaleString()}<br/>Reference: {i.reference}</p>
      {delayed(i)&&<p>Pending for 15 minutes or longer. {i.posting?"Check the provider dashboard and request signed redelivery.":"Check provider status."} Do not collect again.</p>}
      {!!i.attempts&&<p>Local recovery attempts · {i.attempts}</p>}
      {i.canResolve&&<details><summary>Resolve after checking the provider</summary>
        <form onSubmit={event=>void resolve(event,i.id)}>
          <p>This closes the old link in the EMR. Confirm the outcome in the provider dashboard first. No money moves here.</p>
          {i.resolution==="CANCELLED"&&<p>Late payment. Link an exact matching manual receipt or ask finance to request a Paystack test credit. Do not collect again.</p>}
          <label>Confirmed outcome<select name="outcome" required defaultValue="">
            <option disabled value="">Choose outcome</option>
            {i.status==="VERIFIED"?<>{!i.resolution&&<option value="REFUNDED">Refund completed externally</option>}
              <option value="MANUAL_POST">Already posted manually</option></>:<option value="CANCELLED">Cancelled at provider, no payment</option>}
          </select></label>
          {i.status==="VERIFIED"&&<label>Existing EMR receipt for manual posting<input name="receipt" maxLength={128}/></label>}
          <label><input type="checkbox" name="checked" required/> I verified this outcome with the original provider.</label>
          <label>Administrator password<input name="password" type="password" autoComplete="current-password" required/></label>
          <label>Authenticator code<input name="factor" inputMode="numeric" pattern="[0-9]{6}" required/></label>
          <button className="btn btn-secondary" disabled={busy}>Record final resolution</button>
        </form>
      </details>}
      {enabled&&i.recoverable&&<form onSubmit={event=>void recover(event,i.id)}>
        <p>Retry local posting or queue clearance using the verified receipt. No new charge.</p>
        <label>Administrator password<input name="password" type="password" required maxLength={128} autoComplete="current-password"/></label>
        <label>Authenticator code<input name="factor" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code"/></label>
        <button disabled={busy} className="btn btn-secondary">Retry local posting</button>
      </form>}
      {i.posting&&<strong>{i.posting}</strong>}
      {i.holdReason&&<p role="alert">Posting held · {i.holdReason.replaceAll("_"," ")}. Do not collect again.</p>}
      {i.receipt_no&&<div style={{padding:12,border:"1px solid var(--border-color)"}}><strong>SANDBOX RECEIPT — NOT PROOF OF REAL PAYMENT</strong><p>{i.receipt_no}<br/>{amount(i.amount_kobo)} · {i.verified_at&&new Date(i.verified_at).toLocaleString()} · {i.verification_source==="WEBHOOK"?"Provider notification":"Manual check"}</p></div>}
      {i.receipt_no&&<>
        <p>Simulation history · {i.events.join(" → ")||"Collected"}</p>
        {!i.posting&&i.purpose==="INVOICE"&&<p>Sample bill balance · {amount(i.events.some(e=>e!=="SETTLED")?i.amount_kobo:0)}</p>}
        {enabled&&!i.posting&&!i.events.some(e=>e!=="SETTLED")&&<form onSubmit={event=>void simulate(event,i.id)}>
          <label>Full amount simulation <select name="kind" required defaultValue="">
            <option disabled value="">Choose an action</option>
            {!i.events.length&&<option value="SETTLED">Settlement</option>}
            <option value="REFUNDED">Refund</option><option value="REVERSED">Reversal</option>
          </select></label>
          <label> Confirm administrator password <input name="password" type="password" required autoComplete="off"/></label>
      <label>Authenticator code <input className="form-control" name="factor" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required/></label>
          <button disabled={busy} className="btn btn-secondary btn-sm">Simulate only</button>
        </form>}
      </>}
      {!i.connection_current&&i.status!=="VERIFIED"&&<p>Connection changed; review using the original provider account. This test cannot be automatically confirmed.</p>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        {enabled&&i.checkout_url&&i.status==="PENDING"&&i.connection_current&&<a href={i.checkout_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">Open test checkout</a>}
        {enabled&&!i.posting&&i.status!=="VERIFIED"&&i.connection_current&&<button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={()=>void verify(i.id)}>Check provider status</button>}
      </div>
    </article>)}
  </section>;
}
