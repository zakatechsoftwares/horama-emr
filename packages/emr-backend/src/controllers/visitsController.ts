import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles, notifyVisitStatusRoles, rolesForVisitStatus } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { generateInvoiceForEncounter, chargeDeferredAccount, autoDeductFamilyAccountBalance, advanceVisitAfterPayment, withBillingPaymentType } from "../services/invoiceService";
import type { PaymentType } from "@prisma/client";
import { generateInvoiceNumber } from "../services/numberService";

const router = Router();
router.use(authenticate);

// GET /api/visits — today's queue
router.get("/", async (req: AuthRequest, res: Response) => {
  const { date, status, doctorId, patientId } = req.query as Record<string, string>;

  const startOfDay = new Date(date || new Date().toDateString());
  const endOfDay = new Date(startOfDay);
  endOfDay.setDate(endOfDay.getDate() + 1);

  // If the end of the requested day is in the future, it is a live queue.
  const isLiveQueue = !date || endOfDay.getTime() > Date.now();
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const whereClause: any = {
    AND: []
  };

  // Date and 24h unattended filter
  if (isLiveQueue) {
    whereClause.AND.push({
      OR: [
        { visitDate: { gte: startOfDay, lt: endOfDay } },
        {
          visitDate: { gte: twentyFourHoursAgo },
          status: { notIn: ["COMPLETED", "CANCELLED"] }
        }
      ]
    });
  } else {
    whereClause.AND.push({
      visitDate: { gte: startOfDay, lt: endOfDay }
    });
  }

  // Status filter
  if (status) {
    if (status === "WAITING_DOCTOR") {
      whereClause.AND.push({
        OR: [
          { status: "WAITING_DOCTOR" },
          {
            status: "WITH_DOCTOR",
            OR: [
              { encounter: null },
              { encounter: { status: "DRAFT" } }
            ]
          }
        ]
      });
    } else {
      whereClause.AND.push({ status });
    }
  }

  // Patient filter
  if (patientId) {
    whereClause.AND.push({ patientId });
  }

  // Doctor filter
  if (doctorId) {
    whereClause.AND.push({
      OR: [
        { doctorId: doctorId },
        { doctorId: null }
      ]
    });
    if (!status) {
      whereClause.AND.push({
        status: { in: ["WAITING_DOCTOR", "WITH_DOCTOR", "WAITING_TRIAGE"] },
        NOT: {
          status: "WITH_DOCTOR",
          encounter: { status: { in: ["SUBMITTED", "LOCKED"] } }
        }
      });
    }
  }

  const visits = await prisma.visit.findMany({
    where: whereClause,
    orderBy: [{ queueNumber: "desc" }, { createdAt: "desc" }],
    include: {
      patient: {
        select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true, gender: true, phone: true, paymentType: true },
      },
      vitalSigns: true,
      doctor: { select: { id: true, firstName: true, lastName: true } },
      nurse: { select: { firstName: true, lastName: true } },
      encounter: {
        select: { id: true, status: true, doctorId: true, type: true }
      },
    },
  });

  return res.json(visits);
});

