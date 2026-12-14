"use client";
import {createContext,useContext,useEffect} from "react";
import {useQuery} from "@tanstack/react-query";

export const HoramaContext=createContext(null);
export const useHorama=()=>useContext(HoramaContext);

export function useAuthStore(){return {user:{role:useHorama().role}};}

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
  const error=message||"The hospital request could not be completed.";
  throw Object.assign(Error(error),{response:{status:response.status,data:{error}}});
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

const department=(op,values=[],key=crypto.randomUUID())=>request("/api/cloud/clinical",hospitalId(),{action:"DEPARTMENT",op,values,key});

async function incidents(id=null){
 return department(window.location.pathname==="/staff/incidents"?"horama.myIncidents":"horama.incidents",[id]);
}
async function incidentChange(id,action,data,key){
 await department("operations.call",["incident."+action,JSON.stringify({id,...data})],key);
 const [updated]=await incidents(id);
 if(!updated)throw Error("The incident is no longer available.");
 return updated;
}
export async function getTheaterRooms(){
 const {rooms}=await department("setup.list");
 return rooms.map(room=>({id:room.roomId,name:room.name,description:room.description,isActive:room.active}));
}
const saveTheaterRoom=body=>department("setup.save",["room.save",JSON.stringify(body)]);
export function createTheaterRoom({name,description}){
 return saveTheaterRoom({name,description,active:true});
}
export async function updateTheaterRoom(id,changes){
 const existing=(await getTheaterRooms()).find(room=>room.id===id);
 if(!existing)throw Error("The theater room is no longer available.");
 return saveTheaterRoom({
  roomId:id,name:changes.name??existing.name,active:changes.isActive??existing.isActive,
  ...(Object.hasOwn(changes,"description")?{description:changes.description}:{})
 });
}

const shifts={MORNING:"Morning",AFTERNOON:"Afternoon",NIGHT:"Night",DAY:"Day",ON_CALL:"On Call"};
const office=(task,data={})=>department("office.call",[task,JSON.stringify(data)]);
async function handovers(){
 return (await office("handover.list")).map(row=>({
  ...row,id:row.handoverId,shift:shifts[row.shift]||row.shift,submittedBy:row.submittedByStaff,takenOverBy:row.takenOverByStaff
 }));
}

async function services(){
 const {services}=await department("setup.list");
 return services.map(row=>({...row,id:row.serviceId,isActive:row.active}));
}
async function saveService(id,value){
 const existing=id&&(await services()).find(row=>row.id===id);
 if(id&&!existing)throw Error("Service unavailable.");
 const price=Number(value.price??existing?.price);
 if(!Number.isFinite(price))throw Error("Enter a valid price.");
 return department("setup.save",["service.save",JSON.stringify({
  serviceId:id||"",name:value.name??existing?.name,category:existing?.category??value.category,
  price:price.toFixed(2),active:value.isActive??existing?.isActive??true,
  ...(Object.hasOwn(value,"code")?{code:value.code}:{}),
  ...(Object.hasOwn(value,"description")?{description:value.description}:{})
 })]);
}

export const api={
 async get(path){
  if(path==="/incidents")return {data:await incidents()};
  if(path==="/wards")return {data:await department("horama.wards")};
  if(path==="/handovers")return {data:await handovers()};
  if(path==="/services?all=true")return {data:await services()};
  if(path!=="/users")throw Error("This screen has no Cloud adapter for "+path);
  return {data:await users()};
 },
 async post(path,data){
  if(path==="/incidents")return {data:await department("operations.call",["incident.create",JSON.stringify(data)])};
  if(path==="/services")return {data:await saveService(null,data)};
  if(path==="/handovers")return {data:await office("handover.submit",{...data,shift:data.shift.toUpperCase().replaceAll(" ","_")})};
  const handover=path.match(/^\/handovers\/([^/]+)\/takeover$/);
  if(handover)return {data:await office("handover.takeover",{handoverId:handover[1],notes:data.takeOverNotes})};
  const incident=path.match(/^\/incidents\/([^/]+)\/responses$/);
  if(!incident)throw Error("Invalid incident response path.");
  const key=crypto.randomUUID(),updated=await incidentChange(incident[1],"respond",{note:data.response},key);
  const response=updated.responses.find(item=>item.id===key);
  if(!response)throw Error("The response was saved but could not be displayed.");
  return {data:response};
 },
 async patch(path,data){
  if(path.startsWith("/services/"))return {data:await saveService(path.slice(10),data)};
  const incident=path.match(/^\/incidents\/([^/]+)\/status$/);
  if(incident)return {data:await incidentChange(incident[1],"status",{status:data.status})};
  if(!path.startsWith("/users/")||typeof data.isActive!=="boolean")throw Error("Invalid staff access change.");
  return {data:await request("/api/cloud/admin",hospitalId(),{action:"STAFF_HOLD",staffId:decodeURIComponent(path.slice(7)),paused:!data.isActive})};
 }
};

export function AdminDashboardError(){
 const {error}=useQuery({queryKey:["admin-users"],queryFn:users,throwOnError:false});
 return error?<p className="notice error" role="alert">{error.message}</p>:null;
}
