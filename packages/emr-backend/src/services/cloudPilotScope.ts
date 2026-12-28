import type { Prisma } from "@prisma/client";
import { cloudMode,currentHospital } from "../lib/tenant";

export async function pilotScope(tx:Prisma.TransactionClient) {
  return process.env.CLOUD_TEST_INVOICE_POSTING==="on" && isolatedPilot(tx);
}

export async function isolatedPilot(tx:Prisma.TransactionClient) {
  const hospital=currentHospital();
  if(!cloudMode||!hospital)return false;
  const [db]=await tx.$queryRaw<{name:string;login:string}[]>`SELECT current_database()::text AS name,session_user::text AS login`;
  if(db.name==="zakatech_cloud_ci")return db.login==="zak_ci_horama"&&process.env.CLOUD_DISPOSABLE_CI==="true";
  return db.name==="zakatech_cloud_payment_pilot"&&db.login==="zak_pilot_horama"&&
    process.env.CLOUD_PAYMENT_PILOT_HOSPITAL===hospital;
}

/** A configured but misplaced automatic pilot must fail closed, without falling back to another credential mode. */
export async function automaticPilot(tx:Prisma.TransactionClient):Promise<boolean> {
  if(process.env.CLOUD_AUTO_PILOT!=="on")return false;
  if(!await isolatedPilot(tx))throw new Error("Automatic Paystack requires an isolated pilot");
  return true;
}
