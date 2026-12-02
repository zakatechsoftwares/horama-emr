import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles, rolesForVisitStatus } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { generateInvoiceForEncounter } from "../services/invoiceService";
import { CLINICAL_DETAILS_REQUIRED, SPECIMEN_TYPE_REQUIRED } from "../lib/clinicalDetails";

const router = Router();
router.use(authenticate);

// Resolves which ANC fee (if any) applies to a booking/follow-up/postnatal visit,
// and whether investigations/drugs on this visit are already covered by an
// All-Inclusive package. Server-authoritative: the frontend never sends a service
// id or a billing decision, only the booking id and visit type — pricing and
// eligibility (including the 8-visit follow-up count) are always looked up fresh here.
async function resolveAncBilling(bookingId: string, visitType: "booking" | "followup" | "postnatal") {
  const booking = await prisma.ancBooking.findUnique({ where: { id: bookingId } });
  if (!booking) return { ancServiceId: null as string | null, ancBundleCovered: false };
  const isAllInclusive = booking.billingPlan === "ALL_INCLUSIVE";

  if (visitType === "booking") {
    const code = isAllInclusive ? "ANC-PKG" : "ANC-BOOK";
    const svc = await prisma.service.findFirst({ where: { category: "ANC", code } });
    return { ancServiceId: svc?.id ?? null, ancBundleCovered: isAllInclusive };
  }
  if (visitType === "followup") {
    if (isAllInclusive) {
      const count = await prisma.ancFollowupVisit.count({ where: { bookingId } });
      if (count < 8) return { ancServiceId: null, ancBundleCovered: false };
    }
    const svc = await prisma.service.findFirst({ where: { category: "ANC", code: "ANC-FUP" } });
    return { ancServiceId: svc?.id ?? null, ancBundleCovered: false };
  }
  const svc = await prisma.service.findFirst({ where: { category: "ANC", code: "ANC-PNC" } });
  return { ancServiceId: svc?.id ?? null, ancBundleCovered: false };
}

// GET /api/encounters/recent/doctor — fetches encounters submitted by doctor in last 24h
router.get("/recent/doctor", async (req: AuthRequest, res: Response) => {
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const encounters = await prisma.encounter.findMany({
    where: {
      doctorId: req.user!.id,
      status: { in: ["SUBMITTED", "LOCKED"] },
      submittedAt: { gte: twentyFourHoursAgo },
    },
    orderBy: { submittedAt: "desc" },
    include: {
      patient: {
        select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true }
      }
    }
  });

  return res.json(encounters);
});

// GET /api/encounters/:id
router.get("/:id", async (req: AuthRequest, res: Response) => {
  const enc = await prisma.encounter.findUnique({
    where: { id: (req.params.id as string) },
    include: {
      patient: true,
      visit: { include: { vitalSigns: true } },
      doctor: { select: { id: true, firstName: true, lastName: true } },
      prescriptions: { include: { lines: { include: { drugItem: true } } } },
      investigations: { include: { service: true } },
      invoice: true,
    },
  });
  if (!enc) return res.status(404).json({ error: "Encounter not found" });

  const admission = await prisma.admission.findFirst({
    where: { encounterId: enc.id }
  });

  return res.json({
    ...enc,
    admission
  });
});

// POST /api/encounters — doctor creates new encounter (DRAFT)
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { patientId, visitId, type, consultationPlace, consultationType, historySource, bookingId, ancVisitType } = req.body;
    if (!patientId) return res.status(400).json({ error: "patientId required" });

    try {
      const isAncBillingCall = !!(bookingId && ancVisitType);
      const ancBilling = isAncBillingCall
        ? await resolveAncBilling(bookingId, ancVisitType)
        : { ancServiceId: null as string | null, ancBundleCovered: false };

      let effectiveVisitId = visitId || null;
      // ANC billing calls (submitAncEncounter) are one-shot create+bill+submit actions
      // for a specific ANC visit fee and must always get their own fresh encounter.
      // Reusing whatever regular encounter already happens to be attached to today's
      // active Visit would silently drop the just-resolved ancServiceId — the reused
      // encounter is only ever returned as-is below, never updated with it, so the
      // ANC fee would never make it onto an invoice.
      if (!isAncBillingCall) {
        if (!effectiveVisitId) {
          const activeVisit = await prisma.visit.findFirst({
            where: {
              patientId,
              visitDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
              status: { in: ["WAITING_DOCTOR", "WITH_DOCTOR", "WAITING_TRIAGE"] }
            }
          });
          if (activeVisit) effectiveVisitId = activeVisit.id;
        }

        // Check if an encounter already exists for this visit
        if (effectiveVisitId) {
          const existing = await prisma.encounter.findUnique({ where: { visitId: effectiveVisitId } });
          if (existing) {
            return res.status(200).json(existing);
          }
        }
      }

      const encounter = await prisma.encounter.create({
        data: {
          patientId,
          visitId: effectiveVisitId,
          doctorId: req.user!.id,
          createdById: req.user!.id,
          type: type || "OUTPATIENT",
          consultationPlace: consultationPlace || "CLINIC",
          consultationType,
          historySource,
          status: "DRAFT",
          ancServiceId: ancBilling.ancServiceId,
          ancBundleCovered: ancBilling.ancBundleCovered,
          isAncVisit: isAncBillingCall,
        },
      });

      // Automatically assign the doctor to the visit
      if (effectiveVisitId) {
        await prisma.visit.update({
          where: { id: effectiveVisitId },
          data: { doctorId: req.user!.id },
        });
      }

      return res.status(201).json(encounter);
    } catch (err: any) {
      console.error("Error creating encounter:", err);
      return res.status(500).json({ error: "Failed to create encounter" });
    }
  }
);

