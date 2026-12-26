"use client";
import {useState,type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {api} from "@/lib/api";
import {hospitalCode} from "@/lib/hospital";
import {useAuthStore} from "@/store/authStore";

type Entry={kind:string;revision:number;at:string;returned:number;details:{
  amount?:number;reason?:string;transactionId?:string;grossKobo?:number;feeKobo?:number;expectedFeeKobo?:number;netKobo?:number;refundKobo?:number
}};
type Order={statement?:{id:string;fee:number;net:number};returns:{refund:string;amount:number;approved:boolean|null;credit:string|null}[];source:string|null;creator:string|null;id:string;invoice:string;reference:string;receipt:string|null;provider:string;transaction:string|null;
  created:string;gross:number;status:string;resolution:string|null;held:boolean;reason:string|null;history:Entry[]};
const money=(n=0)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n/100);
const endpoint="/payments/pilot-finance";
const status=(o:Order)=>o.returns?.some(r=>r.approved)?"Returned":o.statement?"Provider verified":o.resolution?(o.resolution==="CANCELLED"&&o.status==="VERIFIED"?"Review":"Closed"):o.held||o.status==="REVIEW"||(!o.receipt&&o.status==="VERIFIED")?"Review":
  !o.receipt?"Pending":o.history[0]?.kind==="MATCH"?"Matched":o.history[0]?.kind==="REVIEW"?"Review":"Awaiting statement";
const fields=[["gross","Gross"],["expectedFee","Expected fee"],["fee","Statement fee"],["returned","Total returned"],["net","Net settlement"]];
function kobo(raw:FormDataEntryValue|null){
  const value=String(raw);
  if(!/^-?\d+(\.\d{1,2})?$/.test(value))throw new Error("Invalid amount");
  return Math.round(Number(value)*100);
}

