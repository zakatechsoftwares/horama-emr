import { Request, Response, NextFunction } from "express";

export function errorHandler(
  err: Error & { status?: number; code?: string },
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  console.error("❌ Unhandled error:", err.message);

  // Prisma unique constraint violations
  if (err.code === "P2002") {
    res.status(409).json({ error: "A record with that value already exists" });
    return;
  }
  // Prisma record not found
  if (err.code === "P2025") {
    res.status(404).json({ error: "Record not found" });
    return;
  }

  const status = err.status || 500;
  res.status(status).json({
    error: status === 500 ? "Internal server error" : err.message,
  });
}

export class AppError extends Error {
  constructor(public message: string, public status: number = 400) {
    super(message);
  }
}
