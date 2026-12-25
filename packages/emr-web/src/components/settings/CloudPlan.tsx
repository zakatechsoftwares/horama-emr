"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { hospitalCode } from "@/lib/hospital";
import { useAuthStore } from "@/store/authStore";

type Plans = {plans:{code:string;name:string;kobo:string}[];selection:string|null;current:string|null;outstanding:boolean};
const price = new Intl.NumberFormat("en-NG",{currency:"NGN",style:"currency"});
export function CloudPlan() {
  const client = useQueryClient();
  const user = useAuthStore(s=>s.user);
  const key = ["hospital-plan",hospitalCode(),user?.id];
  const [choice,setChoice] = useState("");
  const query = useQuery({
    queryKey:key, retry:false,
    queryFn:async()=> (await api.get<Plans>("/cloud/plan")).data,
  });
  const save = useMutation({
    mutationFn:async(code:string)=>(await api.post<Plans>("/cloud/plan",{code})).data,
    onSuccess:data=>{client.setQueryData(key,data); setChoice(""); void client.invalidateQueries({queryKey:["cloud-modules"]});},
    onError:()=>{void query.refetch();}
  });
  const data=query.data;
  if(query.isLoading) return <p>Loading subscription…</p>;
  if(!data || query.isError) return <p role="alert">{(query.error as any)?.response?.data?.error || "Subscription details are unavailable. Try again later."}</p>;
  const name=(code:string|null)=>data.plans.find(p=>p.code===code)?.name || code || "None";
  return <section className="card" style={{padding:24,maxWidth:720}}>
    <h2>Hospital subscription</h2>
    <p>Current plan: {name(data.current)}</p>
    <p>Next invoice: <strong>{name(data.selection)}</strong></p>
    {data.outstanding ? <p>Pay the open invoice before changing plans.</p> :
    <form onSubmit={e=>{e.preventDefault(); if(choice && choice!==data.selection)save.mutate(choice);}}>
      <label className="form-label" htmlFor="subscription-plan">Monthly plan for the next invoice</label>
      <select className="form-control" id="subscription-plan" value={choice} onChange={e=>{save.reset();setChoice(e.target.value)}} disabled={save.isPending}>
        <option value="">Choose a plan</option>
        {data.plans.map(p=><option key={p.code} value={p.code}>{p.name} · {price.format(Number(p.kobo)/100)} per month</option>)}
      </select>
      <ul style={{margin:"12px 0",paddingLeft:18,lineHeight:1.6}}>
        <li><strong>Basic</strong>: outpatient clinic (registration, consultations, prescriptions, laboratory, pharmacy and stock, billing, wallets, antenatal care).</li>
        <li><strong>Standard</strong>: Basic plus admissions and wards, labour ward and newborns, blood transfusion, HMO and corporate accounts, shift handovers, expense approvals.</li>
        <li><strong>Premium</strong>: Standard plus theatre and operation notes, duty roster and payroll.</li>
      </ul>
      <p>During the free trial a new choice applies at once; after payment it applies from the next invoice. Saving creates no charge and leaves existing invoices unchanged.</p>
      <button className="btn btn-primary" disabled={save.isPending || !choice || choice===data.selection}>Save plan</button>
    </form>}
    {save.isSuccess && <p role="status">Plan saved for the next invoice.</p>}
    {save.isError && <p role="alert">{(save.error as any)?.response?.data?.error || "Could not save this plan."}</p>}
  </section>;
}
