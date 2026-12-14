"use client";
import Link from "next/link";
import {useHorama} from "./adapter.js";

const targets={
 "/admin/services":"/setup?section=services",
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
