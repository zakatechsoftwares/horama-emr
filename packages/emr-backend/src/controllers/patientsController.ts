import { Router, Response } from "express";
import { PaymentType } from "@prisma/client";
import prisma from "../lib/prisma";
import { authenticate, authorize, authorizeFinanceApprover, AuthRequest } from "../middleware/authMiddleware";
import { generateHospitalNumber } from "../services/numberService";
import { UserRole, NotificationType, isPaediatric } from "@emr/shared";
import { notifyRoles } from "../lib/notify";
import { getPatientDebts } from "../lib/patientDebt";
import { searchWhere } from "../lib/search";

const router = Router();
router.use(authenticate);

// A native <input type="date"> can occasionally be coerced into an out-of-range value
// while typing (e.g. an extra digit landing in the year segment), which new Date()
// happily accepts and produces a nonsensical year (seen in production as year 81998) —
// Prisma then throws an unhandled "Could not convert argument value" error on create.
// Reject anything outside a plausible human lifespan instead of trusting the raw input.
function isValidDob(dob: string): boolean {
  const parsed = new Date(dob);
  if (isNaN(parsed.getTime())) return false;
  const year = parsed.getUTCFullYear();
  // Not in the future (a day of slack for time zones).
  return year >= 1900 && parsed.getTime() <= Date.now() + 24 * 60 * 60 * 1000;
}

// Date of birth is required for every patient: whether a patient is a child (under
// 16 — paediatric consultation, weight-based dosing, age-based vital-sign ranges)
// depends on it. When the exact date isn't known, reception enters an estimated age
// and the record is flagged dobEstimated.
// Children (under 16) need a parent/guardian: name, phone and relationship (kept in
// the next-of-kin fields), optionally linked to the guardian's own patient record.
async function guardianError(body: any, dob: string, selfId?: string): Promise<string | null> {
  if (!isPaediatric(dob)) return null;
  if (!body.nextOfKinFirstName?.trim() || !body.nextOfKinPhone?.trim() || !body.nextOfKinRelationship?.trim()) {
    return "For a child under 16, enter the parent/guardian's name, phone number and relationship.";
  }
  if (body.guardianPatientId) {
    if (body.guardianPatientId === selfId) return "A patient can't be their own guardian.";
    const g = await prisma.patient.findUnique({ where: { id: body.guardianPatientId }, select: { id: true } });
    if (!g) return "The linked parent/guardian record was not found.";
  }
  return null;
}

const DOB_REQUIRED = "Date of birth is required. If the exact date isn't known, enter the patient's estimated age instead.";

// A FamilyProfile's own creditLimit is the single source of truth for whether it's a
// DEFERRED (credit, balance allowed to go negative up to the limit) or DEPOSIT (strict
// prepaid wallet) family — see admin/family/page.tsx's accountType picker, which sets
// this same field. A patient's FAMILY_ACCOUNT/FAMILY_DEFERRED choice used to be a second,
// independent dropdown with nothing tying it to the family actually picked, so it could
// silently drift out of sync with the family's real setup — invoices then billed against
// whichever family member had the wrong one just sat unpaid forever (the DEPOSIT path
// requires an always-positive balance; a DEFERRED family's balance is routinely negative
// from its correctly-typed members' own spending). Always derive it from the family
// instead of trusting whatever the client sent.
async function resolveFamilyPaymentType(paymentType: PaymentType | undefined, familyProfileId: string | null | undefined): Promise<PaymentType | undefined> {
  if ((paymentType !== "FAMILY_ACCOUNT" && paymentType !== "FAMILY_DEFERRED") || !familyProfileId) {
    return paymentType;
  }
  const family = await prisma.familyProfile.findUnique({ where: { id: familyProfileId }, select: { creditLimit: true } });
  if (!family) return paymentType;
  return family.creditLimit !== null ? "FAMILY_DEFERRED" : "FAMILY_ACCOUNT";
}

// GET /api/patients/debtors — every patient with an unsettled out-of-pocket balance, keyed
// by patientId. Open to all staff roles on purpose: the whole point is that whoever is
// dealing with the patient (reception, nurse, doctor, cashier, pharmacy, lab...) can see it.
// Must stay above GET /:id so Express doesn't match "debtors" as an :id.
router.get("/debtors", async (_req: AuthRequest, res: Response) => {
  return res.json(await getPatientDebts());
});