// PATCH /api/encounters/:id — doctor updates (within 24h of submission)
router.patch(
  "/:id",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const enc = await prisma.encounter.findUniqueOrThrow({ where: { id: (req.params.id as string) } });

    if (enc.status === "LOCKED") {
      return res.status(403).json({ error: "Encounter is locked and cannot be edited" });
    }

    // If submitted, check 24h edit window
    if (enc.status === "SUBMITTED" && enc.submittedAt) {
      const hoursSinceSubmit = (Date.now() - enc.submittedAt.getTime()) / 3_600_000;
      if (hoursSinceSubmit > 24) {
        return res.status(403).json({ error: "24-hour edit window has expired" });
      }
    }

    const updated = await prisma.encounter.update({
      where: { id: (req.params.id as string) },
      data: {
        ...req.body,
        // Prevent status change through PATCH body
        status: enc.status,
        submittedAt: enc.submittedAt,
        lockedAt: enc.lockedAt,
      },
    });

    return res.json(updated);
  }
);

// POST /api/encounters/:id/submit — doctor submits encounter
router.post(
  "/:id/submit",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const encounterId = req.params.id as string;

    // Every test request needs the doctor's clinical details (they go on the request
    // and the lab report). Checked before submitting so nothing is half-done.
    // "Order Now" tests (committedEarly) were already checked when they were ordered.
    const missingClinical = await prisma.investigation.count({
      where: { encounterId, committedEarly: false, OR: [{ clinicalDetails: null }, { clinicalDetails: "" }] },
    });
    if (missingClinical > 0) {
      return res.status(400).json({ error: CLINICAL_DETAILS_REQUIRED });
    }
    // ...and the specimen type, which the doctor selects for each laboratory test.
    const missingSpecimen = await prisma.investigation.count({
      where: { encounterId, committedEarly: false, service: { category: "LABORATORY" }, OR: [{ specimenType: null }, { specimenType: "" }] },
    });
    if (missingSpecimen > 0) {
      return res.status(400).json({ error: SPECIMEN_TYPE_REQUIRED });
    }

    // Atomic conditional transition — a plain read-then-check-then-write here would
    // let two near-simultaneous submit calls (double-click, client retry) both pass
    // the DRAFT check and both go on to generate an invoice and advance the visit.
    // Only one concurrent call can actually flip DRAFT -> SUBMITTED; the other gets
    // count: 0 and bails out immediately instead of double-processing.
    const transition = await prisma.encounter.updateMany({
      where: { id: encounterId, status: "DRAFT" },
      data: { status: "SUBMITTED", submittedAt: new Date() },
    });
    if (transition.count === 0) {
      return res.status(400).json({ error: "Encounter already submitted" });
    }

    const updated = await prisma.encounter.findUniqueOrThrow({
      where: { id: encounterId },
      include: {
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
        prescriptions: true,
        investigations: true,
      }
    });
    const enc = updated;

    // Auto-generate invoice
    await generateInvoiceForEncounter(enc.id);

    // Update visit status
    let targetVisitId = enc.visitId;
    if (!targetVisitId) {
      const activeVisit = await prisma.visit.findFirst({
        where: {
          patientId: enc.patientId,
          visitDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
          status: { in: ["WAITING_DOCTOR", "WITH_DOCTOR", "WAITING_TRIAGE"] }
        }
      });
      if (activeVisit) targetVisitId = activeVisit.id;
    }

    if (targetVisitId) {
      const inv = await prisma.invoice.findUnique({ where: { encounterId: enc.id } });
      // INSURANCE and CORPORATE_DEFERRED are both cleared at the HMO desk rather than
      // blocking the visit on immediate cashier payment. FAMILY_DEFERRED is auto-cleared
      // onto the family's balance and kept out of the cashier's queue (its balanceDue
      // stays > 0 until the family settles), so parking it at WAITING_PAYMENT left the
      // visit there for good — nobody ever takes a payment on it.
      const hasUnpaidInvoice = inv && Number(inv.balanceDue) > 0 && inv.paymentType !== "INSURANCE" && inv.paymentType !== "CORPORATE_DEFERRED" && inv.paymentType !== "FAMILY_DEFERRED";
      const hasPrescriptions = enc.prescriptions && enc.prescriptions.length > 0;
      const hasInvestigations = enc.investigations && enc.investigations.length > 0;

      let nextStatus: any = "COMPLETED";
      if (hasUnpaidInvoice) {
        nextStatus = "WAITING_PAYMENT";
      } else if (hasInvestigations) {
        nextStatus = "WAITING_RESULTS";
      } else if (hasPrescriptions) {
        nextStatus = "WAITING_PHARMACY";
      }

      const updatedVisit = await prisma.visit.update({
        where: { id: targetVisitId },
        data: { status: nextStatus },
        include: { patient: { select: { firstName: true, lastName: true } } }
      });

      // Only the cadre the visit actually landed with next needs alerting — e.g.
      // WAITING_PHARMACY is the pharmacist's problem, not the lab's or cashier's.
      const submitTargetRoles = rolesForVisitStatus(updatedVisit.status);
      if (submitTargetRoles.length > 0) {
        await notifyRoles(
          submitTargetRoles,
          NotificationType.QUEUE_UPDATE,
          "Patient Queue Update",
          `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName} is now ${updatedVisit.status.replace(/_/g, " ").toLowerCase()}`,
          { action: "STATUS_UPDATE", visitId: updatedVisit.id, status: updatedVisit.status, patientName: `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName}` }
        );
      }
    }

    // Broadcast prescriptions and investigations is now handled by payment clearance
    // (see invoiceService.ts and paymentsController.ts)


    // Schedule lock after 24h (via a simple setTimeout — production would use a job queue)
    setTimeout(async () => {
      await prisma.encounter.update({
        where: { id: enc.id },
        data: { status: "LOCKED", lockedAt: new Date() },
      });
    }, 24 * 60 * 60 * 1000);

    return res.json(updated);
  }
);

