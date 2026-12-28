import type {Request,Response} from "express";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma";
import {currentHospital} from "../lib/tenant";
import {scopedAdmin,testAdmin,sessionClaim} from "../lib/testAdminSession";
import {automaticPilot} from "../services/cloudPilotScope";
import {consumeRecoveryPair} from "../services/cloudMerchantMfa";
import {durableLoginSucceeded} from "../lib/durableLoginThrottle";
import {wsManager} from "../lib/wsManager";

export async function recoverTestAdmin(req:Request,res:Response){
  res.set("Cache-Control","no-store");
  const hospital=currentHospital();
  if(!scopedAdmin(testAdmin)||!hospital||hospital!==process.env.CLOUD_PAYMENT_PILOT_HOSPITAL||
    req.body?.hospital!=="payment-pilot-a"||req.headers.authorization||req.body?.refreshToken)return res.sendStatus(404);
  const {first,second,newPassword}=req.body;
  if(typeof newPassword!=="string"||newPassword.trim().length<12||Buffer.byteLength(newPassword)>72||
    ![first,second].every(v=>typeof v==="string"&&/^\d{6}$/.test(v)))return res.sendStatus(400);
  try{
    const result=await prisma.$transaction(async tx=>{
      if(!await automaticPilot(tx))return false;
      const [staff]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM cloud_emr.users
        WHERE id=${testAdmin} AND "staffId"=${testAdmin} AND role='ADMIN' AND "isActive" FOR UPDATE`;
      if(!staff)return false;
      // Reserve attempts under the same lock as the single-use counters, including failures.
      const allowed=await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_reconfirm_limits(hospital_id,actor_id)
        VALUES(${hospital}::uuid,${testAdmin}) ON CONFLICT(hospital_id,actor_id) DO UPDATE SET
          attempts=CASE WHEN horama_merchant_reconfirm_limits.window_start<=now()-interval '15 minutes'
            THEN 1 ELSE horama_merchant_reconfirm_limits.attempts+1 END,
          window_start=CASE WHEN horama_merchant_reconfirm_limits.window_start<=now()-interval '15 minutes'
            THEN now() ELSE horama_merchant_reconfirm_limits.window_start END
        WHERE horama_merchant_reconfirm_limits.attempts<10
          OR horama_merchant_reconfirm_limits.window_start<=now()-interval '15 minutes'`;
      if(!allowed)return "paused";
      if(!await consumeRecoveryPair(tx,hospital,testAdmin,first,second))return false;
      const passwordHash=await bcrypt.hash(newPassword,12);
      sessionClaim(testAdmin,passwordHash);
      await tx.user.update({where:{id:testAdmin},data:{passwordHash}});
      await tx.refreshToken.updateMany({where:{userId:testAdmin,revoked:false},data:{revoked:true}});
      await tx.auditLog.create({data:{userId:testAdmin,entity:"SESSION",action:"TEST_ADMIN_PASSWORD_RESET"}});
      return true;
    });
    if(result==="paused")return res.sendStatus(429);
    if(!result)return res.sendStatus(403);
    wsManager.disconnectTestAdmin(testAdmin);
    await durableLoginSucceeded(hospital,testAdmin);
    return res.json({ok:true});
  }catch{return res.sendStatus(503)}
}