// GET /api/patients — search & list
router.get("/", async (req: AuthRequest, res: Response) => {
  const { q, clinicalOnly, gender, excludeActiveLabour, vitalsRecorded, page = "1", limit = "20" } = req.query as Record<string, string>;
  const skip = (parseInt(page) - 1) * parseInt(limit);

  const where: any = {};

  if (gender) {
    where.gender = gender;
  }

  if (excludeActiveLabour === "true") {
    where.labourRecords = { none: { status: "ACTIVE" } };
  }

  if (vitalsRecorded === "true") {
    const startOfDay = new Date(new Date().toDateString());
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);

    where.visits = {
      some: {
        visitDate: { gte: startOfDay, lt: endOfDay },
        vitalSigns: { recordedBy: { role: "NURSE" } },
      },
    };
  }

  // Each word of the search must match some field (see lib/search). Collected in
  // where.AND, which the clinicalOnly filter below adds to rather than replaces.
  where.AND = [
    ...(searchWhere(q, (w) => [
      { firstName: { contains: w, mode: "insensitive" as const } },
      { lastName: { contains: w, mode: "insensitive" as const } },
      { hospitalNumber: { contains: w, mode: "insensitive" as const } },
      { phone: { contains: w } },
    ]).AND || []),
  ];

  if (clinicalOnly === "true") {
    const startOfDay = new Date(new Date().toDateString());
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);

    where.AND = [
      ...where.AND,
      {
        OR: [
          {
            visits: {
              some: {
                visitDate: { gte: startOfDay, lt: endOfDay },
                status: { notIn: ["WAITING_TRIAGE", "COMPLETED", "CANCELLED"] },
              },
            },
          },
          {
            admissions: {
              some: { status: "ACTIVE" },
            },
          },
        ],
      },
    ];
  }

  const [patients, total] = await Promise.all([
    prisma.patient.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: parseInt(limit),
      select: {
        id: true,
        hospitalNumber: true,
        firstName: true,
        lastName: true,
        dob: true, dobEstimated: true,
        gender: true,
        bloodGroup: true,
        phone: true,
        address: true,
        paymentType: true,
        familyApprovalStatus: true,
        hmoCompany: { select: { id: true, name: true } },
        familyProfile: { select: { id: true, familyName: true, accountBalance: true } },
        corporateOrganization: { select: { id: true, name: true, accountBalance: true } },
        outstandingBalance: true,
        creditLimit: true,
        createdAt: true,
        visits: {
          where: {
            visitDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
            status: { in: ["WAITING_TRIAGE", "WAITING_DOCTOR", "WITH_DOCTOR"] }
          },
          select: { id: true }
        },
        encounters: {
          where: { status: { in: ["SUBMITTED", "LOCKED"] } },
          orderBy: { submittedAt: "desc" },
          take: 1,
          select: { submittedAt: true }
        }
      },
    }),
    prisma.patient.count({ where }),
  ]);

  return res.json({ data: patients, total, page: parseInt(page), limit: parseInt(limit) });
});

// GET /api/patients/:id — full profile
// GET /api/patients/:id/growth — a child's measurements over time for the WHO growth
// charts: every triage vitals record with a weight, length/height or head
// circumference, plus the birth weight when the baby was delivered here.
router.get("/:id/growth", async (req: AuthRequest, res: Response) => {
  const patientId = req.params.id as string;
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { id: true, dob: true, dobEstimated: true, gender: true, bornInDeliveries: { select: { babyBirthWeightG: true, deliveryDatetime: true } } },
  });
  if (!patient) return res.status(404).json({ error: "Patient not found" });
  const vitals = await prisma.vitalSigns.findMany({
    where: { visit: { patientId }, OR: [{ weight: { not: null } }, { height: { not: null } }, { headCircumference: { not: null } }] },
    orderBy: { recordedAt: "asc" },
    select: { recordedAt: true, weight: true, height: true, headCircumference: true, muac: true },
  });
  const points: { date: Date; weight: number | null; height: number | null; headCircumference: number | null; muac: number | null; source: string }[] = [];
  const birth = patient.bornInDeliveries.find((d) => d.babyBirthWeightG != null);
  if (birth) {
    points.push({ date: birth.deliveryDatetime, weight: Number(birth.babyBirthWeightG) / 1000, height: null, headCircumference: null, muac: null, source: "Birth" });
  }
  for (const v of vitals) {
    points.push({ date: v.recordedAt, weight: v.weight, height: v.height, headCircumference: v.headCircumference, muac: v.muac, source: "Clinic" });
  }
  return res.json({ dob: patient.dob, dobEstimated: patient.dobEstimated, gender: patient.gender, points });
});

