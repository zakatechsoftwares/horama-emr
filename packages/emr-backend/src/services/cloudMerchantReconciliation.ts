import prisma from "../lib/prisma";
import { cloudMode, currentHospital } from "../lib/tenant";
import { decryptMerchantSecret, merchantEncryptionKey } from "./cloudMerchantCredentials";
import { verifySandboxCheckout, sandboxCheckoutConfig, type OnlineProvider, type PaymentPurpose } from "./cloudMerchantCheckout";
import {automaticPilot} from "./cloudPilotScope";
import { webhookOrigin } from "./cloudMerchantWebhook";

export const sandboxReady = () => cloudMode && process.env.CLOUD_MERCHANT_SANDBOX_MODE === "on" && !!merchantEncryptionKey();
export const checkoutReady = () => sandboxReady() && process.env.CLOUD_MERCHANT_TEST_CHECKOUT === "on" && !!sandboxCheckoutConfig();
export const webhookReady = () => checkoutReady() && process.env.CLOUD_MERCHANT_TEST_WEBHOOKS === "on" && !!webhookOrigin();
export type IntentRow = {id:string;request_id:string;provider:OnlineProvider;purpose:PaymentPurpose;reference:string;amount_kobo:number;status:string;
  checkout_url:string|null;initialized_transaction_id:string|null;connection_version:string;created_at:Date};
export type ConnectionRow={encrypted_credential:string;connection_version:string};
type Source = {kind:"MANUAL";actor:string}|{kind:"WEBHOOK";provider:OnlineProvider;endpointId:string;transactionId:string};
export type ReconcileResult = {state:"VERIFIED"|"PENDING"|"REVIEW"|"UNAVAILABLE"|"THROTTLED"|"NOT_FOUND"|"STALE"};
// One transactional receipt path for manual rechecks and authenticated webhook hints.
// Neither path ever touches clinical billing, family or patient balances.
export async function reconcileSandboxIntent(id:string,source:Source):Promise<ReconcileResult> {
  const key=merchantEncryptionKey(),hospital=currentHospital();
  if(!hospital||!key||!checkoutReady()||(source.kind==="WEBHOOK"&&!webhookReady()))return {state:"UNAVAILABLE"};
  const endpoint=source.kind==="WEBHOOK"?source.endpointId:null;
  const provider=source.kind==="WEBHOOK"?source.provider:null;
  const claimed=await prisma.$transaction(async tx=>{
    const [intent]=await tx.$queryRaw<IntentRow[]>`SELECT * FROM cloud_core.horama_merchant_sandbox_intents
      WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid AND (${provider}::text IS NULL OR provider=${provider}::text) FOR UPDATE`;
    if(!intent)return {state:"NOT_FOUND"} as const;
    if(intent.status==="VERIFIED")return {state:"VERIFIED"} as const;
    const [connection]=await tx.$queryRaw<ConnectionRow[]>`SELECT encrypted_credential,connection_version FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${hospital}::uuid AND provider=${intent.provider} AND connection_version=${intent.connection_version}::uuid
      AND (${endpoint}::uuid IS NULL OR webhook_endpoint_id=${endpoint}::uuid) FOR SHARE`;
    if(!connection)return {state:"STALE"} as const;
    const n=await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET last_checked_at=clock_timestamp()
      WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid
      AND (status<>'INITIALIZING' OR created_at<clock_timestamp()-interval '60 seconds')
      AND (last_checked_at IS NULL OR last_checked_at<clock_timestamp()-interval '60 seconds')`;
    if(!n)return {state:"THROTTLED"} as const;
    return {intent,connection,auto:await automaticPilot(tx)} as const;
  });
  if("state" in claimed&&claimed.state)return {state:claimed.state};
  if(!claimed.intent||!claimed.connection)return {state:"UNAVAILABLE"};
  const {intent,connection}=claimed;
  const plaintext=decryptMerchantSecret(key,hospital,intent.provider,connection.encrypted_credential);
  const verification=await verifySandboxCheckout(intent.provider,plaintext,{reference:intent.reference,amountKobo:intent.amount_kobo},intent.initialized_transaction_id,fetch,claimed.auto);
  // A webhook notification's ID must agree with the independently verified provider ID.
  const state = verification.state==="VERIFIED"&&source.kind==="WEBHOOK"&&verification.transactionId!==source.transactionId?"REVIEW":verification.state;
  return prisma.$transaction<ReconcileResult>(async tx=>{
    const [current]=await tx.$queryRaw<IntentRow[]>`SELECT * FROM cloud_core.horama_merchant_sandbox_intents
      WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid FOR UPDATE`;
    if(!current)return {state:"NOT_FOUND"};
    if(current.status==="VERIFIED")return {state:"VERIFIED"};
    // Both credential generation and webhook endpoint ID must remain current at commit time.
    const [stillConnected]=await tx.$queryRaw<{connection_version:string}[]>`SELECT connection_version FROM cloud_core.horama_merchant_connections
      WHERE hospital_id=${hospital}::uuid AND provider=${intent.provider} AND connection_version=${intent.connection_version}::uuid
      AND (${endpoint}::uuid IS NULL OR webhook_endpoint_id=${endpoint}::uuid) FOR SHARE`;
    if(!stillConnected||!checkoutReady()||(source.kind==="WEBHOOK"&&!webhookReady()))return {state:"STALE"};
    if(state==="VERIFIED"&&verification.state==="VERIFIED"){
      const actor=source.kind==="MANUAL"?source.actor:null;
      const inserted=await tx.$executeRaw`INSERT INTO cloud_core.horama_merchant_sandbox_receipts
        (hospital_id,intent_id,provider,transaction_id,amount_kobo,verified_by,verification_source)
        SELECT hospital_id,id,provider,${verification.transactionId},amount_kobo,${actor},${source.kind}
        FROM cloud_core.horama_merchant_sandbox_intents WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid ON CONFLICT DO NOTHING`;
      const result=inserted===1?"VERIFIED":"REVIEW";
      await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status=${result},checkout_url=NULL
        WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid`;
      return {state:result};
    }
    const result=state==="PENDING"?"PENDING":"REVIEW";
    await tx.$executeRaw`UPDATE cloud_core.horama_merchant_sandbox_intents SET status=${result}
      WHERE hospital_id=${hospital}::uuid AND id=${id}::uuid`;
    return {state:result};
  });
}
