import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NotificationType } from "@emr/shared";
import { notifyRoles } from "../lib/notify";
import { getLatestClinicalNotes } from "../lib/latestDiagnoses";

const router = Router();
router.use(authenticate);

// GET /api/admissions
router.get("/", async (req: AuthRequest, res: Response) => {
  const { status } = req.query as Record<string, string>;
  const admissions = await prisma.admission.findMany({
    where: { status: (status as any) || "ACTIVE" },
    orderBy: { admissionDate: "desc" },
      include: {
        patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true, phone: true } },
        ward: true,
        bed: { include: { ward: true } },
        admittedBy: { select: { firstName: true, lastName: true } },
      },
  });

  const latestNotes = await getLatestClinicalNotes(admissions);

  const enhancedAdmissions = await Promise.all(
    admissions.map(async (adm) => {
      const draft = await prisma.encounter.findFirst({
        where: {
          admissionId: adm.id,
          type: "INPATIENT",
          doctorId: req.user!.id,
          status: "DRAFT"
        },
        select: { id: true }
      });
      return {
        ...adm,
        hasDraft: !!draft,
        latestDiagnosis: latestNotes.get(adm.id)?.diagnosis ?? null,
        latestPlan: latestNotes.get(adm.id)?.plan ?? null,
      };
    })
  );

  return res.json(enhancedAdmissions);
});

// POST /api/admissions
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { patientId, encounterId, wardId, admissionDiagnosis, admissionType } = req.body;
      if (!patientId || !encounterId) {
        return res.status(400).json({ error: "patientId and encounterId are required" });
      }

      const encounter = await prisma.encounter.findUnique({
        where: { id: encounterId },
        select: { status: true }
      });
      if (!encounter) return res.status(404).json({ error: "Encounter not found" });

      if (encounter.status === "DRAFT") {
        const existing = await prisma.admission.findFirst({
          where: { encounterId },
          include: {
            _count: {
              select: {
                inpatientVitals: true, progressNotes: true, operationNotes: true,
                labourRecords: true, procedureConsents: true, transfusionRequests: true,
                theaterCases: true,
              },
            },
          },
        });
        if (existing) {
          const existingInvoice = await prisma.invoice.findFirst({
            where: { encounterId },
            include: { payments: { select: { id: true } } },
          });
          // The ward can start caring for the patient (vitals, consents, theatre
          // cases, ...) while the consultation is still DRAFT and the admission is
          // still PENDING_PAYMENT — none of those routes check admission status.
          // Those child tables RESTRICT on admissions, so deleting the admission
          // below would throw 23001; and an admission that has progressed past
          // PENDING_PAYMENT (HMO-approved, bed assigned) shouldn't be silently
          // recreated either. Treat both the same as an already-paid admission.
          const inUse =
            existing.status !== "PENDING_PAYMENT" ||
            Object.values(existing._count).some((n) => n > 0);
          // A quick-order (see investigationsController.ts/pharmacyController.ts)
          // can bill and get paid on this encounter's admission fee while the
          // encounter itself is still DRAFT. Deleting/recreating the invoice
          // below would then hit invoices' RESTRICT FK against payments and
          // throw — which, uncaught, used to crash the whole process (Express 4
          // doesn't forward async rejections to errorHandler.ts). Once a
          // payment exists, treat an unchanged ward as a no-op save; a real
          // ward change needs the ward-transfer flow instead.
          const alreadyPaid = !!existingInvoice && existingInvoice.payments.length > 0;
          if (alreadyPaid || inUse) {
            const { _count, ...admission } = existing;
            if (!wardId || existing.wardId === wardId) {
              return res.status(200).json(admission);
            }
            return res.status(409).json({
              error: alreadyPaid
                ? "This admission's fee has already been paid, so the ward can't be changed here. Use the ward transfer flow instead."
                : "The ward has already started care on this admission, so the ward can't be changed here. Use the ward transfer flow instead.",
            });
          }

          await prisma.invoiceLine.deleteMany({
            where: { invoice: { encounterId } }
          });
          await prisma.invoice.deleteMany({
            where: { encounterId }
          });
          await prisma.admission.delete({
            where: { id: existing.id }
          });
        }
      }

      if (!wardId) {
        return res.status(200).json({ message: "Draft admission cleared" });
      }

      // Ensure ward exists and get its linked service (admission fee)
      const ward = await prisma.ward.findUnique({
        where: { id: wardId },
        include: { service: true }
      });

      if (!ward) return res.status(404).json({ error: "Ward not found" });

      // Guard against a patient ending up with two live admissions at once. The
      // cleanup above only de-dupes an admission tied to THIS SAME draft encounter
      // (e.g. the doctor changing their ward pick mid-consultation) — it does nothing
      // if a second, unrelated encounter tries to admit a patient who's already
      // mid-admission from a different one (e.g. a stray visit-less encounter created
      // by starting a fresh consultation after the original visit was already
      // consumed). Non-terminal = not yet DISCHARGED.
      const otherActiveAdmission = await prisma.admission.findFirst({
        where: {
          patientId,
          encounterId: { not: encounterId },
          status: { not: "DISCHARGED" },
        },
        include: { ward: true },
      });
      if (otherActiveAdmission) {
        return res.status(409).json({
          error: `This patient already has an admission in progress (${otherActiveAdmission.status.replace(/_/g, " ").toLowerCase()}${otherActiveAdmission.ward ? `, ${otherActiveAdmission.ward.name}` : ""}). Resolve or discharge that one before starting another.`,
        });
      }

      // Create admission
      const admission = await prisma.admission.create({
        data: {
          patientId,
          encounterId,
          wardId,
          admittedById: req.user!.id,
          admissionDiagnosis,
          admissionType: admissionType || "Emergency",
          status: "PENDING_PAYMENT",
        },
        include: {
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true, paymentType: true } },
          ward: true,
        },
      });

      return res.status(201).json(admission);
    } catch (err: any) {
      console.error("POST /admissions error:", err);
      return res.status(500).json({ error: err.message || "Failed to process admission" });
    }
  }
);

