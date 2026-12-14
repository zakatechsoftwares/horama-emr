"use client";
import {createContext,useContext,useEffect} from "react";
import {useQuery} from "@tanstack/react-query";

export const HoramaContext=createContext(null);
export const useHorama=()=>useContext(HoramaContext);

export function TopBar({title,subtitle}){
 const {setHeader}=useHorama();
 useEffect(()=>{setHeader({title,subtitle});},[setHeader,title,subtitle]);
 return null;
}

async function request(path,hospital,body){
 const response=await fetch(path,{
  cache:"no-store",credentials:"same-origin",method:body?"POST":"GET",
  headers:{"x-hospital-id":hospital,...(body?{"Content-Type":"application/json"}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 if(!response.ok){
  const message=({401:"Your session expired. Sign in again.",403:"Your account cannot change this staff record.",409:"The staff record changed. Refresh and try again."})[response.status];
  throw Error(message||"The hospital request could not be completed.");
 }
 return response.json();
}

const hospitalId=()=>{
 const id=new URLSearchParams(window.location.search).get("hospital");
 if(!id)throw Error("Select your hospital before opening this workspace.");
 return id;
};
async function users(){
 const hospital=hospitalId();
 const [portal,setup]=await Promise.all([
  request("/api/cloud/admin",hospital),
  request("/api/cloud/clinical",hospital,{action:"DEPARTMENT",op:"setup.list",values:[],key:crypto.randomUUID()})
 ]);
 const access=new Map(portal.staff.map(row=>[row.staffId,row]));
 const paused=new Set(portal.pausedStaff);
 return setup.staff.map(staff=>({
  id:staff.staffId,staffId:staff.staffId,firstName:staff.firstName,lastName:staff.lastName,
  email:"—",phone:null,role:staff.role,isActive:staff.active&&!paused.has(staff.staffId),
  displayStatus:portal.pending?.[staff.staffId]?"Invited":undefined,
  canChangeAccess:portal.hospital.status==="ACTIVE"&&access.get(staff.staffId)?.active===true&&!["ADMIN","PROPRIETOR"].includes(staff.role)
 }));
}

export const api={
 async get(path){
  if(path!=="/users")throw Error("This screen has no Cloud adapter for "+path);
  return {data:await users()};
 },
 async patch(path,data){
  if(!path.startsWith("/users/")||typeof data.isActive!=="boolean")throw Error("Invalid staff access change.");
  return {data:await request("/api/cloud/admin",hospitalId(),{action:"STAFF_HOLD",staffId:decodeURIComponent(path.slice(7)),paused:!data.isActive})};
 }
};

export function AdminDashboardError(){
 const {error}=useQuery({queryKey:["admin-users"],queryFn:users,throwOnError:false});
 return error?<p className="notice error" role="alert">{error.message}</p>:null;
}
