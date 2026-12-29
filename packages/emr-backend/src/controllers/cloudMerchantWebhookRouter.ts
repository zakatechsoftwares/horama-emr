import {webhookAddress} from "../services/merchantWebhookAddress";
import {allowMerchantWebhook} from "../lib/prisma";
import express, { Router, type Request, type Response, type NextFunction } from "express";
import { isOnlineProvider, isUuid, type OnlineProvider } from "../services/cloudMerchantCheckout";
import { readSandboxWebhookEvent, verifyWebhookSignature, type SandboxWebhookEvent } from "../services/cloudMerchantWebhook";
import type { ReconcileResult } from "../services/cloudMerchantReconciliation";

type WebhookDeps={
  enabled:()=>boolean;
  resolveHospital:(code:string)=>Promise<{id:string}|null>;
  runInHospital:<T>(hospital:string,fn:()=>T)=>T;
  allowed:(hospital:string)=>Promise<boolean>;
  readSecret:(provider:OnlineProvider,code:string,endpoint:string)=>Promise<string|{paystackTest:string}|null>;
  reconcile:(event:SandboxWebhookEvent,provider:OnlineProvider,endpoint:string)=>Promise<ReconcileResult>;
};

// Independent public provider route: no caller-supplied JWT, body hospital or header determines context.
// Factory allows the *same* raw HTTP route to be exercised against fictional accounts in CI.
export function createSandboxMerchantWebhookRouter(deps:WebhookDeps) {
  const router=Router();
  const buckets=new Map<string,{until:number;hits:number}>();
  const missing=new Map<string,number>();
  function admit(key:string,limit:number){
    const now=Date.now();
    const slot=buckets.get(key);
    if(slot&&slot.until>now)return ++slot.hits<=limit;
    if(slot)buckets.delete(key);
    if(buckets.size>=4096)buckets.delete(buckets.keys().next().value!);
    buckets.set(key,{hits:1,until:now+60000});
    return true;
  }
  function absent(res:Response,key:string){
    if(missing.size>=512)missing.delete(missing.keys().next().value!);
    missing.set(key,Date.now()+5000);
    return res.sendStatus(404);
  }
  router.post("/:code/:provider/:endpoint",async(req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(!deps.enabled())return res.sendStatus(404);
    const ip=webhookAddress(req.socket.remoteAddress,req.get("x-real-ip"),Boolean(process.env.RAILWAY_ENVIRONMENT_ID));
    const denied=()=>res.set("Retry-After","60").sendStatus(429);
    if(!admit("ip:"+ip,180))return denied();
    const {code,provider,endpoint}=req.params;
    if(!/^[a-z0-9][a-z0-9-]{1,62}$/.test(code)||!isOnlineProvider(provider)||!isUuid(endpoint))
      return res.sendStatus(404);
    if(!admit("id:"+endpoint,60))return denied();
    const key=code+"/"+provider+"/"+endpoint;
    if((missing.get(key)||0)>Date.now())return res.sendStatus(404);
    try{
      if(!await allowMerchantWebhook(ip,endpoint))return denied();
    }catch{return res.sendStatus(503);}
    next();
  },express.raw({type:"application/json",limit:"64kb",inflate:false}),async(req,res)=>{
    const {code,provider,endpoint}=req.params;
    if(typeof code!=="string"||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(code)||!isOnlineProvider(provider)||!isUuid(endpoint))
      return res.sendStatus(404);
    if(!Buffer.isBuffer(req.body)||req.body.length===0)return res.sendStatus(400);
    try{
      const h=await deps.resolveHospital(code);
      if(!h)return absent(res,code+"/"+provider+"/"+endpoint);
      return await deps.runInHospital(h.id,async()=>{
        const secret=await deps.readSecret(provider,code,endpoint);
        if(!secret)return absent(res,code+"/"+provider+"/"+endpoint);
        // Raw bytes and current hospital connection only. Ignore the payload until authentication succeeds.
        const auto=typeof secret!=="string";
        if(!verifyWebhookSignature(provider,req.body,{
          paystack:req.get(auto?"x-paystack-signature":"paystack-signature"),flutterwave:req.get("verif-hash"),monnify:req.get("monnify-signature")
        },auto?secret.paystackTest:secret,undefined,auto))return res.sendStatus(401);
        const event=readSandboxWebhookEvent(provider,req.body);
        if(!event)return res.sendStatus(200); // unrelated, unsupported, or non-sandbox event ignored
        if(!await deps.allowed(h.id))return res.sendStatus(403);
        const result=await deps.reconcile(event,provider,endpoint);
        // Acknowledge only after reconciliation commits (or event is ignored/held for manual review).
        // Provider retries a timeout, throttled check, or transient network failure; no request-body logging.
        if(["THROTTLED","UNAVAILABLE","PENDING"].includes(result.state))return res.sendStatus(503);
        return res.sendStatus(200);
      });
    }catch{return res.sendStatus(503);}
  });
  router.use((err:any,_req:Request,res:Response,_next:NextFunction)=>{
    res.set("Cache-Control","no-store");
    return res.sendStatus(err?.status===413?413:err?.status===415?415:400);
  });
  return router;
}
