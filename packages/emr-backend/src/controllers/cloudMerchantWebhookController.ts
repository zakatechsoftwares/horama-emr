import {automaticPilot} from "../services/cloudPilotScope";
import prisma from "../lib/prisma";
import { currentHospital, hospitalByCode, runInHospital } from "../lib/tenant";
import { merchantWriteAllowed } from "../lib/subscriptionGate";
import { decryptMerchantSecret, merchantEncryptionKey } from "../services/cloudMerchantCredentials";
import { monnifyWebhookSecret } from "../services/cloudMerchantWebhook";
import { reconcileSandboxIntent, webhookReady } from "../services/cloudMerchantReconciliation";
import { createSandboxMerchantWebhookRouter } from "./cloudMerchantWebhookRouter";

export default createSandboxMerchantWebhookRouter({
  enabled:webhookReady,
  resolveHospital:hospitalByCode,
  runInHospital,
  allowed:merchantWriteAllowed,
  async readSecret(provider,code,endpoint){
    const key=merchantEncryptionKey(),hospital=currentHospital();
    if(!key||!hospital)return null;
    const [r]=await prisma.$queryRaw<{encrypted_credential:string;webhook_encrypted_secret:string|null}[]>`
      SELECT encrypted_credential,webhook_encrypted_secret FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${hospital}::uuid AND provider=${provider} AND webhook_endpoint_id=${endpoint}::uuid AND webhook_hospital_code=${code}`;
    if(!r)return null;
    if(provider==="PAYSTACK"&&await prisma.$transaction(tx=>automaticPilot(tx))){
      if(!r.webhook_encrypted_secret||decryptMerchantSecret(key,hospital,provider,r.webhook_encrypted_secret,"webhook")!=="PAYSTACK_TEST_HMAC")return null;
      const stored=JSON.parse(decryptMerchantSecret(key,hospital,provider,r.encrypted_credential));
      return typeof stored.key==="string"?{paystackTest:stored.key}:null;
    }
    if(provider==="MONNIFY")return monnifyWebhookSecret(decryptMerchantSecret(key,hospital,provider,r.encrypted_credential));
    return r.webhook_encrypted_secret?decryptMerchantSecret(key,hospital,provider,r.webhook_encrypted_secret,"webhook"):null;
  },
  async reconcile(event,provider,endpoint){
    const result=await reconcileSandboxIntent(event.intentId,{kind:"WEBHOOK",provider,endpointId:endpoint,transactionId:event.transactionId});
    if(result.state==="VERIFIED"){
      const {postBoundTestInvoice}=await import("../services/cloudInvoiceCollection");
      await postBoundTestInvoice(event.intentId,event.transactionId);
    }
    return result;
  }
});
