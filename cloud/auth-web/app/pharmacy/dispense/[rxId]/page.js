"use client";
import {useParams} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {useRef,useState} from "react";
import HoramaWorkspace from "../../../../lib/horama/workspace.js";
import {clinicalQueue,department} from "../../../../lib/horama/adapter.js";
import Link from "../../../../lib/horama/link.js";

function DispenseLine({line,rxId}){
 const [open,setOpen]=useState(false);
 const client=useQueryClient();
 const pending=useRef(null);
 const lots=useQuery({queryKey:["dispense-lots",line.id],queryFn:()=>department("pharm.lots",[line.id]),enabled:open});
 const dispense=useMutation({
  mutationFn:async({lot,quantity})=>{
   const signature=JSON.stringify([lot,quantity]);
   if(pending.current?.signature!==signature)pending.current={signature,key:crypto.randomUUID()};
   return department("pharm.dispense",[line.id,lot,quantity],pending.current.key);
  },
  onSuccess:async()=>{
   pending.current=null;
   setOpen(false);
   await client.invalidateQueries({queryKey:["dispense-prescription",rxId]});
   await client.invalidateQueries({queryKey:["dispense-lots",line.id]});
  }
 });
 return <div className="glass" style={{padding:16,marginBottom:12}}>
  <div className="section-title">{line.drugName}</div>
  <p>{[line.dose,line.frequency,line.duration,line.route].filter(Boolean).join(" · ")}</p>
  <p>{line.dispensedQty} of {line.quantity} dispensed</p>
  {line.isCleared&&line.dispensedQty<line.quantity&&
   <button type="button" className="btn btn-secondary" aria-expanded={open} disabled={dispense.isPending} onClick={()=>setOpen(!open)}>{open?"Close batches":"Select batch"}</button>}
  {open&&lots.isLoading&&<p role="status">Checking available batches…</p>}
  {open&&lots.error&&<p role="alert">{lots.error.message}</p>}
  {open&&lots.data?.length===0&&<p>No unexpired batch has stock for this medicine.</p>}
  {open&&!!lots.data?.length&&<form style={{marginTop:12}} onSubmit={event=>{
   event.preventDefault();
   const data=new FormData(event.currentTarget);
   dispense.mutate({lot:data.get("lot"),quantity:Number(data.get("quantity"))});
  }}>
   <fieldset disabled={dispense.isPending}>
    <label>Batch<select className="form-control" name="lot" required defaultValue="">
     <option value="">Select batch</option>
     {lots.data.map(item=><option key={item.id} value={item.id}>{item.batch_number} · expires {item.expiry_date} · {item.quantity} available</option>)}
    </select></label>
    <label>Quantity<input className="form-control" type="number" min="1" max={line.quantity-line.dispensedQty} name="quantity" required/></label>
    <button className="btn btn-primary" type="submit">Confirm dispense</button>
   </fieldset>
  </form>}
  {dispense.error&&<p role="alert">{dispense.error.message}</p>}
  {dispense.isSuccess&&<p role="status">Dispensing recorded.</p>}
 </div>;
}

function Prescription({rxId}){
 const query=useQuery({queryKey:["dispense-prescription",rxId],queryFn:()=>clinicalQueue("horama.rxQueue",new URLSearchParams({status:"PENDING",id:rxId}))});
 const rx=query.data?.[0];
 return <div className="page-content">
  <Link href="/pharmacy" className="btn btn-secondary">Back to pharmacy queue</Link>
  {query.isLoading&&<p role="status">Loading prescription…</p>}
  {query.error&&<p role="alert">{query.error.message}</p>}
  {query.data&&!rx&&<p role="alert">This prescription is unavailable.</p>}
  {rx&&<>
   <h2 className="section-title">{rx.encounter.patient.firstName} {rx.encounter.patient.lastName}</h2>
   <p>{rx.encounter.patient.hospitalNumber} · {rx.status}</p>
   {rx.lines.map(line=><DispenseLine key={line.id} line={line} rxId={rxId}/>)}
  </>}
 </div>;
}

export default function DispensePage(){
 const {rxId}=useParams();
 return <HoramaWorkspace title="Dispense Prescription" subtitle="Review prescribed medicines and batches" roles={["PHARMACIST"]} staffWorkspace>
  <Prescription key={rxId} rxId={rxId}/>
 </HoramaWorkspace>;
}
