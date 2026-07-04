import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);

// POST /api/prescriptions
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { encounterId, patientId, lines, notes } = req.body;
    if (!encounterId || !patientId) {
      return res.status(400).json({ error: "encounterId and patientId are required" });
    }

    const encounter = await prisma.encounter.findUnique({
      where: { id: encounterId },
      select: { status: true, visitId: true }
    });
    if (!encounter) return res.status(404).json({ error: "Encounter not found" });

    if (encounter.status === "DRAFT") {
      await prisma.prescriptionLine.deleteMany({
        where: { prescription: { encounterId } }
      });
      await prisma.prescription.deleteMany({
        where: { encounterId }
      });
    }

    if (!lines || lines.length === 0) {
      return res.status(200).json({ message: "Draft prescriptions cleared" });
    }

    const prescription = await prisma.prescription.create({
      data: {
        encounterId,
        patientId,
        doctorId: req.user!.id,
        notes,
        lines: {
          create: lines.map((l: any) => ({
            drugItemId: l.drugItemId || null,
            drugName: l.drugName,
            dose: l.dose,
            frequency: l.frequency,
            duration: l.duration,
            quantity: l.quantity,
            route: l.route,
            notes: l.notes,
          })),
        },
      },
      include: {
        lines: { include: { drugItem: true } },
        encounter: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
      },
    });

    if (encounter.status !== "DRAFT") {
      // Broadcast to pharmacy
      wsManager.broadcast(
        NotificationType.PRESCRIPTION_READY,
        {
          prescriptionId: prescription.id,
          patientName: `${prescription.encounter.patient.firstName} ${prescription.encounter.patient.lastName}`,
          hospitalNumber: prescription.encounter.patient.hospitalNumber,
          drugCount: lines.length,
        },
        [UserRole.PHARMACIST]
      );

      // Update visit status
      if (prescription.encounter?.visitId) {
        await prisma.visit.update({
          where: { id: prescription.encounter.visitId },
          data: { status: "WAITING_PHARMACY" },
        });
      }
    }

    return res.status(201).json(prescription);
  }
);

// GET /api/prescriptions — pharmacy queue (pending)
router.get("/", async (req: AuthRequest, res: Response) => {
  const { status, patientId } = req.query as Record<string, string>;

  const prescriptions = await prisma.prescription.findMany({
    where: {
      status: (status as any) || "PENDING",
      patientId: patientId || undefined,
    },
    orderBy: { createdAt: "asc" },
    include: {
      lines: { include: { drugItem: true } },
      encounter: {
        include: {
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true } },
          invoice: {
            include: { 
              lines: { include: { hmoAuthorization: true } },
              partPaymentRequest: true
            }
          }
        },
      },
      doctor: { select: { firstName: true, lastName: true } },
    },
  });

  const filteredPrescriptions = prescriptions.reduce((acc: any[], prescription) => {
    if (prescription.encounter?.status === "DRAFT") return acc;
    
    const invoice = prescription.encounter?.invoice;
    let validLines = prescription.lines;

    // For INSURANCE invoices, always check per-line approval regardless of isClearedToQueue.
    // Rejected items may have been moved to a separate OOP invoice — isClearedToQueue
    // on the remaining insurance invoice would incorrectly let them through.
    if (invoice?.paymentType === "INSURANCE") {
      validLines = prescription.lines.filter(line => {
        // Find the matching invoice line on the INSURANCE invoice
        const iLine = invoice.lines.find((il: any) => 
          (line.drugItemId && il.drugItemId === line.drugItemId) ||
          (!line.drugItemId && !il.drugItemId && il.description.includes(line.drugName))
        );
        console.log(`[RX QUEUE] Prescription ${prescription.id}, drug "${line.drugName}": drugItemId=${line.drugItemId}, matchingInvoiceLine=${iLine ? `id=${iLine.id}, approvalStatus=${iLine.approvalStatus}, hmoAuth=${iLine.hmoAuthorization?.status}` : 'NOT_FOUND (line may have been moved to OOP invoice)'}`);
        return iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED";
      });
    } else if (!invoice?.isClearedToQueue) {
      // Non-insurance and not cleared = empty
      validLines = [];
    }

    // Filter out dispensed/cancelled lines unless we are explicitly looking at the DISPENSED queue
    if (status !== "DISPENSED") {
      validLines = validLines.filter((l: any) => l.status !== "DISPENSED" && l.status !== "CANCELLED");
    }

    // Only include the prescription if it has at least one valid line
    if (validLines.length > 0) {
      acc.push({ ...prescription, lines: validLines });
    }

    return acc;
  }, []);

  const final = filteredPrescriptions.map(p => {
    const { encounter, ...rest } = p;
    const { invoice, ...encounterRest } = encounter as any;
    return { ...rest, encounter: encounterRest };
  });

  return res.json(final);
});

// GET /api/prescriptions/:id
router.get("/:id", async (req: AuthRequest, res: Response) => {
  const p = await prisma.prescription.findUnique({
    where: { id: (req.params.id as string) },
    include: {
      lines: { include: { drugItem: { include: { shopStock: true } }, dispenses: true } },
      encounter: {
        include: {
          patient: true,
          invoice: {
            include: {
              lines: { include: { hmoAuthorization: true } }
            }
          }
        }
      },
      doctor: { select: { firstName: true, lastName: true } },
    },
  });
  if (!p) return res.status(404).json({ error: "Prescription not found" });

  const invoice = p.encounter?.invoice;
  let validLines = p.lines;

  if (p.encounter?.status !== "DRAFT") {
    // For INSURANCE invoices, always check per-line approval
    if (invoice?.paymentType === "INSURANCE") {
      validLines = p.lines.filter(line => {
        const iLine = invoice.lines.find((il: any) => 
          (line.drugItemId && il.drugItemId === line.drugItemId) ||
          (!line.drugItemId && !il.drugItemId && il.description.includes(line.drugName))
        );
        return iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED";
      });
    } else if (!invoice?.isClearedToQueue) {
      validLines = [];
    }
  }

  // Remove invoice relation from return payload to keep same structure
  const { encounter, ...rest } = p as any;
  const { invoice: _, ...encounterRest } = encounter || {};

  return res.json({
    ...rest,
    lines: validLines,
    encounter: encounterRest
  });
});

export default router;
