import { Router, Response, NextFunction } from "express";
import { searchWhere } from "../lib/search";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole, NURSE_PRESCRIBABLE_DRUG_CATEGORIES, checkPaediatricDose, doseToMg, isPaediatric } from "@emr/shared";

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

    // Children (under 16): every catalog drug dosed in mg is checked against the
    // child's weight and the drug's paediatric limits. A dose outside them needs the
    // doctor's reason; the weight used and mg/kg are stored for the pharmacist.
    const paedInfo = new Map<number, { weightKgUsed: number | null; doseMgPerKg: number | null; doseOverrideReason: string | null }>();
    const patientRow = await prisma.patient.findUnique({ where: { id: patientId }, select: { dob: true } });
    if (isPaediatric(patientRow?.dob)) {
      const latestVitals = await prisma.vitalSigns.findFirst({
        where: { visit: { patientId }, weight: { not: null } },
        orderBy: { recordedAt: "desc" },
        select: { weight: true },
      });
      const drugIds = lines.map((l: any) => l.drugItemId).filter(Boolean);
      const drugs = await prisma.drugItem.findMany({
        where: { id: { in: drugIds } },
        select: { id: true, genericName: true, strength: true, paedDoseMgPerKg: true, paedMaxDoseMg: true },
      });
      const byId = new Map(drugs.map((d) => [d.id, d]));
      for (let idx = 0; idx < lines.length; idx++) {
        const l = lines[idx];
        const drug = l.drugItemId ? byId.get(l.drugItemId) : undefined;
        const weightKg = Number(l.weightKgUsed) > 0 ? Number(l.weightKgUsed) : latestVitals?.weight ?? null;
        const doseMg = doseToMg(l.dose, drug?.strength);
        const check = checkPaediatricDose({ doseMg, weightKg, usualMgPerKg: drug?.paedDoseMgPerKg, maxDoseMg: drug?.paedMaxDoseMg });
        const reason = typeof l.doseOverrideReason === "string" && l.doseOverrideReason.trim() ? l.doseOverrideReason.trim() : null;
        if (check.warnings.length > 0 && !reason) {
          return res.status(400).json({
            error: `${l.drugName || drug?.genericName || "Drug"} ${l.dose} for this child (${weightKg ?? "?"} kg): ${check.warnings.join("; ")}. Correct the dose or give a reason.`,
          });
        }
        paedInfo.set(idx, { weightKgUsed: doseMg != null ? weightKg : null, doseMgPerKg: check.mgPerKg, doseOverrideReason: check.warnings.length ? reason : null });
      }
    }

    const prescription = await prisma.prescription.create({
      data: {
        encounterId,
        patientId,
        doctorId: req.user!.id,
        notes,
        lines: {
          create: lines.map((l: any, idx: number) => ({
            ...(paedInfo.get(idx) ?? {}),
            drugItemId: l.drugItemId || null,
            drugName: l.drugName,
            dose: l.dose,
            frequency: l.frequency,
            duration: l.duration,
            quantity: l.quantity,
            route: l.route,
            notes: l.notes,
            regimenGroupId: l.regimenGroupId || null,
            regimenStep: l.regimenStep || null,
          })),
        },
      },
      include: {
        lines: { include: { drugItem: true } },
        encounter: { include: { patient: { select: { firstName: true, lastName: true, hospitalNumber: true } } } },
      },
    });

    if (encounter.status !== "DRAFT") {
      const patientName = `${prescription.encounter.patient.firstName} ${prescription.encounter.patient.lastName}`;
      // Persisted (not just broadcast) so a pharmacist who was offline/on another
      // page still sees it waiting in their bell — previously WS-only, so it was
      // silently lost for anyone not actively connected at the moment it fired.
      // PHARMACY_TECH included alongside PHARMACIST — WAITING_PHARMACY queue
      // notifications already reach both (see notify.ts's VISIT_STATUS_ACTOR_ROLES);
      // this was the one prescription-specific alert that didn't.
      await notifyRoles(
        [UserRole.PHARMACIST, UserRole.PHARMACY_TECH],
        NotificationType.PRESCRIPTION_READY,
        "Prescription Ready",
        `${patientName} (${prescription.encounter.patient.hospitalNumber}) has ${lines.length} item(s) awaiting dispensing.`,
        {
          prescriptionId: prescription.id,
          patientName,
          hospitalNumber: prescription.encounter.patient.hospitalNumber,
          drugCount: lines.length,
        }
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
router.get("/", (req: AuthRequest, res: Response, next: NextFunction) => (async () => {
  const { status, patientId, q } = req.query as Record<string, string>;
  // Paging: ?page=1&limit=50 returns { data, total, page, limit } (newest first —
  // used for the ever-growing DISPENSED list); without it, the whole list as before.
  const page = req.query.page ? Math.max(1, parseInt(String(req.query.page), 10) || 1) : null;
  const limit = page ? Math.min(200, Math.max(1, parseInt(String(req.query.limit), 10) || 50)) : null;

  // ?recentDays=30 keeps a working queue to recent orders ("Show older" in the UI drops it).
  const recentDays = parseInt(String(req.query.recentDays ?? ""), 10);
  const recentFilter = recentDays > 0 ? { createdAt: { gte: new Date(Date.now() - recentDays * 86_400_000) } } : {};
  const listWhere: any = {
    ...recentFilter,
    status: (status as any) || "PENDING",
    patientId: patientId || undefined,
    // Same rows the loop below drops, excluded in the query so paged totals match.
    encounter: { status: { not: "DRAFT" } },
    lines: { some: { parentLineId: null } },
    ...searchWhere(q, (w) => [
      { encounter: { patient: { firstName: { contains: w, mode: "insensitive" as const } } } },
      { encounter: { patient: { lastName: { contains: w, mode: "insensitive" as const } } } },
      { encounter: { patient: { hospitalNumber: { contains: w, mode: "insensitive" as const } } } },
    ]),
  };
  const [prescriptions, total] = await Promise.all([prisma.prescription.findMany({
    where: listWhere,
    orderBy: { createdAt: page ? "desc" : "asc" },
    ...(limit ? { take: limit, skip: (page! - 1) * limit } : {}),
    include: {
      lines: { include: { drugItem: true, deviceLines: { include: { drugItem: true, dispenses: true } } } },
      // Only what the queue and the payment checks need — not the whole consultation
      // record or every invoice field.
      encounter: {
        select: {
          id: true, status: true, type: true, visitId: true, admissionId: true,
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true } },
          invoice: {
            select: {
              id: true, paymentType: true, status: true, isClearedToQueue: true, isClearedForInpatient: true,
              lines: { select: { serviceId: true, drugItemId: true, description: true, approvalStatus: true, hmoAuthorization: { select: { status: true } } } },
              partPaymentRequest: true,
            },
          },
        },
      },
      doctor: { select: { firstName: true, lastName: true } },
    },
  }), page ? prisma.prescription.count({ where: listWhere }) : Promise.resolve(0)]);

  const filteredPrescriptions: any[] = [];
  for (const prescription of prescriptions) {
    if (prescription.encounter?.status === "DRAFT") continue;
    
    const invoice = prescription.encounter?.invoice;
    // Device/consumable lines only ever appear nested under their parent's deviceLines —
    // never as their own row here.
    const topLevelLines = prescription.lines.filter((l: any) => !l.parentLineId);
    let validLines = topLevelLines;

    // Attach isCleared flag to each line instead of removing them
    if (invoice?.paymentType === "INSURANCE") {
      const validLinePromises = topLevelLines.map(async (line: any) => {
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
      validLines = topLevelLines.map((l: any) => ({ ...l, isCleared }));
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

  if (page) return res.json({ data: final, total, page, limit, totalPages: Math.max(1, Math.ceil(total / (limit || 50))) });
  return res.json(final);
})().catch(next));

// GET /api/prescriptions/parenteral-queue — outpatient IV/IM lines dispensed and ready
// for a nurse to administer. Admitted patients are excluded — they use the existing
// inpatient MAR at /nurse/admissions/[id] instead. No clearance check needed: reaching
// DISPENSED/PARTIAL status already required the invoice to be cleared.
// Excluded on the patient's CURRENT admission status (not just this line's own
// encounter): a line prescribed while still outpatient must drop off this queue the
// moment that patient is admitted elsewhere, and only return once discharged.
// NOTE: must stay above GET /:id so Express doesn't match "parenteral-queue" as an :id.
router.get("/parenteral-queue", authorize(UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const lines = await prisma.prescriptionLine.findMany({
    where: {
      route: { in: ["IV", "IM"] },
      status: { in: ["DISPENSED", "PARTIAL"] },
      parentLineId: null,
      prescription: {
        encounter: {
          type: { not: "INPATIENT" },
          admissionId: null,
          patient: { admissions: { none: { status: "ACTIVE" } } },
        },
      },
    },
    include: {
      drugItem: true,
      deviceLines: { include: { drugItem: true } },
      administrations: {
        orderBy: { administeredAt: "desc" },
        include: { administeredBy: { select: { firstName: true, lastName: true } } },
      },
      prescription: {
        include: {
          doctor: { select: { firstName: true, lastName: true } },
          encounter: {
            include: {
              patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
            },
          },
        },
      },
    },
    // PrescriptionLine.id is a random UUID (not time-ordered), so sort by the
    // parent prescription's createdAt to get genuine newest-first ordering.
    orderBy: { prescription: { createdAt: "desc" } },
  });

  return res.json(lines);
});

// GET /api/prescriptions/:id
router.get("/:id", async (req: AuthRequest, res: Response) => {
  const p = await prisma.prescription.findUnique({
    where: { id: (req.params.id as string) },
    include: {
      lines: {
        include: {
          drugItem: { include: { shopStock: true } },
          dispenses: true,
          deviceLines: { include: { drugItem: { include: { shopStock: true } }, dispenses: true } },
        },
      },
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
  // Device/consumable lines only ever appear nested under their parent's deviceLines —
  // never as their own row here.
  const topLevelLines = p.lines.filter((l: any) => !l.parentLineId);
  let validLines = topLevelLines;

  if (p.encounter?.status !== "DRAFT") {
    // For INSURANCE invoices, always check per-line approval
    if (invoice?.paymentType === "INSURANCE") {
      const validLinePromises = topLevelLines.map(async (line: any) => {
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
      validLines = topLevelLines.map((l: any) => ({ ...l, isCleared }));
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

// POST /api/prescriptions/lines/:lineId/administer — nurse (or covering doctor) records
// giving a dose to the patient. Mirrors POST /api/inpatient/mar/:prescriptionLineId exactly
// (same MedicationAdministration model) but reachable outside the inpatient/admission
// context, for the outpatient IV/IM queue at /nurse/parenteral.
router.post(
  "/lines/:lineId/administer",
  authorize(UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { status, notes } = req.body;

    // Same guard as POST /api/inpatient/mar/:prescriptionLineId — no dose against a
    // line pharmacy hasn't dispensed, or one that's been discontinued.
    const line = await prisma.prescriptionLine.findUnique({
      where: { id: req.params.lineId as string },
      select: { status: true },
    });
    if (!line) return res.status(404).json({ error: "Prescription line not found" });
    if (line.status === "PENDING") {
      return res.status(409).json({ error: "This drug hasn't been dispensed by pharmacy yet, so a dose can't be recorded" });
    }
    if (line.status === "CANCELLED") {
      return res.status(409).json({ error: "This drug has been discontinued" });
    }

    const admin = await prisma.medicationAdministration.create({
      data: {
        prescriptionLineId: req.params.lineId as string,
        administeredById: req.user!.id,
        status: status || "GIVEN",
        notes,
      },
      include: {
        administeredBy: { select: { firstName: true, lastName: true } },
      },
    });

    return res.status(201).json(admin);
  }
);

export default router;