// GET /api/encounters/patient/:patientId — patient history
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  const encounters = await prisma.encounter.findMany({
    where: { 
      patientId: (req.params.patientId as string),
      status: { in: ["SUBMITTED", "LOCKED"] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      type: true,
      consultationType: true,
      status: true,
      doctor: { select: { firstName: true, lastName: true } },
      historyOfPresentingComplaint: true,
      presentingComplaints: true,
      reviewOfSystems: true,
      problemList: true,
      differentialDiagnoses: true,
      managementPlan: true,
      generalExamination: true,
      cardiovascularExam: true,
      respiratoryExam: true,
      abdominalExam: true,
      neurologicalExam: true,
      musculoskeletalExam: true,
      skinExam: true,
      psychiatricExam: true,
      obGynExam: true,
      pastMedicalHistory: true,
      pastSurgicalHistory: true,
      medicationHistory: true,
      allergyHistory: true,
      familyHistory: true,
      socialHistory: true,
      immunizationHistory: true,
      obstetricsGynHistory: true,
      prescriptions: {
        select: {
          id: true,
          status: true,
          createdAt: true,
          lines: {
            select: {
              id: true,
              drugName: true,
              dose: true,
              frequency: true,
              duration: true,
              quantity: true,
              route: true,
              status: true,
              drugItem: { select: { genericName: true, strength: true } },
            }
          }
        }
      },
      investigations: {
        select: {
          id: true,
          status: true,
          urgency: true,
          result: true,
          resultData: true,
          resultedAt: true,
          notes: true,
          isDisputed: true,
          disputeReason: true,
          disputeReply: true,
          service: { select: { id: true, name: true, category: true } },
        }
      },
      procedures: true,
    }
  });
  return res.json(encounters);
});

export default router;