// POST /api/visits — receptionist checks in patient or doctor initiates direct encounter
router.post(
  "/",
  authorize(UserRole.RECEPTIONIST, UserRole.NURSE, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { patientId, doctorId, type, notes, status, registrationServiceId } = req.body;
    if (!patientId) return res.status(400).json({ error: "patientId required" });

    // Prevent duplicate check-ins if the patient has an active (unattended) visit TODAY
    const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));

    // Auto-complete any stale uncompleted visits from previous days for this patient
    await prisma.visit.updateMany({
      where: {
        patientId,
        visitDate: { lt: startOfToday },
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
      data: { status: "COMPLETED" },
    });

    const activeVisit = await prisma.visit.findFirst({
      where: {
        patientId,
        visitDate: { gte: startOfToday },
        status: { in: ["WAITING_TRIAGE", "WAITING_DOCTOR", "WITH_DOCTOR"] },
      },
    });

    if (activeVisit) {
      // If the caller is a doctor, they can take over or consult this active visit directly
      if (req.user!.role === UserRole.DOCTOR) {
        const updatedVisit = await prisma.visit.update({
          where: { id: activeVisit.id },
          data: {
            doctorId: doctorId || req.user!.id,
            status: status || "WITH_DOCTOR",
          },
          include: {
            patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true } },
            doctor: { select: { id: true, firstName: true, lastName: true } },
          },
        });

        // The requesting doctor already has this patient — nobody else has a new
        // task from a takeover, so only alert if the resulting status hands the
        // patient to some other cadre (rare for a takeover, but keeps this correct
        // if a caller ever passes an explicit non-WITH_DOCTOR status).
        await notifyVisitStatusRoles(
          updatedVisit,
          NotificationType.QUEUE_UPDATE,
          "Patient Queue Update",
          `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName} is now ${updatedVisit.status.replace(/_/g, " ").toLowerCase()}`,
          { action: "STATUS_UPDATE", visitId: updatedVisit.id, patientId: updatedVisit.patient.id, status: updatedVisit.status, patientName: `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName}` }
        );

        return res.status(200).json(updatedVisit);
      }

      return res.status(400).json({ error: "Patient is already in today's active queue", visitId: activeVisit.id });
    }

    // Get next queue number for today
    const startOfDay = new Date(new Date().toDateString());
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);

    const todayCount = await prisma.visit.count({
      where: { visitDate: { gte: startOfDay, lt: endOfDay } },
    });

    const isDoctor = req.user!.role === UserRole.DOCTOR;
    const isNurse = req.user!.role === UserRole.NURSE;

    // A brand-new patient (no legacy hospital number) must pay a one-time
    // registration fee before joining the nurses' queue — see reception/register's
    // Registration Fee selector, shown only when the patient has no legacy number.
    // Validate the service + fetch the patient's payment-type details up front, before
    // creating anything, so a bad request can't leave a half-created visit behind.
    let registrationService: { id: string; name: string; price: any } | null = null;
    let feePatient: { id: string; paymentType: PaymentType; familyProfileId: string | null; corporateOrganizationId: string | null } | null = null;
    if (registrationServiceId) {
      registrationService = await prisma.service.findUnique({
        where: { id: registrationServiceId },
        select: { id: true, name: true, price: true, category: true, isActive: true },
      }) as any;
      if (!registrationService || (registrationService as any).category !== "REGISTRATION" || !(registrationService as any).isActive) {
        return res.status(400).json({ error: "Selected service is not a valid, active Registration service" });
      }
      feePatient = await prisma.patient.findUnique({
        where: { id: patientId },
        select: { id: true, paymentType: true, familyProfileId: true, corporateOrganizationId: true },
      });
      if (!feePatient) return res.status(404).json({ error: "Patient not found" });
      // Bill under the family-resolved type (see getBillingPaymentType).
      feePatient = await withBillingPaymentType(feePatient);
    }

    // A registration service priced at ₦0 means there's no fee to collect: no
    // invoice is created and the visit goes straight into the normal queue (triage,
    // or the doctor) instead of being parked at WAITING_PAYMENT with nothing to pay.
    if (registrationService && Number(registrationService.price) <= 0) {
      registrationService = null;
      feePatient = null;
    }

    const visit = await prisma.visit.create({
      data: {
        patientId,
        doctorId: doctorId || (isDoctor ? req.user!.id : null),
        nurseId: isNurse ? req.user!.id : null,
        checkedInById: req.user!.id,
        type: type || "OUTPATIENT",
        // Skips straight to WAITING_PAYMENT (bypassing WAITING_TRIAGE/WITH_DOCTOR)
        // whenever a registration fee is due — POST /payments advances it to
        // WAITING_TRIAGE once that invoice (below) is fully paid.
        status: registrationService ? "WAITING_PAYMENT" : (status || (isDoctor ? "WITH_DOCTOR" : "WAITING_TRIAGE")),
        queueNumber: todayCount + 1,
        notes,
      },
      include: {
        patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, dob: true, dobEstimated: true } },
        doctor: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    if (registrationService && feePatient) {
      const price = Number(registrationService.price);
      const isFamilyDeferred = feePatient.paymentType === "FAMILY_DEFERRED";
      const isDeferredType = isFamilyDeferred || feePatient.paymentType === "CORPORATE_DEFERRED";
      const invoiceNo = await generateInvoiceNumber();
      const feeInvoice = await prisma.invoice.create({
        data: {
          invoiceNo,
          patientId,
          visitId: visit.id,
          status: "ISSUED",
          issuedAt: new Date(),
          paymentType: feePatient.paymentType as any,
          totalAmount: price,
          netAmount: price,
          balanceDue: price,
          // Same auto-clear convention as every other deferred-billing path in this
          // app (see chargeDeferredAccount / the medical-report-fee invoice): a
          // FAMILY_DEFERRED patient's registration fee pools onto their family's
          // balance instead of needing cashier collection.
          isClearedToQueue: isFamilyDeferred,
          isClearedForInpatient: isFamilyDeferred,
          lines: {
            create: [
              {
                serviceId: registrationService.id,
                description: `Registration Fee — ${registrationService.name}`,
                quantity: 1,
                unitPrice: price,
                totalPrice: price,
                approvalStatus: feePatient.paymentType === "INSURANCE" ? "PENDING" : "APPROVED",
              },
            ],
          },
        },
      });

      if (isDeferredType) {
        await chargeDeferredAccount(feePatient, price, {
          invoiceId: feeInvoice.id,
          processedById: req.user!.id,
          notes: `Invoice ${feeInvoice.invoiceNo}`,
        });
      }
      const familyAccountAutoCleared = await autoDeductFamilyAccountBalance(feePatient, price, {
        invoiceId: feeInvoice.id,
        processedById: req.user!.id,
        notes: `Invoice ${feeInvoice.invoiceNo}`,
      });

      // FAMILY_DEFERRED auto-cleared above, or a FAMILY_ACCOUNT patient whose balance
      // just fully covered this fee — there's no separate payment event to wait for,
      // so advance the visit straight to WAITING_TRIAGE now (this also sends its own
      // "joined the queue" notification) instead of falling through to the generic
      // notify below, which would otherwise tell the cashier a fee is still awaiting
      // payment on a visit that's already past that stage.
      if (isFamilyDeferred || familyAccountAutoCleared) {
        await advanceVisitAfterPayment(feeInvoice.id);
        return res.status(201).json({ ...visit, status: "WAITING_TRIAGE" });
      }
    }

    // Notify queue update — only to whichever cadre the new visit's status
    // actually hands the patient to (e.g. WAITING_TRIAGE needs a nurse, a
    // doctor-initiated visit at WITH_DOCTOR needs nobody else, WAITING_PAYMENT
    // needs the cashier).
    await notifyVisitStatusRoles(
      visit,
      NotificationType.QUEUE_UPDATE,
      registrationService ? "Registration Fee Awaiting Payment" : "New Patient in Queue",
      registrationService
        ? `${visit.patient.firstName} ${visit.patient.lastName} needs to pay the registration fee before joining the queue.`
        : `${visit.patient.firstName} ${visit.patient.lastName} has joined the queue`,
      { action: "NEW_VISIT", visitId: visit.id, patientId: visit.patient.id, visit }
    );

    return res.status(201).json(visit);
  }
);

