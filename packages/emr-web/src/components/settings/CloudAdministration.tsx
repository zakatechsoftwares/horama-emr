"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { hospitalCode, hospitalName } from "@/lib/hospital";
import { useAuthStore } from "@/store/authStore";

type ExitStatus = {status:"NONE"|"REQUESTED"|"ACKNOWLEDGED"; requestedAt?:string; id?:string};
const endpoint = "/cloud/administration/";
export function CloudAdministration() {
  const user = useAuthStore(s=>s.user);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [open,setOpen]=useState(false);
  const [sent,setSent]=useState<ExitStatus>();
  const query=useQuery({
    queryKey:["offboarding",hospitalCode(),user?.id],retry:false,
    queryFn:async()=> (await api.get<ExitStatus>(endpoint+"offboarding")).data
  });
  const status=query.data?.status==="ACKNOWLEDGED"?query.data:sent||query.data;
  async function submit(form?:FormData) {
    if (busy) return;
    setMessage("");setBusy(true);
    try {
      if (form) {
        const {data}=await api.post<ExitStatus>(endpoint+"offboarding",{
          reason:form.get("reason"),reference:form.get("reference"),confirmation:form.get("confirm")==="yes"
        });
        setSent(data);setOpen(false);void query.refetch();
      } else {
        const {data}=await api.post(endpoint+"export",{});
        if(data?.format!=="ADMINISTRATIVE_V1" || data.clinicalRecordsIncluded!==false) throw Error();
        const link=document.createElement("a");
        const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
        link.href=url;link.download="hospital-administration-"+new Date().toISOString().slice(0,10)+".json";
        link.click();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
        setMessage("Download requested. Keep the exported records in a secure location.");
      }
    } catch(e:any) {setMessage(e.response?.data?.error||"Unable to complete this action. Please try again.");}
    finally {setBusy(false);}
  }
  if(query.isLoading) return <p>Checking administrator access…</p>;
  if(!status || query.isError) return <p role="alert">{(query.error as any)?.response?.data?.error||"Unable to load the hospital account."}</p>;
  return <div style={{maxWidth:760,display:"grid",gap:20}}>
    <section className="glass" style={{padding:24}}>
      <h3 style={{marginTop:0}}>Administrative records</h3>
      <p>{hospitalName()} · {hospitalCode()}</p>
      <p>Download settings, subscription history, invoices and receipts as JSON. This excludes clinical records and staff accounts.</p>
      <button className="btn btn-secondary" disabled={busy} onClick={()=>submit()}>Download administrative records</button>
    </section>
    <section className="glass" style={{padding:24}}>
      <h3 style={{marginTop:0}}>Offboarding review</h3>
      <p>Request a review before leaving Zakatech Cloud. Access and billing continue. No data is deleted. Clinical export and retention require a separate review.</p>
      {status.status!=="NONE" ? <p role="status">{status.status==="ACKNOWLEDGED"?"Acknowledged by operator":"Request received"} · {status.requestedAt && new Date(status.requestedAt).toLocaleDateString("en-GB",{timeZone:"Africa/Lagos"})}<br/>Reference {status.id}</p> :
      !open ? <button className="btn btn-secondary" onClick={()=>setOpen(true)}>Prepare request</button> :
      <form style={{display:"grid",gap:14}} onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget));}}>
        <label>Reason for leaving (exclude patient details)<textarea className="form-control" required name="reason" maxLength={2000} rows={3}/></label>
        <label>Hospital approval reference<input className="form-control" required name="reference" maxLength={250}/></label>
        <label><input required type="checkbox" name="confirm" value="yes"/> I am authorised by {hospitalName()} to request this review.</label>
        <div><button disabled={busy} className="btn btn-primary">Submit review request</button>{" "}
        <button disabled={busy} className="btn btn-secondary" type="button" onClick={()=>setOpen(false)}>Cancel</button></div>
      </form>}
    </section>
    {message && <p role="status">{message}</p>}
  </div>;
}
