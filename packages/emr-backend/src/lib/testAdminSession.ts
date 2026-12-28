import {createHmac} from "node:crypto";
import {cloudMode,currentHospital} from "./tenant";
import prisma from "./prisma";

export const testAdmin="pilot-admin";
export const scopedAdmin=(id:string)=>cloudMode && process.env.CLOUD_AUTO_PILOT==="on" && id===testAdmin;
export function sessionClaim(id:string,hash:string){
  if(!scopedAdmin(id))return {};
  const key=process.env.JWT_SECRET;
  if(!key||!currentHospital()||!hash)throw Error("Session unavailable");
  return {revision:createHmac("sha256",key).update(JSON.stringify(["test-admin-session",currentHospital(),id,hash])).digest("base64url")};
}
export async function validAdminSession(id:string,revision?:string){
  if(!revision||!currentHospital())return false;
  const user=await prisma.user.findUnique({where:{id},select:{passwordHash:true,isActive:true}});
  return !!user?.isActive && revision===sessionClaim(id,user.passwordHash).revision;
}
