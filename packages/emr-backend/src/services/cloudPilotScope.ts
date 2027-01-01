import type { Prisma } from "@prisma/client";
import { cloudMode,currentHospital } from "../lib/tenant";

export async function pilotScope(tx:Prisma.TransactionClient) {
  return process.env.CLOUD_TEST_INVOICE_POSTING==="on" && isolatedPilot(tx);
}

/**
 * Where Paystack TEST payments may run for the current hospital:
 * - disposable CI;
 * - the retired isolated pilot database (kept for its own rollback);
 * - Cloud staging, only for hospitals Zakatech has switched on in
 *   cloud_core.horama_paystack_test_hospitals (owner-written, API read-only).
 */
export async function isolatedPilot(tx:Prisma.TransactionClient) {
  const hospital=currentHospital();
  if(!cloudMode||!hospital)return false;
  const [db]=await tx.$queryRaw<{name:string;login:string;api:boolean}[]>`SELECT current_database()::text AS name,session_user::text AS login,
    pg_has_role(session_user,'zak_horama_api','MEMBER') AND NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=session_user) AS api`;
  if(db.name==="zakatech_cloud_ci")return db.login==="zak_ci_horama"&&process.env.CLOUD_DISPOSABLE_CI==="true";
  if(db.name==="zakatech_cloud_staging")return db.api===true&&await stagingEnabled(tx,hospital);
  return db.name==="zakatech_cloud_payment_pilot"&&db.login==="zak_pilot_horama"&&
    process.env.CLOUD_PAYMENT_PILOT_HOSPITAL===hospital;
}

export async function stagingEnabled(tx:Prisma.TransactionClient,hospital:string) {
  const [row]=await tx.$queryRaw<{on:boolean}[]>`SELECT EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_hospitals
    WHERE hospital_id=${hospital}::uuid AND disabled_at IS NULL) AS on`;
  return row?.on===true;
}

/** Whether automatic Paystack TEST applies to the current hospital. Elsewhere it is off. */
export async function automaticPilot(tx:Prisma.TransactionClient):Promise<boolean> {
  if(process.env.CLOUD_AUTO_PILOT!=="on")return false;
  if(await isolatedPilot(tx))return true;
  const [db]=await tx.$queryRaw<{name:string}[]>`SELECT current_database()::text AS name`;
  // On shared staging other hospitals simply do not have Paystack TEST.
  if(db.name==="zakatech_cloud_staging")return false;
  throw new Error("Automatic pilot requires the isolated pilot database");
}

/**
 * Review C3: automatic checkout is ONE capability and needs both switches. A half-configured server
 * (only one of CLOUD_AUTO_PILOT / CLOUD_TEST_INVOICE_POSTING) offers no checkout at all.
 */
export function paystackFlags(){
  const auto=process.env.CLOUD_AUTO_PILOT==="on",posting=process.env.CLOUD_TEST_INVOICE_POSTING==="on";
  return {complete:auto&&posting,partial:auto!==posting};
}
let warned=false;
export async function paystackTestHere(tx:Prisma.TransactionClient):Promise<boolean> {
  const flags=paystackFlags();
  if(flags.partial&&!warned){warned=true;console.warn("[paystack-test] CLOUD_AUTO_PILOT and CLOUD_TEST_INVOICE_POSTING must both be on; checkout is off");}
  return flags.complete && await isolatedPilot(tx);
}
/** Reconciliation of orders that already exist stays available to a switched-on hospital whatever the switches. */
export async function paystackReconciliationHere(tx:Prisma.TransactionClient):Promise<boolean> {
  return isolatedPilot(tx);
}

/**
 * Which bills a Paystack TEST payment may settle (review C1). The database decides first (second recheck):
 * - switched-on staging hospitals: ONLY bills of a patient an administrator marked as a fictional test patient,
 *   created after the mark, whatever the invoice or hospital number looks like;
 * - disposable CI and the retired isolated pilot database: "CI-" fixture bills of "CI-" patients;
 * - anywhere else: none. Checked when the checkout is made and again when it is posted.
 */
export async function fixtureBill(tx:Prisma.TransactionClient,invoiceNo:string,hospitalNumber:string|null|undefined,patientId?:string,invoiceCreatedAt?:Date){
  const [db]=await tx.$queryRaw<{name:string}[]>`SELECT current_database()::text AS name`;
  if(db.name==="zakatech_cloud_ci"||db.name==="zakatech_cloud_payment_pilot")
    return invoiceNo.startsWith("CI-")&&!!hospitalNumber?.startsWith("CI-");
  if(db.name!=="zakatech_cloud_staging"||!patientId||!invoiceCreatedAt||!await isolatedPilot(tx))return false;
  const [mark]=await tx.$queryRaw<{ok:boolean}[]>`SELECT EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_patients
    WHERE hospital_id=cloud_core.context_hospital() AND patient_id=${patientId} AND marked_at<=${invoiceCreatedAt}) AS ok`;
  return mark?.ok===true;
}