// POST /api/visits/direct-lab — reception creates a walk-in lab visit and encounter
router.post(
  "/direct-lab",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.CASHIER),
  async (req: AuthRequest, res: Response) => {
    const { patientId, referringClinic, serviceIds } = req.body;
    
    if (!patientId || !serviceIds || serviceIds.length === 0) {
      return res.status(400).json({ error: "patientId and at least one serviceId required" });
    }

    // Guard against a stale service list in the ordering UI (e.g. an admin deleted a
    // test after the page loaded it) — checked before creating the visit/encounter so a
    // stale reference can't leave an orphaned visit with no investigations behind.
    const requestedServiceIds = [...new Set(serviceIds as string[])];
    const existingServices = await prisma.service.findMany({
      where: { id: { in: requestedServiceIds } },
      select: { id: true },
    });
    const existingServiceIds = new Set(existingServices.map((s) => s.id));
    const missingServiceIds = requestedServiceIds.filter((id) => !existingServiceIds.has(id));
    if (missingServiceIds.length > 0) {
      return res.status(400).json({
        error: `${missingServiceIds.length} of the selected test${missingServiceIds.length === 1 ? "" : "s"} no longer exist${missingServiceIds.length === 1 ? "s" : ""} in the catalog — please remove ${missingServiceIds.length === 1 ? "it" : "them"} and try again.`,
      });
    }

    // Create a visit that skips the doctor and goes straight to WAITING_PAYMENT
    const startOfDay = new Date(new Date().toDateString());
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);

    const todayCount = await prisma.visit.count({
      where: { visitDate: { gte: startOfDay, lt: endOfDay } },
    });

    const visit = await prisma.visit.create({
      data: {
        patientId,
        type: "OUTPATIENT",
        status: "WAITING_PAYMENT",
        queueNumber: todayCount + 1,
      },
    });

    // Create a DIRECT_LAB encounter
    const encounter = await prisma.encounter.create({
      data: {
        patientId,
        visitId: visit.id,
        createdById: req.user!.id,
        type: "DIRECT_LAB",
        status: "SUBMITTED",
        referringClinic: referringClinic || null,
      }
    });

    // Create investigations
    // Clinical details from the referral, when given (optional at the front desk —
    // the requesting clinician is often outside the hospital).
    const clinicalDetails = typeof req.body.clinicalDetails === "string" && req.body.clinicalDetails.trim() ? req.body.clinicalDetails.trim() : null;
    const investigations = serviceIds.map((serviceId: string) => ({
      encounterId: encounter.id,
      patientId,
      serviceId,
      urgency: "ROUTINE",
      clinicalDetails,
    }));

    await prisma.investigation.createMany({
      data: investigations
    });

    // Generate invoice
    await generateInvoiceForEncounter(encounter.id);

    await notifyRoles(
      rolesForVisitStatus(visit.status),
      NotificationType.QUEUE_UPDATE,
      "New Invoice Awaiting Payment",
      `${referringClinic ? "A referred" : "A"} direct-lab visit needs payment.`,
      { action: "NEW_VISIT", visit }
    );

    return res.status(201).json({ visit, encounter });
  }
);

