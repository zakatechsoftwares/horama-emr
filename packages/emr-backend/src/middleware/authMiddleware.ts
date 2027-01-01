import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { UserRole } from "@emr/shared";
import { tokenRevoked } from "../lib/sessionRevocation";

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
      sub: string;
      role: UserRole;
      email: string;
      firstName: string;
      lastName: string;
      canApproveFinance: boolean;
      isHeadOfCadre: boolean;
      pwv?: string;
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
    // Sessions started before the last password change end here (checked against the database).
    tokenRevoked(payload.sub, payload.pwv).then(revoked => {
      if (revoked) res.status(401).json({ error: "Your session has ended (the password may have been changed). Sign in again." });
      else next();
    }, () => res.status(503).json({ error: "Could not check your session. Try again." }));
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
