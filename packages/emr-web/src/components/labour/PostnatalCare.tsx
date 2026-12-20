"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";

type Stay = { id:string; status:string; ward?:{name:string}|null; bed?:{bedNo:string}|null };
type Mother = { id:string; patientId:string; deliveryTime:string; admission?:Stay|null;
  patient:{firstName:string; lastName:string; hospitalNumber:string} };

export function MotherActions({ record }: {record:Mother}) {
  const role=useAuthStore(s=>s.user?.role);
  const a=record.admission;
  if(role!=="DOCTOR" && role!=="NURSE") return null;
  const doctor=role==="DOCTOR";
  return <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
    {doctor && <Link className="btn btn-secondary btn-sm" href={`/doctor/patients/${record.patientId}`}>Mother’s folder</Link>}
    {a?.status==="ACTIVE" && <>
      <Link className="btn btn-primary btn-sm" href={`/${doctor?"doctor":"nurse"}/admissions/${a.id}`}>{doctor?"Ward round & prescriptions":"Ward care & medicines"}</Link>
      {doctor && <>
        <Link className="btn btn-secondary btn-sm" href={`/doctor/admissions/${a.id}?transfer=1`}>Transfer ward</Link>
        <Link className="btn btn-secondary btn-sm" href={`/inpatient/${a.id}/discharge`}>Discharge</Link>
      </>}
    </>}
    {a?.status==="PENDING_BED_ASSIGNMENT" && (doctor?<span>Awaiting nursing bed assignment</span>:<Link className="btn btn-primary btn-sm" href="/nurse/admissions">Assign bed</Link>)}
    {a?.status==="PENDING_PAYMENT" && <span>Awaiting payment or clearance</span>}
    {a?.status==="DISCHARGED" && <span>Discharged</span>}
    {!a && <span>Admission not linked. Verify the current stay before transfer.</span>}
  </div>;
}

export function PostnatalList(){
  const [page,setPage]=useState(0);
  const [search,setSearch]=useState("");
  const [q,setQ]=useState("");
  const user=useAuthStore(s=>s.user);
  const {data,isError,isLoading,refetch}=useQuery<{items:Mother[];more:boolean}>({
    queryKey:["postnatal",user?.id,q,page],
    queryFn:async()=>(await api.get("/labour/postnatal",{params:{q,page}})).data,
    refetchInterval:15000,refetchOnWindowFocus:"always",staleTime:0,refetchOnMount:"always"
  });
  return <section className="glass" style={{padding:20}}>
    <h2 className="section-title">Postnatal care</h2>
    <form style={{display:"flex",gap:8,marginBlock:16}} onSubmit={e=>{e.preventDefault();setPage(0);setQ(search.trim())}}>
      <input className="form-control" aria-label="Find mother" placeholder="Mother’s name or hospital number" value={search} onChange={e=>setSearch(e.target.value)}/>
      <button className="btn btn-secondary">Search</button>
    </form>
    {isLoading && <p>Loading deliveries…</p>}
    {isError && <button className="btn btn-secondary" onClick={()=>refetch()}>Could not load deliveries. Retry</button>}
    {data?.items.length===0 && <p>No matching mothers awaiting discharge.</p>}
    {data?.items.map(r=><article key={r.id} style={{paddingBlock:16,borderTop:"1px solid var(--border-color)"}}>
      <strong>{r.patient.firstName} {r.patient.lastName} · {r.patient.hospitalNumber}</strong>
      <p style={{marginBlock:8}}>Recorded {new Date(r.deliveryTime).toLocaleString()} · {r.admission?.ward?.name || "No ward linked"} {r.admission?.bed?.bedNo}</p>
      <Link href={`/${user?.role==="DOCTOR"?"doctor":"nurse"}/labour/${r.id}`}>View completed guide</Link>
      <div style={{marginTop:10}}><MotherActions record={r}/></div>
    </article>)}
    {page>0 && <button className="btn btn-secondary" onClick={()=>setPage(page-1)}>Previous</button>}
    {data?.more && <button className="btn btn-secondary" onClick={()=>setPage(page+1)}>Next</button>}
  </section>
}
