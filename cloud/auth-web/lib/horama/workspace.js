"use client";
import {useState} from "react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {Shell,useStaff} from "../staff-shell.js";
import {HoramaContext} from "./adapter.js";
import {Toaster} from "react-hot-toast";

export default function HoramaWorkspace({title,subtitle,roles=["ADMIN"],staffWorkspace=false,children}){
 const [staff,error]=useStaff(roles);
 const [header,setHeader]=useState({title,subtitle});
 const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false}}}));
 const allowed=staff&&(staffWorkspace||staff.membershipRole==="HOSPITAL_ADMIN");
 return <Shell {...header} staff={staff} nativePage>
  {allowed?<QueryClientProvider client={client}>
   <HoramaContext.Provider value={{hospital:staff.id,role:staff.staffRole,setHeader}}>
    <Toaster/>
    {children}
   </HoramaContext.Provider>
  </QueryClientProvider>:<div className="page-content">
   {error?<p role="alert">{error}</p>:staff?<p role="alert">Hospital administrator access is required.</p>:<p role="status">Loading hospital workspace…</p>}
  </div>}
 </Shell>;
}