router.get("/:id", async (req: AuthRequest, res: Response) => {
  const patient = await prisma.patient.findUnique({
    where: { id: (req.params.id as string) },
    include: {
      hmoCompany: true,
      familyProfile: true,
      corporateOrganization: true,
      guardian: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, phone: true } },
      wards: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true } },
      visits: {
        orderBy: { visitDate: "desc" },
        take: 10,
        include: { vitalSigns: true, doctor: { select: { firstName: true, lastName: true } } },
      },
      encounters: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true, type: true, status: true, consultationType: true,
          problemList: true, managementPlan: true, historyOfPresentingComplaint: true,
          createdAt: true, submittedAt: true, doctor: { select: { firstName: true, lastName: true } },
          investigations: {
            select: { id: true, urgency: true, status: true, result: true, resultData: true, notes: true, resultedAt: true, service: { select: { name: true, category: true } }, reviewRequested: true, reviewedByScientist: true }
          }
        },
      },
      invoices: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, invoiceNo: true, status: true, totalAmount: true, paidAmount: true, balanceDue: true },
      },
    },
  });

  if (!patient) return res.status(404).json({ error: "Patient not found" });

  const isLabStaff = req.user?.role === UserRole.LAB_SCIENTIST || req.user?.role === UserRole.LAB_TECHNICIAN || req.user?.role === UserRole.ADMIN;
  if (!isLabStaff) {
    patient.encounters.forEach(enc => {
      if (enc.investigations) {
        enc.investigations.forEach((inv: any) => {
          if (inv.reviewRequested && !inv.reviewedByScientist) {
            inv.status = "PENDING";
            inv.result = null;
          }
        });
      }
    });
  }

  return res.json(patient);
});

