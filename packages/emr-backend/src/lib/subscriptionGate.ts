import type {Request, Response, NextFunction} from "express";
import prisma from "./prisma";
import {cloudMode, currentHospital, runInHospital} from "./tenant";
import {decideAccess} from "./accessPolicy";

export const enforced = cloudMode && process.env.CLOUD_SUBSCRIPTION_MODE === "enforce";

async function check() {
  const sandbox = process.env.CLOUD_SANDBOX_ACCESS === "on";
  const [row] = await prisma.$queryRaw<{period: Parameters<typeof decideAccess>[0]}[]>`
    SELECT cloud_core.horama_access(${sandbox}::boolean) AS period`;
  if (!row?.period) throw new Error("Missing subscription context");
  return decideAccess(row.period, Number(process.env.CLOUD_TRIAL_DAYS || 0));
}

export async function socketAllowed(id:string) {
  if (!enforced) return true;
  try { return (await runInHospital(id, check)).allowed; }
  catch { return false; }
}

export function subscriptionGate(req:Request, res:Response, next:NextFunction) {
  if (!enforced || !currentHospital() ||
    /^\/(?:cloud\/hospital|cloud\/admin-setup(?:\/.*)?|auth\/logout|verify(?:\/.*)?)\/?$/i.test(req.path)) return next();
  void check().then(({allowed,notice,status}) => {
    if (!allowed) {
      res.set("Cache-Control","no-store").status(402).json({
        code:"HOSPITAL_ACCESS_RESTRICTED",
        error:status === "UNAVAILABLE" ? "Hospital access suspended. Contact the platform operator." :
          "Hospital subscription required. Ask your administrator to activate or renew the plan in the hospital portal."
      });
      return;
    }
    if (notice && req.path === "/auth/login") {
      res.set("X-Renewal-Notice",notice);
      res.append("Access-Control-Expose-Headers","X-Renewal-Notice");
    }
    next();
  }, () => {
    res.status(503).json({error:"Unable to confirm hospital access. Please try again."});
  });
}
