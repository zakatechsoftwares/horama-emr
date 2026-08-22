import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole, NURSE_PRESCRIBABLE_DRUG_CATEGORIES } from "@emr/shared";

const router = Router();
router.use(authenticate);

// POST /api/prescriptions
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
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

    if (req.user!.role === UserRole.NURSE) {
      const drugItemIds = lines.map((l: any) => l.drugItemId).filter(Boolean);
      if (drugItemIds.length !== lines.length) {
        return res.status(403).json({ error: "Nurses may only prescribe catalog items (IV fluids and consumables/supplies)" });
      }
      const drugItems = await prisma.drugItem.findMany({
        where: { id: { in: drugItemIds } },
        select: { id: true, category: true },
      });
      const drugItemsById = new Map(drugItems.map((d) => [d.id, d]));
      const invalidLine = drugItemIds.find((id: string) => {
        const item = drugItemsById.get(id);
        return !item || !item.category || !NURSE_PRESCRIBABLE_DRUG_CATEGORIES.includes(item.category);
      });
      if (invalidLine) {
        return res.status(403).json({ error: "Nurses may only prescribe items in the IV Fluid or Consumable / Supply categories" });
      }
    }

    // Validate that all catalog drugs being prescribed have available stock (> 0 in shop or store) and are active
    const prescribedDrugIds = lines.map((l: any) => l.drugItemId).filter(Boolean);
    if (prescribedDrugIds.length > 0) {
      const dbDrugItems = await prisma.drugItem.findMany({
        where: { id: { in: prescribedDrugIds } },
        include: { shopStock: true, storeStock: true },
      });
      const dbDrugMap = new Map(dbDrugItems.map((d) => [d.id, d]));
      for (const line of lines) {
        if (!line.drugItemId) continue;
        const item = dbDrugMap.get(line.drugItemId);
        const totalStock = (item?.shopStock?.quantity || 0) + (item?.storeStock?.quantity || 0);
        if (!item || !item.isActive || totalStock <= 0) {
          const name = line.drugName || item?.genericName || "Selected drug";
          return res.status(400).json({
            error: `Cannot prescribe "${name}": item is currently out of stock (0 available in shop and store).`
          });
        }
      }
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

  const filteredPrescriptions: any[] = [];
  for (const prescription of prescriptions) {
    if (prescription.encounter?.status === "DRAFT") continue;
    
    const invoice = prescription.encounter?.invoice;
    let validLines = prescription.lines;

    // Attach isCleared flag to each line instead of removing them
    if (invoice?.paymentType === "INSURANCE") {
      const validLinePromises = prescription.lines.map(async (line: any) => {
        let isCleared = false;
        // Check the INSURANCE invoice first
        const iLine = invoice.lines.find((il: any) => 
          (line.drugItemId && il.drugItemId === line.drugItemId) ||
          (!line.drugItemId && !il.drugItemId && il.description.includes(line.drugName))
        );
        if (iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED") isCleared = true;
        
        // Line not found on insurance invoice — check if a cleared OOP invoice has it
        if (!isCleared && line.drugItemId) {
          const clearedOopLine = await prisma.invoiceLine.findFirst({
            where: {
              drugItemId: line.drugItemId,
              approvalStatus: "APPROVED",
              invoice: {
                patientId: prescription.patientId,
                paymentType: "OUT_OF_POCKET",
                isClearedToQueue: true,
                notes: { contains: "HMO_REJECTED" }
              }
            }
          });
          if (clearedOopLine) isCleared = true;
        }
        // Fallback: check by drug name in description
        if (!isCleared && !line.drugItemId) {
          const clearedOopLine = await prisma.invoiceLine.findFirst({
            where: {
              description: { contains: line.drugName },
              approvalStatus: "APPROVED",
              invoice: {
                patientId: prescription.patientId,
                paymentType: "OUT_OF_POCKET",
                isClearedToQueue: true,
                notes: { contains: "HMO_REJECTED" }
              }
            }
          });
          if (clearedOopLine) isCleared = true;
        }
        return { ...line, isCleared };
      });
      validLines = await Promise.all(validLinePromises);
    } else {
      // Non-insurance
      const isAdmitted = prescription.encounter?.type === "INPATIENT" ||
        prescription.encounter?.admissionId ||
        (await prisma.admission.findFirst({ where: { patientId: prescription.patientId, status: "ACTIVE" } }));
      const isCleared = !!invoice?.isClearedToQueue || !!invoice?.isClearedForInpatient || !!isAdmitted;
      validLines = prescription.lines.map((l: any) => ({ ...l, isCleared }));
    }

    // Filter out dispensed/cancelled lines unless we are explicitly looking at the DISPENSED queue
    if (status !== "DISPENSED") {
      validLines = validLines.filter((l: any) => l.status !== "DISPENSED" && l.status !== "CANCELLED");
    }

    // Only include the prescription if it has at least one valid line
    if (validLines.length > 0) {
      filteredPrescriptions.push({ ...prescription, lines: validLines });
    }
  }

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
      const validLinePromises = p.lines.map(async (line: any) => {
        let isCleared = false;
        const iLine = invoice.lines.find((il: any) => 
          (line.drugItemId && il.drugItemId === line.drugItemId) ||
          (!line.drugItemId && !il.drugItemId && il.description.includes(line.drugName))
        );
        if (iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED") isCleared = true;

        if (!isCleared && line.drugItemId) {
          const clearedOopLine = await prisma.invoiceLine.findFirst({
            where: {
              drugItemId: line.drugItemId,
              approvalStatus: "APPROVED",
              invoice: {
                patientId: p.patientId,
                paymentType: "OUT_OF_POCKET",
                isClearedToQueue: true,
                notes: { contains: "HMO_REJECTED" }
              }
            }
          });
          if (clearedOopLine) isCleared = true;
        }
        if (!isCleared && !line.drugItemId) {
          const clearedOopLine = await prisma.invoiceLine.findFirst({
            where: {
              description: { contains: line.drugName },
              approvalStatus: "APPROVED",
              invoice: {
                patientId: p.patientId,
                paymentType: "OUT_OF_POCKET",
                isClearedToQueue: true,
                notes: { contains: "HMO_REJECTED" }
              }
            }
          });
          if (clearedOopLine) isCleared = true;
        }
        return { ...line, isCleared };
      });
      validLines = await Promise.all(validLinePromises);
    } else {
      const isAdmitted = p.encounter?.type === "INPATIENT" ||
        p.encounter?.admissionId ||
        (await prisma.admission.findFirst({ where: { patientId: p.patientId, status: "ACTIVE" } }));
      const isCleared = !!invoice?.isClearedToQueue || !!invoice?.isClearedForInpatient || !!isAdmitted;
      validLines = p.lines.map((l: any) => ({ ...l, isCleared }));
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
