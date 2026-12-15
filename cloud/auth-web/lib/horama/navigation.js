"use client";
import {useRouter as useNextRouter} from "next/navigation";
import {useHorama} from "./adapter.js";

export function useRouter(){
 const router=useNextRouter(),{hospital}=useHorama();
 return {...router,push(href){
  const url=new URL(href,location.origin);
  if(url.origin!==location.origin)return;
  if(url.pathname==="/pharmacy/stock"){
   url.pathname="/setup";url.searchParams.set("section","drugs");
  }
  url.searchParams.set("hospital",hospital);
  router.push(url.pathname+url.search+url.hash);
 }};
}
