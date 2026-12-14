"use client";
import {useState} from "react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {Shell,useStaff} from "../../lib/staff-shell.js";
import {AdminDashboardError,HoramaContext} from "../../lib/horama/adapter.js";
import AdminDashboard from "../../lib/horama/generated/admin-dashboard.js";

const initialHeader={title:"Admin Panel",subtitle:"User management & system configuration"};

export default function AdminWorkspace(){
 const [staff,error]=useStaff(["ADMIN"]);
 const [header,setHeader]=useState(initialHeader);
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false}}}));
 const allowed=staff?.membershipRole==="HOSPITAL_ADMIN";
 return <Shell {...header} staff={staff} nativePage>
  {allowed?<QueryClientProvider client={client}>
   <HoramaContext.Provider value={{hospital:staff.id,setHeader}}>
    <AdminDashboardError/>
    <AdminDashboard/>
   </HoramaContext.Provider>
  </QueryClientProvider>:<div className="page-content">
   {error?<p role="alert">{error}</p>:staff?<p role="alert">Hospital administrator access is required.</p>:<p role="status">Loading hospital workspace…</p>}
  </div>}
 </Shell>;
}
