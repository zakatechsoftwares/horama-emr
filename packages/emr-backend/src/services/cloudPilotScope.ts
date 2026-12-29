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

/** Non-throwing check for screens and manual-payment rules. */
export async function paystackTestHere(tx:Prisma.TransactionClient):Promise<boolean> {
  return (process.env.CLOUD_AUTO_PILOT==="on"||process.env.CLOUD_TEST_INVOICE_POSTING==="on") && await isolatedPilot(tx);
}

/** CI and the isolated pilot use only "CI-" fixture bills. A switched-on staging hospital uses its own fictional bills. */
export async function fixtureBill(tx:Prisma.TransactionClient,invoiceNo:string,hospitalNumber:string|null|undefined){
  if(invoiceNo.startsWith("CI-")&&hospitalNumber?.startsWith("CI-"))return true;
  const [db]=await tx.$queryRaw<{name:string}[]>`SELECT current_database()::text AS name`;
  return db.name==="zakatech_cloud_staging"&&await isolatedPilot(tx);
}