// POST /api/patients — receptionist registers patient
router.post(
  "/",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN, UserRole.NURSE),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        firstName, lastName, dob, gender, phone, address, city, state, email,
        legacyHospitalNumber,
        nextOfKinFirstName, nextOfKinLastName, nextOfKinPhone, nextOfKinRelationship,
        paymentType, hmoCompanyId, familyProfileId, corporateOrganizationId, corporateIdNumber, insurancePolicyNo, creditLimit,
        corporateRelationship, corporateStaffName, corporateCostCenter,
      } = req.body;

      if (!firstName || !lastName || !phone) return res.status(400).json({ error: "Patient first name, last name, and phone number are required" });
      if (!dob) return res.status(400).json({ error: DOB_REQUIRED });
      if (!isValidDob(dob)) return res.status(400).json({ error: "Please enter a valid date of birth" });
      const gErr = await guardianError(req.body, dob);
      if (gErr) return res.status(400).json({ error: gErr });

      const existingPhone = await prisma.patient.findFirst({ where: { phone } });
      if (existingPhone) {
        return res.status(400).json({ error: `Patient already exists: A record with phone number ${phone} is already registered to ${existingPhone.firstName} ${existingPhone.lastName} (${existingPhone.hospitalNumber}).` });
      }

      const hospitalNumber = await generateHospitalNumber();
      const resolvedPaymentType = (await resolveFamilyPaymentType(paymentType, familyProfileId)) || "OUT_OF_POCKET";

      const patient = await prisma.patient.create({
        data: {
          hospitalNumber,
          legacyHospitalNumber: legacyHospitalNumber || null,
          firstName,
          lastName,
          dob: new Date(dob),
          dobEstimated: req.body.dobEstimated === true,
          guardianPatientId: req.body.guardianPatientId || null,
          gender: gender || null,
          phone,
          address,
          city,
          state,
          email,
          nextOfKinFirstName,
          nextOfKinLastName,
          nextOfKinPhone,
          nextOfKinRelationship,
          paymentType: resolvedPaymentType,
          hmoCompanyId: hmoCompanyId || null,
          familyProfileId: familyProfileId || null,
          corporateOrganizationId: corporateOrganizationId || null,
          corporateIdNumber: corporateIdNumber || null,
          corporateRelationship: corporateRelationship || null,
          corporateStaffName: corporateStaffName || null,
          corporateCostCenter: corporateCostCenter || null,
          familyApprovalStatus: (resolvedPaymentType === "FAMILY_ACCOUNT" || resolvedPaymentType === "FAMILY_DEFERRED") ? "PENDING" : null,
          insurancePolicyNo,
          creditLimit: creditLimit ? parseFloat(creditLimit) : null,
          registeredById: req.user!.id,
        },
        include: { hmoCompany: true, familyProfile: true },
      });

      if (patient.familyApprovalStatus === "PENDING" && patient.familyProfile) {
        await notifyRoles(
          [UserRole.PROPRIETOR, UserRole.ADMIN],
          NotificationType.GENERAL,
          "Family Account Approval Required",
          `Patient ${patient.firstName} ${patient.lastName} was registered under ${patient.familyProfile.familyName} family account and awaits your approval.`,
          { patientId: patient.id }
        );
      }

      return res.status(201).json(patient);
    } catch (err: any) {
      console.error("Create patient error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PATCH /api/patients/:id
router.patch(
  "/:id",
  authorize(UserRole.RECEPTIONIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const {
      firstName, lastName, dob, gender, phone, address, city, state, email,
      legacyHospitalNumber,
      nextOfKinFirstName, nextOfKinLastName, nextOfKinPhone, nextOfKinRelationship,
      paymentType, hmoCompanyId, familyProfileId, corporateOrganizationId, corporateIdNumber, insurancePolicyNo, creditLimit,
      corporateRelationship, corporateStaffName, corporateCostCenter,
    } = req.body;

    if (phone) {
      const existingPhone = await prisma.patient.findFirst({ where: { phone } });
      if (existingPhone && existingPhone.id !== req.params.id) {
        return res.status(400).json({ error: `Phone number ${phone} is already registered to ${existingPhone.firstName} ${existingPhone.lastName} (${existingPhone.hospitalNumber}).` });
      }
    }
    if (!dob) return res.status(400).json({ error: DOB_REQUIRED });
    if (!isValidDob(dob)) return res.status(400).json({ error: "Please enter a valid date of birth" });
    const gErr = await guardianError(req.body, dob, req.params.id as string);
    if (gErr) return res.status(400).json({ error: gErr });

    const resolvedPaymentType = await resolveFamilyPaymentType(paymentType, familyProfileId);

    const patient = await prisma.patient.update({
      where: { id: (req.params.id as string) },
      data: {
        firstName, lastName, dob: new Date(dob), gender: gender || null, phone,
        ...(typeof req.body.dobEstimated === "boolean" ? { dobEstimated: req.body.dobEstimated } : {}),
        ...(req.body.guardianPatientId !== undefined ? { guardianPatientId: req.body.guardianPatientId || null } : {}),
        address, city, state, email,
        legacyHospitalNumber: legacyHospitalNumber !== undefined ? (legacyHospitalNumber || null) : undefined,
        nextOfKinFirstName, nextOfKinLastName, nextOfKinPhone, nextOfKinRelationship,
        paymentType: resolvedPaymentType,
        hmoCompanyId: hmoCompanyId || null,
        familyProfileId: familyProfileId || null,
        corporateOrganizationId: corporateOrganizationId || null,
        corporateIdNumber: corporateIdNumber || null,
        corporateRelationship: corporateRelationship || null,
        corporateStaffName: corporateStaffName || null,
        corporateCostCenter: corporateCostCenter || null,
        familyApprovalStatus: (resolvedPaymentType === "FAMILY_ACCOUNT" || resolvedPaymentType === "FAMILY_DEFERRED") ? (req.body.familyApprovalStatus || "PENDING") : null,
        insurancePolicyNo,
        creditLimit: creditLimit !== undefined ? parseFloat(creditLimit) : undefined,
      },
      include: { hmoCompany: true, familyProfile: true },
    });

    return res.json(patient);
  }
);

// POST /api/patients/:id/approve-family
router.post(
  "/:id/approve-family",
  authorizeFinanceApprover,
  async (req: AuthRequest, res: Response) => {
    const { status } = req.body; // "APPROVED" or "REJECTED"
    if (!status || !["APPROVED", "REJECTED"].includes(status)) {
      return res.status(400).json({ error: "Invalid status. Must be APPROVED or REJECTED." });
    }

    try {
      const existing = await prisma.patient.findUniqueOrThrow({
        where: { id: req.params.id as string },
        include: { familyProfile: true },
      });

      const updateData: any = { familyApprovalStatus: status };

      if (status === "REJECTED") {
        // Revert patient to OUT_OF_POCKET and remove family link
        updateData.paymentType = "OUT_OF_POCKET";
        updateData.familyProfileId = null;
      }

      const patient = await prisma.patient.update({
        where: { id: req.params.id as string },
        data: updateData,
      });

      // Notify receptionist role of the decision
      await notifyRoles(
        [UserRole.RECEPTIONIST, UserRole.ADMIN],
        NotificationType.GENERAL,
        `Family Account Registration ${status === "APPROVED" ? "Approved \u2705" : "Rejected \u274c"}`,
        `${existing.firstName} ${existing.lastName}'s registration under ${existing.familyProfile?.familyName} family account has been ${status.toLowerCase()}.`,
        { patientId: patient.id }
      );

      return res.json(patient);
    } catch (err) {
      return res.status(500).json({ error: "Failed to update family approval status" });
    }
  }
);

export default router;
