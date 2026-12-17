import express, { Router, type Request, type Response, type NextFunction } from "express";
import { isOnlineProvider, isUuid, type OnlineProvider } from "../services/cloudMerchantCheckout";
import { readSandboxWebhookEvent, verifyWebhookSignature, type SandboxWebhookEvent } from "../services/cloudMerchantWebhook";
import type { ReconcileResult } from "../services/cloudMerchantReconciliation";

type WebhookDeps={
  enabled:()=>boolean;
  resolveHospital:(code:string)=>Promise<{id:string}|null>;
  runInHospital:<T>(hospital:string,fn:()=>T)=>T;
  allowed:(hospital:string)=>Promise<boolean>;
  readSecret:(provider:OnlineProvider,code:string,endpoint:string)=>Promise<string|null>;
  reconcile:(event:SandboxWebhookEvent,provider:OnlineProvider,endpoint:string)=>Promise<ReconcileResult>;
};

// Independent public provider route: no caller-supplied JWT, body hospital or header determines context.
// Factory allows the *same* raw HTTP route to be exercised against fictional accounts in CI.
export function createSandboxMerchantWebhookRouter(deps:WebhookDeps) {
  const router=Router();
  router.post("/:code/:provider/:endpoint",(_req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(!deps.enabled())return res.sendStatus(404);
    next();
  },express.raw({type:"application/json",limit:"64kb",inflate:false}),async(req,res)=>{
    const {code,provider,endpoint}=req.params;
    if(typeof code!=="string"||!/^[a-z0-9][a-z0-9-]{1,62}$/.test(code)||!isOnlineProvider(provider)||!isUuid(endpoint))
      return res.sendStatus(404);
    if(!Buffer.isBuffer(req.body)||req.body.length===0)return res.sendStatus(400);
    try{
      const h=await deps.resolveHospital(code);
      if(!h)return res.sendStatus(404);
      return await deps.runInHospital(h.id,async()=>{
        const secret=await deps.readSecret(provider,code,endpoint);
        if(!secret)return res.sendStatus(404);
        // Raw bytes and current hospital connection only. Ignore the payload until authentication succeeds.
        if(!verifyWebhookSignature(provider,req.body,{
          paystack:req.get("paystack-signature"),flutterwave:req.get("verif-hash"),monnify:req.get("monnify-signature")
        },secret))return res.sendStatus(401);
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