export default function PilotFinance(){
  const user=useAuthStore(s=>s.user);
  const query=useQuery({queryKey:["pilot-finance",hospitalCode(),user?.id],retry:false,
    queryFn:async()=>(await api.get<{rows:Order[]}>(endpoint)).data.rows});
  const [filter,setFilter]=useState("All");
  const [search,setSearch]=useState("");
  const [selected,setSelected]=useState("");
  const [action,setAction]=useState("STATEMENT");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const rows=(query.data||[]).filter(o=>(filter==="All"||status(o)===filter)&&
    [o.invoice,o.receipt,o.provider,o.transaction,o.reference].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const order=rows.find(o=>o.id===selected);
  const latest=order?.history[0];
  const remaining=order?order.gross-(latest?.returned||0):0;
  const total=(fn:(o:Order)=>number)=>money(rows.reduce((n,o)=>n+fn(o),0));
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!order||busy)return;
    const form=new FormData(e.currentTarget);
    setBusy(true);setMessage("");
    try{
      const values=action==="STATEMENT"?{transactionId:form.get("transactionId"),
        ...Object.fromEntries(fields.map(([key])=>[key,kobo(form.get(key))]))}:
        {amount:kobo(form.get("amount")),reason:form.get("reason")};
      const {data}=await api.post(endpoint+"/"+order.id,{...values,revision:latest?.revision||0,kind:action,sandboxOnly:true});
      setAction("STATEMENT");
      setMessage(data.kind==="MATCH"?"Statement matched.":data.kind==="REVIEW"?"Mismatch recorded. Review the statement.":"Simulation recorded. Check the updated statement.");
    }catch(err:any){setMessage(err?.response?.data?.error||"Check the amounts and refresh history before retrying.");}
    finally{await query.refetch();setBusy(false);}
  }
  if(query.isError)return <p role="alert">Test reconciliation unavailable. Check pilot access.</p>;
  if(query.isLoading)return <p>Loading test orders…</p>;
  return <section style={{display:"grid",gap:16,marginTop:16}}>
    <p>Latest 100 pilot orders · Manual NGN matches are simulations. Only “Provider verified” uses settlement data from Paystack. Simulations leave patient bills and provider funds unchanged.</p>
    <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
      <input className="form-control" style={{maxWidth:340}} aria-label="Search test orders" placeholder="Invoice, provider, receipt or transaction" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select className="form-control" style={{maxWidth:220}} aria-label="Reconciliation status" value={filter} onChange={e=>setFilter(e.target.value)}>
        {["All","Pending","Awaiting statement","Matched","Review","Closed","Returned","Provider verified"].map(s=><option key={s}>{s}</option>)}
      </select>
      <button className="btn btn-secondary" onClick={()=>void query.refetch()}>Refresh</button>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12}}>
      {[["Posted",total(o=>o.receipt?o.gross:0)],["Simulated returns",total(o=>o.history[0]?.returned||0)],
        ["Matched fees",total(o=>status(o)==="Matched"?o.history[0].details.feeKobo||0:0)],
        ["Matched net",total(o=>status(o)==="Matched"?o.history[0].details.netKobo||0:0)],
        ["Needs review",rows.filter(o=>status(o)==="Review").length]].map(([label,value])=>
        <div key={label} className="glass" style={{padding:16}}>{label}<div style={{fontSize:20,fontWeight:700}}>{value}</div></div>)}
    </div>
    {message&&<p role="status">{message}</p>}
    {order&&<article className="glass" style={{padding:18,overflowWrap:"anywhere"}}>
      <strong>{order.invoice} · {money(order.gross)} · {status(order)}</strong>
      <p>{order.reference} · {order.receipt||"No posted receipt"}</p>
      {order.source==="PROVIDER_WEBHOOK"&&<p>Confirmed by {order.provider} · Transaction {order.transaction} · Link created by staff ID {order.creator}</p>}
      {order.statement?<p>Original Paystack settlement {order.statement.id} · Fee {money(order.statement.fee)} · Net {money(order.statement.net)}</p>:
        order.provider==="PAYSTACK"&&order.receipt&&!order.returns.some(r=>r.approved!==false)&&
        <form key={"statement"+order.id} onSubmit={async e=>{
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          setBusy(true);
          try{
            await api.post(endpoint+"/"+order.id+"/statement",{sandboxOnly:true,settlementId:data.get("batch")});
            setMessage("Single-payment settlement confirmed by Paystack.");await query.refetch();
          }catch{setMessage("Settlement unconfirmed. Review the provider statement.");}finally{setBusy(false);}
        }}>
          <label>Paystack test settlement ID<input name="batch" required pattern="[1-9][0-9]{0,29}"/></label>
          <button disabled={busy}>Check provider report</button>
        </form>}
      {order.returns?.map((r,i)=><p key={i}>Paystack refund {r.refund} · {money(r.amount)} · {r.credit||(r.approved===false?"Rejected":"Awaiting approval")}</p>)}
      {order.provider==="PAYSTACK"&&order.status==="VERIFIED"&&(order.receipt||order.resolution==="CANCELLED")&&
        <form key={order.id} onSubmit={async e=>{
          e.preventDefault();
          const form=e.currentTarget,data=new FormData(form);
          setBusy(true);
          try{
            await api.post(endpoint+"/"+order.id+"/returns",{sandboxOnly:true,kind:data.get("kind"),amount:kobo(data.get("value")),refundId:data.get("refund")});
            form.reset();setMessage("Sent for independent approval.");await query.refetch();
          }catch{setMessage("Check the processed Paystack refund and amount.");}finally{setBusy(false);}
        }}>
          <h4>Record a processed test return</h4>
          <p>Approval posts a credit to the test bill. A late payment after cancellation receives a credit record only.</p>
          <label>Return type<select name="kind"><option>REFUND</option><option>REVERSAL</option></select></label>
          <label>Paystack refund ID<input name="refund" required pattern="[1-9][0-9]{0,29}"/></label>
          <label>Amount (₦)<input name="value" type="number" required min="0.01" max={order.gross/100} step="0.01"/></label>
          <button className="btn btn-primary" disabled={busy}>Request approval</button>
        </form>}
      {order.resolution&&<p>Resolution · {order.resolution}</p>}
      {order.held&&!order.resolution&&<p role="alert">Posting held · {order.reason?.replaceAll("_"," ")}. Do not collect again.</p>}
      {order.receipt&&!order.held&&<form key={order.id+action+latest?.revision} onSubmit={save}>
        <fieldset disabled={busy} style={{border:0,padding:0,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:12}}>
          <label>Action<select aria-label="Reconciliation action" className="form-control" value={action} onChange={e=>setAction(e.target.value)}>
            <option value="STATEMENT">Check statement</option>
            {remaining>0&&<option value="REFUND">Simulate refund</option>}
            {remaining===order.gross&&<option value="REVERSAL">Simulate reversal</option>}
          </select></label>
          {action==="STATEMENT"?<>
            <label>Test transaction ID<input name="transactionId" className="form-control" required pattern="[0-9]{1,30}" autoComplete="off"/></label>
            {fields.map(([name,label])=><label key={name}>{label} (₦)<input name={name} className="form-control" required type="number" min={name==="net"?-10000:0} max={10000} step="0.01"/></label>)}
          </>:<>
            <label>Amount up to {money(remaining)}<input className="form-control" type="number" step="0.01" min="0.01" max={remaining/100} name="amount" required readOnly={action==="REVERSAL"} defaultValue={action==="REVERSAL"?remaining/100:undefined}/></label>
            <label>Reason<select className="form-control" name="reason" required defaultValue=""><option value="">Choose reason</option><option value="DUPLICATE">Duplicate</option><option value="ERROR">Error</option><option value="CANCELLED">Cancelled</option></select></label>
          </>}
          <button className="btn btn-primary" disabled={busy}>{action==="STATEMENT"?"Compare and save":"Record simulation"}</button>
        </fieldset>
      </form>}
      {order.history.map(h=><p key={h.revision}>{new Date(h.at).toLocaleString()} · {h.kind} · {h.details.reason?
        money(h.details.amount)+" · "+h.details.reason:
        "ID "+h.details.transactionId+" · Gross "+money(h.details.grossKobo)+" · Fee "+money(h.details.feeKobo)+" (expected "+money(h.details.expectedFeeKobo)+") · Returned "+money(h.details.refundKobo)+" · Net "+money(h.details.netKobo)}</p>)}
    </article>}
    <div style={{overflowX:"auto",maxHeight:440}}><table className="table" style={{width:"100%",textAlign:"left"}}>
      <thead><tr>{["Invoice","Provider","Transaction","Gross","Returned","Status"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(o=><tr key={o.id}><td><button className="btn btn-secondary" disabled={busy} onClick={()=>{setSelected(o.id);setAction("STATEMENT");setMessage("");}}>{o.invoice}</button></td>
        <td>{o.provider}</td><td>{o.transaction||"—"}</td><td>{money(o.gross)}</td><td>{money(o.history[0]?.returned)}</td><td>{status(o)}</td></tr>)}</tbody>
    </table>{!rows.length&&<p>No matching pilot orders.</p>}</div>
  </section>;
}