// PATCH /api/visits/:id — update status (nurse/doctor)
router.patch("/:id", async (req: AuthRequest, res: Response) => {
  const { status, doctorId, nurseId } = req.body;

  const visit = await prisma.visit.update({
    where: { id: (req.params.id as string) },
    data: {
      status,
      doctorId: doctorId === "" ? null : (doctorId !== undefined ? doctorId : undefined),
      nurseId: nurseId === "" ? null : (nurseId !== undefined ? nurseId : undefined),
    },
    include: {
      patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true } },
    },
  });

  await notifyVisitStatusRoles(
    visit,
    NotificationType.QUEUE_UPDATE,
    "Patient Queue Update",
    `${visit.patient.firstName} ${visit.patient.lastName} status updated`,
    { action: "STATUS_UPDATE", visitId: visit.id, patientId: visit.patient.id, status, patientName: `${visit.patient.firstName} ${visit.patient.lastName}` }
  );

  return res.json(visit);
});

// POST /api/visits/:id/call — doctor (or nurse) calls a waiting patient's name.
// Doesn't touch visit status — purely an announcement: pages
// reception/nurses (who are actually stationed near the waiting area) with a
// live toast so they can relay/direct the patient, alongside the caller's own
// text-to-speech announcement (handled client-side).
router.post("/:id/call", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const visit = await prisma.visit.findUnique({
    where: { id: req.params.id as string },
    include: {
      patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
    },
  });
  if (!visit) return res.status(404).json({ error: "Visit not found" });

  const callerName = req.user!.name ? `Dr. ${req.user!.name}` : "the doctor";
  await notifyRoles(
    [UserRole.RECEPTIONIST, UserRole.NURSE],
    NotificationType.GENERAL,
    "Calling Patient",
    `${visit.patient.firstName} ${visit.patient.lastName} (queue #${visit.queueNumber}) is being called by ${callerName}.`,
    { action: "PATIENT_CALLED", visitId: visit.id, patientId: visit.patient.id, patientName: `${visit.patient.firstName} ${visit.patient.lastName}`, queueNumber: visit.queueNumber }
  );

  return res.json({ success: true });
});

export default router;
