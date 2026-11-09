import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// Printed invoice layouts an organization can be set to — see PrintableInvoice.
const INVOICE_FORMATS = ["STANDARD", "ICRC"];

// GET /api/corporate
router.get("/", async (_req: AuthRequest, res: Response) => {
  const orgs = await prisma.corporateOrganization.findMany({ 
    orderBy: { name: "asc" },
    include: { patients: true } 
  });
  return res.json(orgs);
});

// POST /api/corporate
router.post(
  "/",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, contactPhone, contactEmail, creditLimit, invoiceFormat } = req.body;
    if (!name) return res.status(400).json({ error: "Organization Name is required" });
    if (invoiceFormat && !INVOICE_FORMATS.includes(invoiceFormat)) return res.status(400).json({ error: "Invalid invoice format" });
    const org = await prisma.corporateOrganization.create({
      data: { 
        name, 
        contactPhone, 
        contactEmail,
        creditLimit: creditLimit !== undefined && creditLimit !== null ? parseFloat(creditLimit) : null,
        invoiceFormat: invoiceFormat || undefined,
      }
    });
    return res.status(201).json(org);
  }
);

// GET /api/corporate/invoices — the receptionist's Corporate Deferred invoice desk feed,
// split from GET /api/hmo/invoices (which is INSURANCE-only). Corporate patients have no
// external insurer, so review/approval reuses the same generic POST /api/hmo/invoices/:id/approve
// endpoint (it never touches HMO-specific fields) rather than duplicating that logic here.
router.get("/invoices", async (_req: AuthRequest, res: Response) => {
  const invoices = await prisma.invoice.findMany({
    where: {
      paymentType: "CORPORATE_DEFERRED",
      status: { in: ["DRAFT", "ISSUED", "PAID"] }
    },
    include: {
      patient: { include: { corporateOrganization: true } },
      lines: { include: { service: true, drugItem: true } },
      encounter: { select: { doctorId: true, type: true } }
    },
    orderBy: { createdAt: "desc" }
  });
  return res.json(invoices);
});

// PUT /api/corporate/:id
router.put(
  "/:id",
  authorize(UserRole.ADMIN, UserRole.PROPRIETOR),
  async (req: AuthRequest, res: Response) => {
    const { name, contactPhone, contactEmail, creditLimit, isActive, invoiceFormat } = req.body;
    if (invoiceFormat && !INVOICE_FORMATS.includes(invoiceFormat)) return res.status(400).json({ error: "Invalid invoice format" });
    const org = await prisma.corporateOrganization.update({
      where: { id: req.params.id as string },
      data: { 
        name, 
        contactPhone, 
        contactEmail,
        creditLimit: creditLimit !== undefined && creditLimit !== null ? parseFloat(creditLimit) : null,
        isActive: isActive !== undefined ? isActive : undefined,
        invoiceFormat: invoiceFormat || undefined,
      }
    });
    return res.json(org);
  }
);

export default router;
