"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { api } from "@/lib/api";

export type ExternalPaymentItem = {id:string;label:string;amount:string;kind:"EXPENSE"|"PAYROLL"};
type Draft = ExternalPaymentItem & {selected:boolean;method:"BANK_TRANSFER"|"CASH"|"POS";reference:string};

export default function ExternalPaymentModal({items,onClose,onSuccess}:{items:ExternalPaymentItem[];onClose:()=>void;onSuccess:()=>void}) {
  const [rows,setRows]=useState<Draft[]>(()=>items.map(item=>({...item,selected:items.length===1,method:"BANK_TRANSFER",reference:""})));
  const [attested,setAttested]=useState(false);
  const [challenge,setChallenge]=useState<string|null>(null);
  const [otp,setOtp]=useState("");
  const [busy,setBusy]=useState(false);
  const selected=rows.filter(r=>r.selected);
  const entries=selected.map(({id,kind,amount,method,reference})=>({id,kind,amount,method,reference}));
  const refs=selected.map(r=>r.reference.trim().toUpperCase());
  const valid=selected.length>0&&selected.length<=50&&refs.every(ref=>/^[A-Z0-9][A-Z0-9._\/-]{2,119}$/.test(ref))&&new Set(refs).size===refs.length&&attested;
  function patch(id:string,change:Partial<Draft>) {
    setRows(prev=>prev.map(r=>r.id===id?{...r,...change}:r));
  }
  async function submit() {
    if(busy||!valid) return;
    setBusy(true);
    try {
      if(!challenge) {
        const {data}=await api.post("/finance/cloud/external-payments/challenge",{entries,paidOutsideEmr:true});
        setChallenge(data.challengeId);
        toast.success("Confirmation code sent to your email.");
      } else {
        const {data}=await api.post("/finance/cloud/external-payments/confirm",{entries,paidOutsideEmr:true,challengeId:challenge,otp});
        toast.success(`Recorded ${data.count} external payment(s). No money was transferred by the EMR.`);
        onSuccess();
      }
    } catch(err:any) {toast.error(err.response?.data?.error||"Could not confirm payment recording. Refresh before retrying.");}
    finally {setBusy(false);}
  }
  return (
    <div className="modal-overlay">
      <div className="modal-content animate-zoom-in" role="dialog" aria-modal="true" aria-label="Record external payments" style={{maxWidth:720,padding:24,maxHeight:"90vh",overflowY:"auto"}}>
        <h2>Record external payments</h2>
        <p style={{color:"var(--text-secondary)"}}>Pay through your own bank, POS or cash first. This records completed payments only and does not send money. Select up to 50 entries and enter a unique receipt or transfer reference for each.</p>
        <fieldset disabled={busy||!!challenge} style={{border:0,padding:0,minWidth:0}}>
          {rows.map(r=><div key={r.id} style={{borderBottom:"1px solid var(--border-color)",padding:"12px 0"}}>
            <label style={{display:"flex",alignItems:"center",gap:8}}>
              <input type="checkbox" checked={r.selected} onChange={e=>patch(r.id,{selected:e.target.checked})}/>
              <strong>{r.label} — ₦{Number(r.amount).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>
            </label>
            {r.selected&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
              <select aria-label={"Method for "+r.label} className="form-control" style={{width:160}} value={r.method} onChange={e=>patch(r.id,{method:e.target.value as Draft["method"]})}>
                <option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option><option value="POS">POS</option>
              </select>
              <input aria-label={"Reference for "+r.label} className="form-control" style={{flex:1,minWidth:180}} placeholder="Transfer / receipt reference" maxLength={120} value={r.reference} onChange={e=>patch(r.id,{reference:e.target.value})}/>
            </div>}
          </div>)}
          <label style={{display:"flex",gap:8,marginTop:16}}>
            <input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)}/>
            I independently verified that the selected amounts have already been paid outside the EMR.
          </label>
        </fieldset>
        {challenge&&<div style={{marginTop:16}}>
          <label className="form-label" htmlFor="external-payment-otp">Email confirmation code (valid for 5 minutes)</label>
          <input id="external-payment-otp" className="form-control" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} disabled={busy}/>
        </div>}
        <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:20,flexWrap:"wrap"}}>
          <button className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          {challenge&&<button className="btn btn-secondary" disabled={busy} onClick={()=>{setChallenge(null);setOtp("");}}>Edit details / request new code</button>}
          <button className="btn btn-primary" disabled={busy||!valid||!!challenge&&otp.length!==6} onClick={submit}>{busy?"Processing…":challenge?"Confirm payment records":"Send confirmation code"}</button>
        </div>
      </div>
    </div>
  );
}
