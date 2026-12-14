"use client";
import Link from "next/link";
import {useHorama} from "./adapter.js";

export const targets={
 "/reception/register":"/clinical",
 "/reception/patients":"/reception/tasks?section=patient-search",
 "/reception/appointments":"/reception/tasks?section=appointments",
 "/laboratory/queue":"/worklist?section=test-queue",
 "/laboratory/parameters":"/laboratory",
 "/radiology/queue":"/radiology?section=requests",
 "/admin/wards":"/setup?section=wards",
 "/admin/users":"/hospital?section=staff"
};

export default function HoramaLink({href,...props}){
 const {hospital}=useHorama();
 const [path,query]=(targets[href]??href).split("?");
 const params=new URLSearchParams(query);
 params.set("hospital",hospital);
 return <Link {...props} href={path+"?"+params}/>;
}
