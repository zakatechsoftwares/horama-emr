import { AsyncLocalStorage } from "async_hooks";
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

/**
 * Zakatech EMR Cloud: the same server code serves many hospitals from one database.
 *
 * With CLOUD_TENANT_MODE=on, every request runs inside exactly one hospital. The hospital comes from the
 * signed access token (field `hid`), from a signed refresh token, or — before sign-in and for public links —
 * from a hospital code. The database login only sees that hospital's rows (see cloud/sql/110_horama_api.sql),
 * so a missing or wrong hospital returns nothing rather than another hospital's data.
 *
 * Without CLOUD_TENANT_MODE the server behaves exactly as the single-hospital Enterprise build.
 */
export const cloudMode = process.env.CLOUD_TENANT_MODE === "on";

export interface TenantContext {
  hospitalId: string;
}

const storage = new AsyncLocalStorage<TenantContext>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = /^[a-z0-9][a-z0-9-]{1,62}$/;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";

export function currentHospital(): string | undefined {
  return storage.getStore()?.hospitalId;
}

/** Runs fn inside one hospital, e.g. for a background job that loops over hospitals. */
export function runInHospital<T>(hospitalId: string, fn: () => T): T {
  if (!UUID.test(hospitalId)) throw new Error("Invalid hospital id");
  return storage.run({ hospitalId }, fn);
}

export function isHospitalId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

export function isHospitalCode(v: unknown): v is string {
  return typeof v === "string" && CODE.test(v);
}

function fromToken(token: string, secret: string): string | undefined {
  try {
    const p = jwt.verify(token, secret) as { hid?: unknown };
    return isHospitalId(p.hid) ? p.hid : undefined;
  } catch {
    return undefined;
  }
}

/** Hospital for a websocket AUTH token. */
export function hospitalFromAccessToken(token: string): string | undefined {
  return fromToken(token, JWT_SECRET);
}

type CodeResolver = (code: string) => Promise<{ id: string; name: string } | null>;
let resolveCode: CodeResolver = async () => null;
export function setHospitalCodeResolver(fn: CodeResolver) {
  resolveCode = fn;
}
export function hospitalByCode(code: unknown) {
  return isHospitalCode(code) ? resolveCode(code) : Promise.resolve(null);
}

/**
 * Express middleware: picks the hospital for this request and keeps it for everything the request awaits.
 * A request with an Authorization header must carry a valid hospital; anything else that needs the database
 * without one fails closed in lib/prisma.ts.
 */
export function tenantMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!cloudMode) return next();
  const run = (hospitalId: string) => storage.run({ hospitalId }, () => next());

  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    const hid = fromToken(auth.slice(7), JWT_SECRET);
    if (hid) return run(hid);
    // Let the route's own authenticate() reply 401 as usual; no hospital is selected.
    return next();
  }

  const refresh = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : undefined;
  if (refresh) {
    const hid = fromToken(refresh, REFRESH_SECRET);
    if (hid) return run(hid);
    return next();
  }

  // Sign-in, public document verification and webhooks name the hospital by its code.
  const code = (req.body && req.body.hospital) || req.query.hospital || req.headers["x-hospital-code"];
  if (code !== undefined) {
    hospitalByCode(code)
      .then((h) => (h ? run(h.id) : res.status(404).json({ error: "Unknown hospital code" })))
      .catch(next);
    return;
  }
  next();
}
