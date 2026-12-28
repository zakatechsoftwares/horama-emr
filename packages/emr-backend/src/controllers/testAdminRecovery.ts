import type {Request,Response} from "express";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import {currentHospital} from "../lib/tenant";
import {scopedAdmin,testAdmin,sessionClaim} from "../lib/testAdminSession";
import {automaticPilot} from "../services/cloudPilotScope";
import {randomBytes,createHash} from "node:crypto";
import {cloudEmailConfigured,sendCloudEmail} from "../services/cloudEmail";
import {durableLoginSucceeded} from "../lib/durableLoginThrottle";
import {wsManager} from "../lib/wsManager";

export async function recoverTestAdmin(req:Request,res:Response){
  res.set("Cache-Control","no-store");
  const hospital=currentHospital();
  if(!scopedAdmin(testAdmin)||!hospital||hospital!==process.env.CLOUD_PAYMENT_PILOT_HOSPITAL||
    req.body?.hospital!=="payment-pilot-a"||req.headers.authorization||req.body?.refreshToken)return res.sendStatus(404);
  // The fictional account has a placeholder login email. Only the owner can
  // link its private recovery mailbox through the isolated service settings.
  const email=process.env.PILOT_ADMIN_RECOVERY_EMAIL?.trim();
  if(!email || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email) ||
    /\.(invalid|example|localhost)$/i.test(email) || !cloudEmailConfigured())return res.sendStatus(503);

  const {token,newPassword}=req.body;
  const request=req.body.action==="request";
  if(request ? Object.keys(req.body).some(k=>!["action","hospital"].includes(k)) :
    (req.body.action!=="reset"||typeof token!=="string"||!/^[\w-]{43}$/.test(token)||
     typeof newPassword!=="string"||newPassword.trim().length<12||Buffer.byteLength(newPassword)>72))
    return res.sendStatus(400);

  const secret=request?randomBytes(32).toString("base64url"):token;
  try{
    const result=await prisma.$transaction(async tx=>{
      if(!await automaticPilot(tx))return false;
      const [staff]=await tx.$queryRaw<{passwordHash:string}[]>`SELECT "passwordHash" FROM cloud_emr.users
        WHERE id=${testAdmin} AND "staffId"=${testAdmin} AND role='ADMIN' AND "isActive" FOR UPDATE`;
      if(!staff)return false;
      // The row lock serializes redemption. Updating the password changes
      // the revision, invalidating every outstanding link and old session.
      const {revision}=sessionClaim(testAdmin,staff.passwordHash);
      if(!revision)return false;
      const entityId=createHash("sha256").update(JSON.stringify([revision,email,secret])).digest("hex");
      const recent={userId:testAdmin,entity:"SESSION",action:"TEST_ADMIN_RESET_REQUEST",
        createdAt:{gt:new Date(Date.now()-15*60_000)}};
      if(request){
        const issued=await tx.auditLog.findMany({where:recent,orderBy:{createdAt:"desc"},take:3,select:{createdAt:true}});
        if(issued.length>=3||issued[0]?.createdAt.getTime()>Date.now()-60_000)return "paused";
        await tx.auditLog.create({data:{userId:testAdmin,entity:"SESSION",action:recent.action,entityId}});
        return "send";
      }
      if(!await tx.auditLog.findFirst({where:{...recent,entityId},select:{id:true}}))return false;
      const passwordHash=await bcrypt.hash(newPassword,12);
      await tx.user.update({where:{id:testAdmin},data:{passwordHash}});
      await tx.refreshToken.updateMany({where:{userId:testAdmin,revoked:false},data:{revoked:true}});
      await tx.auditLog.create({data:{userId:testAdmin,entity:"SESSION",action:"TEST_ADMIN_PASSWORD_RESET"}});
      return true;
    });
    if(result==="paused")return res.sendStatus(429);
    if(!result)return res.sendStatus(403);
    if(result==="send"){
      const link="https://cloud-horama-web-staging.up.railway.app/login?hospital=payment-pilot-a#reset="+secret;
      await sendCloudEmail(email,"Reset your Zakatech EMR Cloud test password",
        "Choose a new password for pilot-admin at the Paystack TEST hospital. This private link works once within 15 minutes.\n\n"+
        link+"\n\nIf you did not request this, ignore this email. Do not forward this link.",secret);
      return res.sendStatus(202);
    }
    wsManager.disconnectTestAdmin(testAdmin);
    await durableLoginSucceeded(hospital,testAdmin);
    return res.json({ok:true});
  }catch{return res.sendStatus(503)}
}
