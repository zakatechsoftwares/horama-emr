import { validSession } from "../lib/adminSession";
import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { UserRole } from "@emr/shared";
import { cloudMode, currentHospital } from "../lib/tenant";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    role: UserRole;
    email: string;
    name: string;
    firstName: string;
    lastName: string;
    canApproveFinance: boolean;
    isHeadOfCadre: boolean;
  };
}

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";

export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const token = authHeader.slice(7);

  try {
    const payload = jwt.verify(token, JWT_SECRET) as {
      sub: string; revision?: string; iat?: number;
      role: UserRole;
      email: string;
      firstName: string;
      lastName: string;
      canApproveFinance: boolean;
      isHeadOfCadre: boolean;
    };

    req.user = {
      id: payload.sub,
      role: payload.role,
      email: payload.email,
      name: `${payload.firstName || ''} ${payload.lastName || ''}`.trim(),
      firstName: payload.firstName,
      lastName: payload.lastName,
      canApproveFinance: payload.canApproveFinance,
      isHeadOfCadre: payload.isHeadOfCadre,
    };
    // Cloud: a token is only valid inside the hospital it was issued for (set by tenantMiddleware).
    if (cloudMode && !currentHospital()) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }
    if (cloudMode) {
      void validSession(payload.sub, payload.role, payload.revision, payload.iat).then(ok => {
        if (ok) next(); else res.status(401).json({ error: "Your session has ended. Sign in again." });
      }, () => res.sendStatus(503));
      return;
    }
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

/** Role guard — call after authenticate() */
export function authorize(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}

/** Finance approver guard */
export function authorizeFinanceApprover(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  if (req.user.role === UserRole.PROPRIETOR || req.user.role === UserRole.ADMIN || req.user.canApproveFinance) {
    next();
    return;
  }
  res.status(403).json({ error: "Insufficient permissions to approve finance requests" });
}