// Route removed for bypass payment

// POST /api/admissions/:id/assign-bed (Nurse Action)
router.post(
  "/:id/assign-bed",
  authorize(UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { bedId } = req.body;
    if (!bedId) return res.status(400).json({ error: "bedId is required" });

    const admission = await prisma.admission.findUnique({ where: { id: req.params.id as string } });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    if (admission.status !== "PENDING_BED_ASSIGNMENT") {
      return res.status(400).json({ error: "Admission is not pending bed assignment" });
    }

    const bed = await prisma.bed.findUnique({ where: { id: bedId } });
    if (!bed) return res.status(404).json({ error: "Bed not found" });
    if (bed.wardId !== admission.wardId) {
      return res.status(400).json({ error: "Selected bed is not in the patient's ward" });
    }
    if (bed.status === "MAINTENANCE") {
      return res.status(400).json({ error: "Selected bed is under maintenance" });
    }

    // admissionDate is when the patient actually takes the bed, not when the
    // admission was ordered (that's createdAt): discharge bills ward days from
    // admissionDate, and an order paid for days later would otherwise be
    // charged for every day the patient was at home.
    //
    // Occupancy is checked against ACTIVE admissions rather than bed.status
    // (which can be stale — see reconcileBedStatuses in wardController), and the
    // admission is advanced with a status-guarded updateMany so a double-click
    // or two nurses assigning at once can't both succeed.
    const conflict = await prisma.$transaction(async (tx) => {
      const occupant = await tx.admission.findFirst({
        where: { bedId, status: "ACTIVE", id: { not: admission.id } },
        select: { id: true },
      });
      if (occupant) return "Selected bed is already occupied";

      const claimed = await tx.admission.updateMany({
        where: { id: admission.id, status: "PENDING_BED_ASSIGNMENT" },
        data: { bedId, status: "ACTIVE",
          // A bed change after delivery must not reset the original admission.
          ...(await tx.labourRecord.findFirst({where:{admissionId:admission.id,status:"DELIVERED"},select:{id:true}}) ? {} : {admissionDate:new Date()}) },
      });
      if (claimed.count === 0) return "Admission is not pending bed assignment";

      const bedClaim = await tx.bed.updateMany({where:{id:bedId,wardId:bed.wardId,status:"AVAILABLE"},data:{status:"OCCUPIED"}});
      if (!bedClaim.count) throw new Error("Bed is no longer available");
      return null;
    }).catch(() => "Bed assignment failed. Refresh and try again.");
    if (conflict) return res.status(400).json({ error: conflict });

    return res.json({ success: true });
  }
);

// PATCH /api/admissions/:id/ward — nurse repairs an admission whose ward
// reference was lost (e.g. the ward it was targeting got deleted) by picking
// a new one. Scoped to pre-bed-assignment admissions only — an ACTIVE
// admission needs a real bed transfer, not a silent ward swap.
router.patch(
  "/:id/ward",
  authorize(UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { wardId } = req.body;
    if (!wardId) return res.status(400).json({ error: "wardId is required" });

    const admission = await prisma.admission.findUnique({ where: { id: req.params.id as string } });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    if (admission.status !== "PENDING_PAYMENT" && admission.status !== "PENDING_BED_ASSIGNMENT") {
      return res.status(400).json({ error: "Can only set the ward while an admission is awaiting payment or bed assignment" });
    }

    const ward = await prisma.ward.findUnique({ where: { id: wardId } });
    if (!ward) return res.status(404).json({ error: "Ward not found" });

    const updated = await prisma.admission.update({
      where: { id: req.params.id as string },
      data: { wardId },
      include: {
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
        ward: true,
      },
    });

    return res.json(updated);
  }
);

// POST /api/admissions/:id/transfer-ward — doctor moves an ACTIVE inpatient to a
// different ward (e.g. general ward to ICU). A bed is specific to one ward, so
// the current bed is freed immediately and the admission drops back to
// PENDING_BED_ASSIGNMENT — re-entering the same state machine a fresh admission
// goes through, so the nurse assigns a bed in the new ward via the existing
// POST /:id/assign-bed. Billing is untouched here, same as the ward "repair"
// PATCH below — neither attempts to charge a different ward's admission fee.
router.post(
  "/:id/transfer-ward",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { wardId, reason } = req.body;
    if (!wardId) return res.status(400).json({ error: "wardId is required" });

    const admission = await prisma.admission.findUnique({
      where: { id: req.params.id as string },
      include: { patient: { select: { firstName: true, lastName: true } } },
    });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    if (admission.status !== "ACTIVE") {
      return res.status(400).json({ error: "Only an active admission can be transferred to another ward" });
    }
    if (admission.wardId === wardId) {
      return res.status(400).json({ error: "Patient is already in this ward" });
    }

    const newWard = await prisma.ward.findUnique({ where: { id: wardId } });
    if (!newWard) return res.status(404).json({ error: "Ward not found" });

    const transferred = await prisma.$transaction(async (tx) => {
      const moved = await tx.admission.updateMany({
        where: { id: admission.id, status:"ACTIVE", bedId:admission.bedId, wardId:admission.wardId },
        data: { wardId, bedId: null, status: "PENDING_BED_ASSIGNMENT" },
      });
      if (!moved.count) return false;
      if (admission.bedId) await tx.bed.update({where:{id:admission.bedId},data:{status:"AVAILABLE"}});
      return true;
    }).catch(() => false);
    if (!transferred) return res.status(409).json({error:"Transfer failed. Refresh the admission and retry."});

    await notifyRoles(
      [UserRole.NURSE],
      NotificationType.GENERAL,
      "Ward Transfer — Bed Needed",
      `${admission.patient.firstName} ${admission.patient.lastName} has been transferred to ${newWard.name}${reason ? ` (${reason})` : ""} and needs a bed assignment.`,
      { admissionId: admission.id }
    );

    return res.json({ success: true });
  }
);

// POST /api/admissions/:id/change-bed — nurse moves an ACTIVE admission to a
// different bed WITHIN its current ward (the original bed needs maintenance, the
// patient asked to move, etc). Distinct from /assign-bed, which only handles the
// initial PENDING_BED_ASSIGNMENT -> ACTIVE transition; this one frees the old bed,
// occupies the new one, and leaves status ACTIVE throughout.
router.post(
  "/:id/change-bed",
  authorize(UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { bedId } = req.body;
    if (!bedId) return res.status(400).json({ error: "bedId is required" });

    const admission = await prisma.admission.findUnique({ where: { id: req.params.id as string } });
    if (!admission) return res.status(404).json({ error: "Admission not found" });
    if (admission.status !== "ACTIVE") {
      return res.status(400).json({ error: "Admission must be active to change beds" });
    }
    if (admission.bedId === bedId) {
      return res.status(400).json({ error: "Patient is already in this bed" });
    }

    const newBed = await prisma.bed.findUnique({ where: { id: bedId } });
    if (!newBed) return res.status(404).json({ error: "Bed not found" });
    if (newBed.wardId !== admission.wardId) {
      return res.status(400).json({ error: "Selected bed is not in the patient's current ward" });
    }
    if (newBed.status !== "AVAILABLE") {
      return res.status(400).json({ error: "Selected bed is not available" });
    }

    await prisma.$transaction(async (tx) => {
      if (admission.bedId) {
        await tx.bed.update({ where: { id: admission.bedId }, data: { status: "AVAILABLE" } });
      }
      await tx.bed.update({ where: { id: bedId }, data: { status: "OCCUPIED" } });
      await tx.admission.update({ where: { id: admission.id }, data: { bedId } });
    });

    return res.json({ success: true });
  }
);

// GET /api/admissions/:id/procedure-clearance
router.get(
  "/:id/procedure-clearance",
  async (req: AuthRequest, res: Response) => {
    const admission = await prisma.admission.findUnique({
      where: { id: req.params.id as string }
    });
    if (!admission) return res.json({ hasClearedProcedure: false });

    const invoices = await prisma.invoice.findMany({
      where: {
        patientId: admission.patientId,
        // From when the admission was ordered — admissionDate moves to bed
        // assignment, and a procedure is often billed before that.
        createdAt: { gte: admission.createdAt },
        OR: [
          { status: "PAID" },
          { isClearedToQueue: true },
          { isClearedForInpatient: true },
          {
            lines: {
              some: {
                service: { category: "SURGICAL_PROCEDURE" },
                OR: [
                  { hmoAuthorization: { status: "AUTHORIZED" } },
                  { approvalStatus: "APPROVED" }
                ]
              }
            }
          }
        ],
        lines: {
          some: {
            service: {
              category: "SURGICAL_PROCEDURE"
            }
          }
        }
      }
    });

    return res.json({ hasClearedProcedure: invoices.length > 0 });
  }
);

export default router;
