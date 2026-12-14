import { Router, Response, NextFunction } from "express";
import { externaliseImageUrl, isInlineImageRef, resolveImageUrl } from "../lib/inlineImages";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { notifyRoles, notifyUser, rolesForInvestigationCategories } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { sendWhatsappMessage } from "../services/whatsappService";
import { Prisma, BloodGroup } from "@prisma/client";
import { uploadToDrive, downloadFromDrive } from "../services/driveService";
import { restoreVolusonScanToFeed } from "../services/volusonDicomService";
import { cloudMode } from "../lib/tenant";
import { generateInvoiceNumber, generateLabResultNumber } from "../services/numberService";
import { recalculateInsuranceInvoice, chargeDeferredAccount, autoDeductFamilyAccountBalance, withBillingPaymentType } from "../services/invoiceService";
import { investigationToFhirDiagnosticReport } from "../services/fhirMcsMapper";
import { advanceVisitAfterClinicalWork } from "../services/visitProgressService";
import { statusAfterCharge } from "../lib/invoiceStatus";
import { CLINICAL_DETAILS_REQUIRED, SPECIMEN_TYPE_REQUIRED } from "../lib/clinicalDetails";
import { searchWhere } from "../lib/search";
import { hospitalBrand } from "../lib/hospitalBrand";

// A lab reference range from the parameter form. Age bounds are in days
// (maxAgeDays exclusive); sex is "MALE" / "FEMALE" or empty for both.
type RangeInput = { label: string; rangeText: string; minAgeDays?: number | string | null; maxAgeDays?: number | string | null; sex?: string | null };
const optInt = (v: unknown) => (v === undefined || v === null || v === "" || isNaN(Number(v)) ? null : Math.max(0, Math.round(Number(v))));
const rangeRow = (r: RangeInput, i: number) => ({
  label: r.label,
  rangeText: r.rangeText,
  order: i,
  minAgeDays: optInt(r.minAgeDays),
  maxAgeDays: optInt(r.maxAgeDays),
  sex: r.sex === "MALE" || r.sex === "FEMALE" ? r.sex : null,
});

const router = Router();
router.use(authenticate);


// --- LAB PARAMETERS CRUD ---

// Trimmed text, or null when blank.
const cleanText = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
// A structured result is critical when any parameter carries a critical flag (set on
// the result form from the parameter's critical limits, or by the scientist).
const hasCriticalFlag = (resultData: any): boolean =>
  Array.isArray(resultData?.parameters) && resultData.parameters.some((p: any) => p?.flag === "CRITICAL_LOW" || p?.flag === "CRITICAL_HIGH");

// Critical limit from a form value: blank/invalid -> null (no limit).
const toLimit = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

router.get("/parameters", async (req: AuthRequest, res: Response) => {
  const params = await prisma.labParameter.findMany({
    orderBy: { name: "asc" },
    include: { referenceRanges: { orderBy: { order: "asc" } } },
  });
  return res.json(params);
});

router.post("/parameters", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, unit, refRange, referenceRanges, criticalLow, criticalHigh } = req.body as { name: string; unit?: string; refRange?: string; referenceRanges?: RangeInput[]; criticalLow?: number | string | null; criticalHigh?: number | string | null };
  if (!name) return res.status(400).json({ error: "Name is required" });

  try {
    const param = await prisma.labParameter.create({
      data: {
        name, unit, refRange,
        criticalLow: toLimit(criticalLow), criticalHigh: toLimit(criticalHigh),
        referenceRanges: Array.isArray(referenceRanges) && referenceRanges.length > 0
          ? { create: referenceRanges.map((r, i) => rangeRow(r, i)) }
          : undefined,
      },
      include: { referenceRanges: { orderBy: { order: "asc" } } },
    });
    return res.status(201).json(param);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "Parameter with this name already exists" });
    }
    return res.status(500).json({ error: "Server error" });
  }
});

router.patch("/parameters/:id", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, unit, refRange, referenceRanges, criticalLow, criticalHigh } = req.body as { name?: string; unit?: string; refRange?: string; referenceRanges?: RangeInput[]; criticalLow?: number | string | null; criticalHigh?: number | string | null };
  try {
    const param = await prisma.labParameter.update({
      where: { id: req.params.id as string },
      data: {
        name, unit, refRange,
        ...(criticalLow !== undefined && { criticalLow: toLimit(criticalLow) }),
        ...(criticalHigh !== undefined && { criticalHigh: toLimit(criticalHigh) }),
        // Named ranges are a small, doctor-curated list — replace wholesale on every
        // save rather than diffing, same as re-ordering is handled elsewhere in this file.
        ...(referenceRanges !== undefined && {
          referenceRanges: {
            deleteMany: {},
            create: referenceRanges.map((r, i) => rangeRow(r, i)),
          },
        }),
      },
      include: { referenceRanges: { orderBy: { order: "asc" } } },
    });
    return res.json(param);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "Parameter with this name already exists" });
    }
    return res.status(500).json({ error: "Failed to update parameter" });
  }
});

router.delete("/parameters/:id", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.labParameter.delete({ where: { id: req.params.id as string } });
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to delete parameter" });
  }
});

// --- ANTIBIOTIC CATALOG (MCS sensitivity panel) ---
// Standalone, lab-scientist-curated list — independent of the pharmacy drug catalog,
// since sensitivity testing includes indicator antibiotics the hospital may not stock.

router.get("/antibiotics", async (req: AuthRequest, res: Response) => {
  const antibiotics = await prisma.antibiotic.findMany({ orderBy: { name: "asc" } });
  return res.json(antibiotics);
});

router.post("/antibiotics", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, class: antibioticClass } = req.body as { name: string; class?: string };
  if (!name) return res.status(400).json({ error: "Name is required" });

  try {
    const antibiotic = await prisma.antibiotic.create({ data: { name, class: antibioticClass } });
    return res.status(201).json(antibiotic);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "Antibiotic with this name already exists" });
    }
    return res.status(500).json({ error: "Server error" });
  }
});

router.patch("/antibiotics/:id", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { name, class: antibioticClass } = req.body as { name?: string; class?: string };
  try {
    const antibiotic = await prisma.antibiotic.update({
      where: { id: req.params.id as string },
      data: { name, class: antibioticClass },
    });
    return res.json(antibiotic);
  } catch (err: any) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "Antibiotic with this name already exists" });
    }
    return res.status(500).json({ error: "Failed to update antibiotic" });
  }
});

router.delete("/antibiotics/:id", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    await prisma.antibiotic.delete({ where: { id: req.params.id as string } });
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: "Failed to delete antibiotic" });
  }
});

// --- PER-TEST LAB PARAMETERS (which parameters make up a given LABORATORY service) ---

// GET /api/investigations/parameters/by-service/:serviceId — ordered parameters attached to a test
router.get("/parameters/by-service/:serviceId", async (req: AuthRequest, res: Response) => {
  const links = await prisma.serviceLabParameter.findMany({
    where: { serviceId: req.params.serviceId as string },
    orderBy: { order: "asc" },
    include: { labParameter: { include: { referenceRanges: { orderBy: { order: "asc" } } } } },
  });
  return res.json(links.map((l) => ({ linkId: l.id, ...l.labParameter })));
});

// POST /api/investigations/parameters/by-service/:serviceId — attach one or more existing
// parameters to a test, appended after whatever's already attached. Skips any already linked.
router.post("/parameters/by-service/:serviceId", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const serviceId = req.params.serviceId as string;
  const { labParameterIds } = req.body as { labParameterIds: string[] };
  if (!Array.isArray(labParameterIds) || labParameterIds.length === 0) {
    return res.status(400).json({ error: "labParameterIds must be a non-empty array" });
  }

  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!service) return res.status(404).json({ error: "Service not found" });

  const existing = await prisma.serviceLabParameter.findMany({ where: { serviceId } });
  const existingIds = new Set(existing.map((l) => l.labParameterId));
  const nextOrder = existing.length > 0 ? Math.max(...existing.map((l) => l.order)) + 1 : 0;

  const toCreate = labParameterIds.filter((id) => !existingIds.has(id));
  await prisma.serviceLabParameter.createMany({
    data: toCreate.map((labParameterId, i) => ({ serviceId, labParameterId, order: nextOrder + i })),
  });

  const links = await prisma.serviceLabParameter.findMany({
    where: { serviceId },
    orderBy: { order: "asc" },
    include: { labParameter: true },
  });
  return res.status(201).json(links.map((l) => ({ linkId: l.id, ...l.labParameter })));
});

// PATCH /api/investigations/parameters/by-service/:serviceId/reorder — persist a new parameter order
router.patch("/parameters/by-service/:serviceId/reorder", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const serviceId = req.params.serviceId as string;
  const { labParameterIds } = req.body as { labParameterIds: string[] };
  if (!Array.isArray(labParameterIds)) {
    return res.status(400).json({ error: "labParameterIds must be an array" });
  }
  await prisma.$transaction(
    labParameterIds.map((labParameterId, order) =>
      prisma.serviceLabParameter.updateMany({
        where: { serviceId, labParameterId },
        data: { order },
      })
    )
  );
  return res.json({ success: true });
});

// DELETE /api/investigations/parameters/by-service/:serviceId/:paramId — unlink a parameter from a test
router.delete("/parameters/by-service/:serviceId/:paramId", authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  await prisma.serviceLabParameter.deleteMany({
    where: { serviceId: req.params.serviceId as string, labParameterId: req.params.paramId as string },
  });
  return res.json({ success: true });
});

// --- END PER-TEST LAB PARAMETERS ---

// --- END LAB PARAMETERS CRUD ---

// POST /api/investigations — doctor orders investigation
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { encounterId, patientId, orders } = req.body;
    if (!encounterId || !patientId) {
      return res.status(400).json({ error: "encounterId and patientId are required" });
    }

    const encounter = await prisma.encounter.findUnique({
      where: { id: encounterId },
      select: { status: true }
    });
    if (!encounter) return res.status(404).json({ error: "Encounter not found" });

    // Clinical details are required on every investigation request. A DRAFT encounter
    // may be saved without them (the doctor is still writing); they're enforced when
    // it's submitted (encountersController) — and here for orders added to an
    // encounter that's already been submitted.
    const clinicalFor = (o: any) => cleanText(o?.clinicalDetails) ?? cleanText(req.body.clinicalDetails);
    if (encounter.status !== "DRAFT" && Array.isArray(orders) && orders.some((o: any) => !clinicalFor(o))) {
      return res.status(400).json({ error: CLINICAL_DETAILS_REQUIRED });
    }

    if (encounter.status === "DRAFT") {
      // Ordinary draft rows are disposable (re-derived from the frontend's current
      // array on every Save Draft/Submit) — but anything ordered via "Order Now"
      // mid-consultation is already real and lab-visible, so it must survive this wipe.
      await prisma.investigation.deleteMany({
        where: { encounterId, committedEarly: false }
      });
    }

    if (!orders || orders.length === 0) {
      return res.status(200).json({ message: "Draft investigations cleared" });
    }

    // Guard against a stale service list in the ordering UI (e.g. an admin deleted a
    // test after the doctor's page loaded it) — without this, the create below throws
    // an unhandled FK violation and the whole order silently fails.
    const requestedServiceIds: string[] = Array.from(new Set<string>(orders.map((o: any) => o.serviceId)));
    const existingServices = await prisma.service.findMany({
      where: { id: { in: requestedServiceIds } },
      select: { id: true, name: true, category: true },
    });
    const existingServiceIds = new Set(existingServices.map((s) => s.id));
    const missingServiceIds = requestedServiceIds.filter((id) => !existingServiceIds.has(id));
    if (missingServiceIds.length > 0) {
      return res.status(400).json({
        error: `${missingServiceIds.length} of the selected test${missingServiceIds.length === 1 ? "" : "s"} no longer exist${missingServiceIds.length === 1 ? "s" : ""} in the catalog — please remove ${missingServiceIds.length === 1 ? "it" : "them"} and try again.`,
      });
    }

    // The requesting doctor selects the specimen type for each laboratory test.
    // Enforced like clinical details: at submit for drafts, here otherwise.
    const labServiceIds = new Set(existingServices.filter((s) => s.category === "LABORATORY").map((s) => s.id));
    if (encounter.status !== "DRAFT" && orders.some((o: any) => labServiceIds.has(o.serviceId) && !cleanText(o.specimenType))) {
      return res.status(400).json({ error: SPECIMEN_TYPE_REQUIRED });
    }

    const created = await prisma.$transaction(
      orders.map((o: any) =>
        prisma.investigation.create({
          data: {
            encounterId,
            patientId,
            serviceId: o.serviceId,
            orderedById: req.user!.id,
            urgency: o.urgency || "ROUTINE",
            notes: o.notes,
            clinicalDetails: clinicalFor(o),
            specimenType: cleanText(o.specimenType),
            status: "PENDING",
          },
        })
      )
    );

    if (encounter.status !== "DRAFT") {
      const [patient, orderedServices] = await Promise.all([
        prisma.patient.findUnique({
          where: { id: patientId },
          select: { firstName: true, lastName: true, hospitalNumber: true },
        }),
        prisma.service.findMany({
          where: { id: { in: created.map((c) => c.serviceId) } },
          select: { category: true },
        }),
      ]);

      const targetRoles = rolesForInvestigationCategories(orderedServices.map((s) => s.category));
      if (targetRoles.length > 0) {
        await notifyRoles(
          targetRoles,
          NotificationType.INVESTIGATION_ORDERED,
          "New Investigation Order",
          `${created.length} test${created.length === 1 ? "" : "s"} ordered for ${patient?.firstName} ${patient?.lastName}`,
          {
            investigations: created,
            patientName: `${patient?.firstName} ${patient?.lastName}`,
            hospitalNumber: patient?.hospitalNumber,
            count: created.length,
          }
        );
      }
    }

    return res.status(201).json(created);
  }
);

// POST /api/investigations/quick-order — "Order Now": commits a single investigation
// immediately while the encounter is still DRAFT, so the doctor can send a patient for
// a quick test and move on to the next patient without finishing/submitting the whole
// consultation note. It's billed the same way any other investigation is — appended to
// the encounter's invoice (opening one now if it doesn't exist yet, left incomplete via
// fullyGenerated: false until generateInvoiceForEncounter adds everything else at
// submit) — so it's subject to the exact same payment-clearance gate as normal orders
// (see the GET / listing below), not a bypass.
router.post("/quick-order", authorize(UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  const { encounterId, patientId, serviceId, urgency, notes } = req.body;
  if (!encounterId || !patientId || !serviceId) {
    return res.status(400).json({ error: "encounterId, patientId and serviceId are required" });
  }
  const clinicalDetails = cleanText(req.body.clinicalDetails);
  if (!clinicalDetails) return res.status(400).json({ error: CLINICAL_DETAILS_REQUIRED });

  const [encounter, service, patient] = await Promise.all([
    prisma.encounter.findUnique({ where: { id: encounterId }, select: { status: true } }),
    prisma.service.findUnique({ where: { id: serviceId } }),
    prisma.patient.findUnique({ where: { id: patientId }, select: { id: true, firstName: true, lastName: true, hospitalNumber: true, paymentType: true, familyProfileId: true, corporateOrganizationId: true } }),
  ]);
  if (!encounter) return res.status(404).json({ error: "Encounter not found" });
  if (encounter.status !== "DRAFT") {
    return res.status(409).json({ error: "This encounter is already submitted — use the regular investigation order instead" });
  }
  if (!service) return res.status(404).json({ error: "Service not found" });
  if (!patient) return res.status(404).json({ error: "Patient not found" });
  const specimenType = cleanText(req.body.specimenType);
  if (service.category === "LABORATORY" && !specimenType) return res.status(400).json({ error: SPECIMEN_TYPE_REQUIRED });

  const investigation = await prisma.investigation.create({
    data: {
      encounterId,
      patientId,
      serviceId,
      orderedById: req.user!.id,
      urgency: urgency || "ROUTINE",
      notes,
      clinicalDetails,
      specimenType,
      status: "PENDING",
      committedEarly: true,
    },
    include: { service: true },
  });

  const totalPrice = Number(service.price);
  const existingInvoice = await prisma.invoice.findUnique({ where: { encounterId } });

  // See invoiceService.ts's generateInvoiceForEncounter for why FAMILY_DEFERRED (but
  // not CORPORATE_DEFERRED) auto-clears, and chargeDeferredAccount for how both pool
  // their spending onto the family/org's shared balance instead of the patient's own.
  // Billed under the open invoice's own type when appending to it, otherwise the
  // family-resolved type (see getBillingPaymentType in invoiceService.ts).
  const billingPatient = existingInvoice
    ? { ...patient, paymentType: existingInvoice.paymentType }
    : await withBillingPaymentType(patient);
  const isFamilyDeferred = billingPatient.paymentType === "FAMILY_DEFERRED";
  const isDeferredType = isFamilyDeferred || billingPatient.paymentType === "CORPORATE_DEFERRED";

  let invoiceId: string;
  let invoiceNoForBroadcast: string;

  if (existingInvoice) {
    await prisma.invoiceLine.create({
      data: { invoiceId: existingInvoice.id, serviceId: service.id, description: service.name, quantity: 1, unitPrice: service.price, totalPrice },
    });
    const newTotal = Number(existingInvoice.totalAmount) + totalPrice;
    const newNet = Math.max(0, newTotal - Number(existingInvoice.discount));
    const newBalance = Math.max(0, newNet - Number(existingInvoice.paidAmount));
    const isNowFullyPaid = newBalance <= 0;
    const newStatus = statusAfterCharge(newBalance, Number(existingInvoice.paidAmount), existingInvoice.status);
    await prisma.invoice.update({
      where: { id: existingInvoice.id },
      data: {
        totalAmount: newTotal,
        netAmount: newNet,
        balanceDue: newBalance,
        status: newStatus,
        // Monotonic: once this invoice has been cleared, a second quick order (or the
        // encounter submit in generateInvoiceForEncounter) landing an unpaid line on
        // top of it must not re-hide the first investigation from the lab/radiology
        // queue it's already visible/in-progress in — the new balance still shows and
        // still pages cashier/accountant via the INVOICE_GENERATED notification below.
        isClearedToQueue: existingInvoice.isClearedToQueue || isNowFullyPaid || isFamilyDeferred,
        // Surfaces to the cashier that this already-cleared invoice has fresh,
        // uncollected balance — see the field comment on Invoice.hasUnclearedAddition.
        // Never true for family-deferred: there's no cashier collection step to flag.
        hasUnclearedAddition: existingInvoice.isClearedToQueue && !isNowFullyPaid && !isFamilyDeferred,
      },
    });
    if (existingInvoice.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(existingInvoice.id);
    }
    if (isDeferredType) {
      await chargeDeferredAccount(billingPatient, totalPrice, {
        invoiceId: existingInvoice.id,
        processedById: req.user!.id,
        notes: `Invoice ${existingInvoice.invoiceNo}`,
      });
    }
    await autoDeductFamilyAccountBalance(billingPatient, totalPrice, {
      invoiceId: existingInvoice.id,
      processedById: req.user!.id,
      notes: `Invoice ${existingInvoice.invoiceNo}`,
    });
    invoiceId = existingInvoice.id;
    invoiceNoForBroadcast = existingInvoice.invoiceNo;
  } else {
    const invoiceNo = await generateInvoiceNumber();
    const invoice = await prisma.invoice.create({
      data: {
        invoiceNo,
        patientId,
        encounterId,
        paymentType: billingPatient.paymentType,
        totalAmount: totalPrice,
        netAmount: totalPrice,
        balanceDue: totalPrice,
        // A ₦0 test (e.g. ANC-bundled) has nothing to collect: created already PAID
        // and cleared so lab gets the go-ahead and the cashier never sees it. A later
        // charge on this invoice reopens it (statusAfterCharge).
        status: totalPrice === 0 ? "PAID" : "ISSUED",
        issuedAt: new Date(),
        ...(totalPrice === 0 ? { paidAt: new Date() } : {}),
        isClearedToQueue: totalPrice === 0 || isFamilyDeferred,
        fullyGenerated: false,
        lines: { create: [{ serviceId: service.id, description: service.name, quantity: 1, unitPrice: service.price, totalPrice }] },
      },
    });
    if (isDeferredType) {
      await chargeDeferredAccount(billingPatient, totalPrice, {
        invoiceId: invoice.id,
        processedById: req.user!.id,
        notes: `Invoice ${invoice.invoiceNo}`,
      });
    }
    await autoDeductFamilyAccountBalance(billingPatient, totalPrice, {
      invoiceId: invoice.id,
      processedById: req.user!.id,
      notes: `Invoice ${invoice.invoiceNo}`,
    });
    invoiceId = invoice.id;
    invoiceNoForBroadcast = invoice.invoiceNo;
  }

  const quickOrderTargetRoles = rolesForInvestigationCategories([service.category]);
  if (quickOrderTargetRoles.length > 0) {
    await notifyRoles(
      quickOrderTargetRoles,
      NotificationType.INVESTIGATION_ORDERED,
      "New Investigation Order",
      `1 test ordered for ${patient.firstName} ${patient.lastName}`,
      {
        investigations: [investigation],
        patientName: `${patient.firstName} ${patient.lastName}`,
        hospitalNumber: patient.hospitalNumber,
        count: 1,
      }
    );
  }

  // Nothing new to collect for a ₦0 test — don't page the cashier/accountant.
  if (totalPrice > 0) await notifyRoles(
    (patient.paymentType === "INSURANCE" || patient.paymentType === "CORPORATE_DEFERRED") ? [UserRole.RECEPTIONIST, UserRole.ACCOUNTANT] : [UserRole.CASHIER, UserRole.ACCOUNTANT],
    NotificationType.INVOICE_GENERATED,
    "New Invoice Generated",
    `Invoice ${invoiceNoForBroadcast} generated for ${patient.firstName} ${patient.lastName}`,
    {
      invoiceId,
      invoiceNo: invoiceNoForBroadcast,
      patientName: `${patient.firstName} ${patient.lastName}`,
      hospitalNumber: patient.hospitalNumber,
    }
  );

  return res.status(201).json(investigation);
});

// GET /api/investigations/dashboard — lab/radiology dashboard metrics
router.get("/dashboard", async (req: AuthRequest, res: Response) => {
  const { category } = req.query;
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  // RADIOLOGY and ULTRASOUND are separate ServiceCategory values but share one desk/dashboard.
  const baseWhere = category === "RADIOLOGY"
    ? { service: { category: { in: ["RADIOLOGY", "ULTRASOUND"] } } }
    : category ? { service: { category: category as any } } : {};

  const allPending = await prisma.investigation.findMany({
    where: { status: "PENDING", ...baseWhere },
    include: {
      encounter: {
        include: {
          invoice: { include: { lines: { include: { hmoAuthorization: true } } } }
        }
      }
    }
  });

  const filterInv = (inv: any) => {
    if (inv.encounter?.status === "DRAFT") return false;
    if (inv.encounter?.invoice?.isClearedToQueue || inv.encounter?.invoice?.isClearedForInpatient || inv.encounter?.type === "INPATIENT" || inv.encounter?.admissionId) return true;
    const invoice = inv.encounter?.invoice;
    if (invoice?.paymentType === "INSURANCE") {
      const iLine = invoice.lines.find((il: any) => il.serviceId === inv.serviceId);
      if (iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED") return true;
    }
    return false;
  };

  const validPending = allPending.filter(filterInv);
  const pendingCount = validPending.length;
  const statCount = validPending.filter((inv: any) => inv.urgency === "STAT").length;
  const urgentCount = validPending.filter((inv: any) => inv.urgency === "URGENT").length;

  const allCompletedToday = await prisma.investigation.findMany({
    where: { status: "COMPLETED", resultedAt: { gte: startOfDay }, ...baseWhere },
    orderBy: { createdAt: "desc" },
    include: {
      service: { select: { name: true } },
      encounter: {
        include: {
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true } },
          invoice: { include: { lines: { include: { hmoAuthorization: true } } } }
        }
      }
    }
  });

  const validCompletedToday = allCompletedToday.filter(filterInv);
  const completedTodayCount = validCompletedToday.length;
  // All of today's completed tests (not just the latest 5): the dashboard groups them
  // by patient and order date and shows the newest few groups, which needs every test
  // in those groups rather than a cut that can split one patient's order.
  const recentCompleted = validCompletedToday.map(inv => {
    const { encounter, ...rest } = inv;
    const { invoice, ...encounterRest } = encounter as any;
    return { ...rest, encounter: encounterRest };
  });

  return res.json({
    pendingCount,
    completedTodayCount,
    statCount,
    urgentCount,
    recentCompleted,
  });
});

// Calendar day an investigation was ordered on, in the hospital's time zone
// (West Africa Time, UTC+1, no daylight saving) — matches what lab staff see.
const orderDayKey = (d: Date) => new Date(d.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);

// GET /api/investigations/archive
router.get("/archive", async (req: AuthRequest, res: Response) => {
  const { search, startDate, endDate, serviceId, page = "1", limit = "25" } = req.query as Record<string, string>;

  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10);
  const skip = (pageNum - 1) * limitNum;

  const whereClause: any = {
    status: "COMPLETED",
    service: { category: "LABORATORY" }
  };

  if (serviceId) {
    whereClause.serviceId = serviceId;
  }

  if (search) {
    whereClause.encounter = {
      patient: searchWhere(search, (w) => [
        { firstName: { contains: w, mode: "insensitive" } },
        { lastName: { contains: w, mode: "insensitive" } },
        { hospitalNumber: { contains: w, mode: "insensitive" } },
        { phone: { contains: w } },
      ]),
    };
  }

  if (startDate || endDate) {
    whereClause.resultedAt = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      whereClause.resultedAt.gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      whereClause.resultedAt.lte = e;
    }
  }

  // The archive is shown grouped by patient and order date (newest order date
  // first), so it's paginated by those groups rather than by individual tests —
  // otherwise one patient's tests from the same day could be split across two
  // pages. A light pass over just (id, patient, order time) builds the groups;
  // only the current page's tests are then loaded in full. `limit` is the number
  // of groups per page.
  const keys = await prisma.investigation.findMany({
    where: whereClause,
    select: { id: true, patientId: true, createdAt: true },
  });
  const groups = new Map<string, { latest: number; ids: string[] }>();
  for (const k of keys) {
    const key = `${k.patientId}|${orderDayKey(k.createdAt)}`;
    const g = groups.get(key);
    if (g) {
      g.ids.push(k.id);
      g.latest = Math.max(g.latest, k.createdAt.getTime());
    } else {
      groups.set(key, { latest: k.createdAt.getTime(), ids: [k.id] });
    }
  }
  const sortedGroups = Array.from(groups.values()).sort((a, b) => b.latest - a.latest);
  const pageIds = sortedGroups.slice(skip, skip + limitNum).flatMap((g) => g.ids);

  const investigations = await prisma.investigation.findMany({
    where: { id: { in: pageIds } },
    orderBy: { createdAt: "desc" },
    include: {
      service: true,
      encounter: {
        include: {
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, phone: true, gender: true, dob: true, dobEstimated: true } },
          doctor: { select: { firstName: true, lastName: true } }
        }
      }
    }
  });

  return res.json({
    data: investigations,
    pagination: {
      total: keys.length,
      totalGroups: sortedGroups.length,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(sortedGroups.length / limitNum)
    }
  });
});

// POST /api/investigations/report-prints — records a printed multi-result lab
// report so its QR code can link to it (/verify/LAB_REPORT/<id>). Every result must
// exist, be completed, and belong to the same patient.
router.post("/report-prints", async (req: AuthRequest, res: Response) => {
  const ids: unknown = req.body?.investigationIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every((x) => typeof x === "string")) {
    return res.status(400).json({ error: "investigationIds must be a non-empty list of ids" });
  }
  const uniqueIds = Array.from(new Set(ids as string[]));
  const invs = await prisma.investigation.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, patientId: true, status: true },
  });
  if (invs.length !== uniqueIds.length) return res.status(404).json({ error: "One or more results were not found" });
  if (invs.some((i) => i.status !== "COMPLETED")) return res.status(400).json({ error: "Only completed results can be printed" });
  const patientIds = new Set(invs.map((i) => i.patientId));
  if (patientIds.size !== 1) return res.status(400).json({ error: "A lab report can only contain one patient's results" });

  const record = await prisma.labReportPrint.create({
    data: { patientId: invs[0].patientId, investigationIds: uniqueIds, printedById: req.user!.id },
  });
  return res.status(201).json({ id: record.id });
});

// GET /api/investigations — queue
router.get("/", (req: AuthRequest, res: Response, next: NextFunction) => (async () => {
  const { status, patientId, category, isDisputed, orderedById, labDiscipline, q } = req.query as Record<string, string>;
  // Paging: ?page=1&limit=50 returns { data, total, page, limit }; ?limit=N alone
  // returns the first N as before (array). Without either, the whole list (array)
  // — fine for the PENDING queues, which stay short.
  const page = req.query.page ? Math.max(1, parseInt(String(req.query.page), 10) || 1) : null;
  const limit = req.query.limit ? Math.min(200, Math.max(1, parseInt(String(req.query.limit), 10) || 50)) : page ? 50 : null;

  const statusFilter = status ? (status.includes(",") ? { in: status.split(",") } : status) : undefined;

  // RADIOLOGY and ULTRASOUND are separate ServiceCategory values, but the radiology
  // queue treats them as one desk — mirror that here so ultrasound orders (e.g. from
  // the doctor's quick-order "Order Now" button) actually show up when it asks for
  // category=RADIOLOGY, instead of being silently excluded by an exact-match filter.
  const serviceFilter: any = {};
  if (category === "RADIOLOGY") serviceFilter.category = { in: ["RADIOLOGY", "ULTRASOUND"] };
  else if (category) serviceFilter.category = category;
  if (labDiscipline) serviceFilter.labDiscipline = labDiscipline;

  // ?recentDays=30 keeps a working queue to recent orders ("Show older" in the UI drops it).
  const recentDays = parseInt(String(req.query.recentDays ?? ""), 10);
  const recentFilter = recentDays > 0 ? { createdAt: { gte: new Date(Date.now() - recentDays * 86_400_000) } } : {};
  const listWhere: any = {
    ...recentFilter,
      ...(statusFilter ? { status: statusFilter as any } : (status ? { status: status as any } : { status: "PENDING" })),
      patientId: patientId || undefined,
      ...(orderedById ? {
        OR: [
          { orderedById },
          { encounter: { doctorId: orderedById } }
        ]
      } : {}),
      ...(Object.keys(serviceFilter).length > 0 ? { service: serviceFilter } : {}),
      ...(isDisputed === "true" ? { isDisputed: true } : {}),
      // Uncommitted draft rows are dropped below anyway; excluding them here keeps paged totals honest.
      NOT: { encounter: { status: "DRAFT" }, committedEarly: false },
      ...searchWhere(q, (w) => [
        { encounter: { patient: { firstName: { contains: w, mode: "insensitive" as const } } } },
        { encounter: { patient: { lastName: { contains: w, mode: "insensitive" as const } } } },
        { encounter: { patient: { hospitalNumber: { contains: w, mode: "insensitive" as const } } } },
        { service: { name: { contains: w, mode: "insensitive" as const } } },
        { labResultNo: { contains: w, mode: "insensitive" as const } },
      ]),
  };
  const [investigations, total] = await Promise.all([prisma.investigation.findMany({
    where: listWhere,
    ...(limit ? { take: limit, skip: page ? (page - 1) * limit : 0 } : {}),
    orderBy: (status?.includes("COMPLETED") || status?.includes("PARTIAL"))
      ? [{ resultedAt: "desc" }, { createdAt: "desc" }]
      : [{ urgency: "asc" }, { createdAt: "asc" }],
    include: {
      service: true,
      // Only what the screens and the payment checks below need — not the whole
      // consultation record or every invoice field (lists used to be huge).
      encounter: {
        select: {
          id: true, status: true, type: true, visitId: true, doctorId: true, admissionId: true,
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, dobEstimated: true } },
          doctor: { select: { firstName: true, lastName: true } },
          invoice: {
            select: {
              id: true, paymentType: true, status: true, isClearedToQueue: true, isClearedForInpatient: true, balanceDue: true, paidAmount: true, netAmount: true,
              lines: { select: { serviceId: true, drugItemId: true, description: true, approvalStatus: true, hmoAuthorization: { select: { status: true } } } },
              partPaymentRequest: true,
            },
          },
        },
      },
    },
  }), page ? prisma.investigation.count({ where: listWhere }) : Promise.resolve(0)]);

  const filtered = await Promise.all(investigations.map(async (inv) => {
    // Ordinary draft rows are just disposable placeholders until the encounter is
    // submitted. A committedEarly ("Order Now") investigation is real and already
    // billed (see the quick-order endpoint) even though its encounter is still
    // DRAFT, so it falls through to the same payment-clearance check as everything
    // else below rather than being hidden here.
    if (inv.encounter?.status === "DRAFT" && !inv.committedEarly) return null;

    const invoice = inv.encounter?.invoice;

    // For INSURANCE invoices, always check per-line approval.
    if (invoice?.paymentType === "INSURANCE") {
      const iLine = invoice.lines.find(il => il.serviceId === inv.serviceId);
      if (iLine?.hmoAuthorization?.status === "AUTHORIZED" || iLine?.approvalStatus === "APPROVED") return inv;
      
      // Line not found on insurance invoice — it may have been rejected and moved to an OOP invoice.
      // Check if a cleared OOP invoice for this patient has this service line.
      if (!iLine) {
        const clearedOopLine = await prisma.invoiceLine.findFirst({
          where: {
            serviceId: inv.serviceId,
            approvalStatus: "APPROVED",
            invoice: {
              patientId: inv.patientId,
              paymentType: "OUT_OF_POCKET",
              isClearedToQueue: true,
              notes: { contains: "HMO_REJECTED" }
            }
          }
        });
        if (clearedOopLine) return inv;
      }
      return null;
    }

    // For non-insurance invoices, use isClearedToQueue or inpatient status
    if (invoice?.isClearedToQueue || invoice?.isClearedForInpatient || inv.encounter?.type === "INPATIENT" || inv.encounter?.admissionId) return inv;
    
    return null;
  }));

  const validFiltered = filtered.filter(Boolean);

  const final = validFiltered.reduce((acc, inv) => {
    const { encounter, ...rest } = inv as any;
    const { invoice, ...encounterRest } = encounter as any;
    
    let processedRest = { ...rest };
    const isPendingReview = processedRest.reviewRequested && !processedRest.reviewedByScientist;
    const isLabStaff = req.user?.role === UserRole.LAB_SCIENTIST || req.user?.role === UserRole.LAB_TECHNICIAN || req.user?.role === UserRole.ADMIN;
    
    if (isPendingReview && !isLabStaff) {
      // Do not return this investigation to the doctor/non-lab staff
      return acc;
    }

    acc.push({ ...processedRest, encounter: encounterRest });
    return acc;
  }, [] as any[]);

  if (page) return res.json({ data: final, total, page, limit, totalPages: Math.max(1, Math.ceil(total / (limit || 50))) });
  return res.json(final);
})().catch(next));

// GET /api/investigations/:id — fetch single investigation detail
router.get("/:id", async (req: AuthRequest, res: Response) => {
  const inv = await prisma.investigation.findUnique({
    where: { id: req.params.id as string },
    include: {
      // labDiscipline: the printed lab report groups results by discipline
      // (PrintableLabReportBatch); without it every result printed as "Unclassified".
      service: { select: { id: true, name: true, resultTemplate: true, labDiscipline: true, category: true } },
      encounter: {
        include: {
          patient: { select: { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true, dobEstimated: true } },
          doctor: { select: { firstName: true, lastName: true } },
        },
      },
      tech: { select: { firstName: true, lastName: true, role: true } },
      orderedBy: { select: { firstName: true, lastName: true } },
    },
  });
  if (!inv) return res.status(404).json({ error: "Investigation not found" });
  // Suggestions for the result form: specimen and method usually repeat for a test.
  const previous = await prisma.investigation.findFirst({
    where: { serviceId: inv.serviceId, id: { not: inv.id }, specimenType: { not: null } },
    orderBy: { resultedAt: "desc" },
    select: { specimenType: true, specimenSource: true, analyticalMethod: true },
  });
  return res.json({ ...inv, previousSpecimen: previous });
});

// GET /api/investigations/:id/fhir — read-only FHIR R4 DiagnosticReport export for a
// completed/partial MCS result. Internal-standardization only — no external FHIR server
// is contacted; this just shapes our own data as valid FHIR JSON.
router.get(
  "/:id/fhir",
  authorize(UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const inv = await prisma.investigation.findUnique({
      where: { id: req.params.id as string },
      include: {
        service: { select: { name: true, resultTemplate: true } },
        encounter: { include: { patient: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!inv) return res.status(404).json({ error: "Investigation not found" });
    if (inv.service.resultTemplate !== "MCS") {
      return res.status(400).json({ error: "This investigation is not an MCS report" });
    }
    if (inv.status !== "COMPLETED" && inv.status !== "PARTIAL") {
      return res.status(400).json({ error: "This investigation has no result to export yet" });
    }
    if (!inv.resultData || typeof inv.resultData !== "object" || !(inv.resultData as any).mcs) {
      return res.status(400).json({ error: "This investigation has no MCS result data" });
    }

    const report = investigationToFhirDiagnosticReport(inv as any);
    return res.json(report);
  }
);

// PATCH /api/investigations/:id/result — lab tech enters result
router.patch(
  "/:id/result",
  authorize(UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN, UserRole.RADIOLOGIST, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { result, resultData, isPartial, reviewRequested } = req.body;
    
    // Allow empty result string if resultData is provided for partial saves
    if (!result && !resultData) return res.status(400).json({ error: "result or resultData is required" });

    const currentInv = await prisma.investigation.findUnique({
      where: { id: req.params.id as string },
      include: { service: { select: { category: true } } },
    });
    if (!currentInv) return res.status(404).json({ error: "Investigation not found" });

    // Report details (lab reports). Anything not sent keeps its saved value.
    const pick = (key: string, current: string | null) => (key in req.body ? cleanText(req.body[key]) : current);
    const specimenType = pick("specimenType", currentInv.specimenType);
    const specimenSource = pick("specimenSource", currentInv.specimenSource);
    const analyticalMethod = pick("analyticalMethod", currentInv.analyticalMethod);
    const interpretation = pick("interpretation", currentInv.interpretation);
    let specimenCollectedAt = currentInv.specimenCollectedAt;
    if ("specimenCollectedAt" in req.body) {
      const raw = req.body.specimenCollectedAt;
      specimenCollectedAt = raw ? new Date(raw) : null;
      if (specimenCollectedAt && Number.isNaN(specimenCollectedAt.getTime())) {
        return res.status(400).json({ error: "Specimen collection date/time is not a valid date" });
      }
      if (specimenCollectedAt && specimenCollectedAt.getTime() > Date.now() + 5 * 60 * 1000) {
        return res.status(400).json({ error: "Specimen collection date/time cannot be in the future" });
      }
    }
    const isLab = currentInv.service.category === "LABORATORY";
    if (isLab && !isPartial) {
      if (!specimenType) return res.status(400).json({ error: "Specimen type is required to complete a lab result" });
      if (!specimenCollectedAt) return res.status(400).json({ error: "Specimen collection date and time are required to complete a lab result" });
    }
    const hasCriticalResult = isLab && hasCriticalFlag(resultData);

    // Block editing if already completed and not disputed
    if (currentInv.status === "COMPLETED" && !currentInv.isDisputed && req.user!.role !== UserRole.ADMIN && req.user!.role !== UserRole.DOCTOR) {
      return res.status(403).json({ error: "Cannot edit a completed result unless it is disputed by the doctor." });
    }

    const newStatus = isPartial ? "PARTIAL" : "COMPLETED";
    
    // If a lab scientist is updating a result that had a review requested, mark it reviewed
    let reviewedByScientist = currentInv.reviewedByScientist;
    if (req.user!.role === UserRole.LAB_SCIENTIST && currentInv.reviewRequested) {
      reviewedByScientist = true;
    }

    const newLog = {
      action: `Result saved (${newStatus})`,
      date: new Date().toISOString(),
      userId: req.user!.id,
      userName: `${req.user!.firstName} ${req.user!.lastName}`,
      userRole: req.user!.role,
    };
    const currentLogs = Array.isArray(currentInv.activityLogs) ? currentInv.activityLogs : [];
    const updatedLogs = [...currentLogs, newLog];

    // Assigned once, the first time any result is saved — kept unchanged through
    // later edits, reruns, and disputes on the same investigation.
    const labResultNo = currentInv.labResultNo || (await generateLabResultNumber());

    const inv = await prisma.investigation.update({
      where: { id: (req.params.id as string) },
      data: {
        activityLogs: updatedLogs,
        result: result || currentInv.result,
        resultData,
        status: newStatus,
        techId: req.user!.id,
        resultedAt: new Date(),
        reviewRequested: reviewRequested ?? currentInv.reviewRequested,
        reviewedByScientist,
        isDisputed: false,
        disputeReply: null,
        labResultNo,
        specimenType,
        specimenSource,
        specimenCollectedAt,
        analyticalMethod,
        interpretation,
        hasCriticalResult,
      },
      include: {
        encounter: {
          include: {
            patient: { select: { firstName: true, lastName: true, hospitalNumber: true, phone: true } },
          },
        },
        service: { select: { name: true } },
      },
    });

    // Sync a finalized Blood Grouping result's interpreted group back onto the patient
    // record. Investigation.resultData is test-scoped and transient (a rerun clears it),
    // but Patient.bloodGroup is a safety-critical attribute read directly by other flows
    // (ANC Rh-negative red-flagging, blood bank cross-match) — without this, a completed
    // blood group test would silently never reach any of them.
    const interpretedGroup = resultData?.bloodGrouping?.interpretedGroup;
    if (newStatus === "COMPLETED" && interpretedGroup && Object.values(BloodGroup).includes(interpretedGroup)) {
      try {
        await prisma.patient.update({
          where: { id: currentInv.patientId },
          data: { bloodGroup: interpretedGroup },
        });
      } catch (e) {
        console.error(`[Investigation ${inv.id}] Failed to sync interpreted blood group to patient record:`, e);
      }
    }

    const isPendingReview = inv.reviewRequested && !inv.reviewedByScientist;
    const isFullyCompleted = newStatus === "COMPLETED" && !isPendingReview;

    // The last outstanding result moves the visit on from WAITING_RESULTS.
    if (isFullyCompleted) await advanceVisitAfterClinicalWork(inv.encounterId);

    // Notify the doctor only if the result is fully completed (or was updated while disputed)
    if (inv.orderedById && isFullyCompleted) {
      const resultMessage = currentInv.isDisputed ? "Lab responded with updated results." : "New result available.";
      await notifyUser(
        inv.orderedById,
        NotificationType.RESULT_AVAILABLE,
        `${inv.service.name} Result Ready`,
        `${resultMessage} ${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName} — ${inv.service.name}`,
        {
          investigationId: inv.id,
          testName: inv.service.name,
          patientName: `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`,
          result: inv.result,
          message: resultMessage,
        }
      );
    }

    // Critical result: alert the requesting doctor straight away (on every save that
    // newly turns critical, partial or not — a critical value can't wait for the rest).
    const criticalDoctorId = inv.orderedById;
    if (hasCriticalResult && !currentInv.hasCriticalResult && criticalDoctorId) {
      const patientName = `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`;
      await notifyUser(
        criticalDoctorId,
        NotificationType.RESULT_AVAILABLE,
        `CRITICAL RESULT: ${inv.service.name}`,
        `Critical value in ${inv.service.name} for ${patientName} (${inv.encounter.patient.hospitalNumber}). Please review urgently.`,
        { investigationId: inv.id, testName: inv.service.name, patientName, critical: true }
      ).catch((err) => console.error(`[Investigation ${inv.id}] Failed to send critical result alert:`, err));
    }

    // Notify the patient via WhatsApp if phone number exists and it's fully completed
    if (inv.encounter.patient.phone && isFullyCompleted && !currentInv.isDisputed) {
      const patientPhone = inv.encounter.patient.phone;
      const patientName = `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`;
      const testName = inv.service.name;
      
      const messageBody = `Hello ${patientName}, your lab results for ${testName} are now ready for review. Please visit your doctor for more details. - ${await hospitalBrand("Horama Specialist Hospital")}`;
      
      sendWhatsappMessage(patientPhone, messageBody).catch(err => {
        console.error(`[WhatsApp] Failed to send lab result notification to ${patientPhone}:`, err);
      });
    }

    return res.json(inv);
  }
);

// POST /api/investigations/:id/rerun — lab scientist requests rerun
router.post(
  "/:id/rerun",
  authorize(UserRole.LAB_SCIENTIST, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reason } = req.body;
    
    const currentInv = await prisma.investigation.findUnique({ where: { id: req.params.id as string } });
    if (!currentInv) return res.status(404).json({ error: "Investigation not found" });

    // Append rerun reason to notes if provided
    const rerunNote = reason ? `\n[Re-run requested by Scientist]: ${reason}` : `\n[Re-run requested by Scientist]`;
    const updatedNotes = currentInv.notes ? currentInv.notes + rerunNote : rerunNote.trim();

    const newLog = {
      action: "Re-run requested",
      reason: reason || undefined,
      date: new Date().toISOString(),
      userId: req.user!.id,
      userName: `${req.user!.firstName} ${req.user!.lastName}`,
      userRole: req.user!.role,
    };
    const currentLogs = Array.isArray(currentInv.activityLogs) ? currentInv.activityLogs : [];
    const updatedLogs = [...currentLogs, newLog];

    const inv = await prisma.investigation.update({
      where: { id: (req.params.id as string) },
      data: {
        activityLogs: updatedLogs,
        status: "PENDING",
        result: null,
        resultData: Prisma.DbNull,
        reviewRequested: false,
        reviewedByScientist: false,
        notes: updatedNotes,
      },
    });

    return res.json(inv);
  }
);

// POST /api/investigations/:id/dispute — doctor disputes result
router.post(
  "/:id/dispute",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reason } = req.body;
    if (!reason) return res.status(400).json({ error: "Dispute reason is required" });

    const currentInv = await prisma.investigation.findUnique({ where: { id: req.params.id as string } });
    if (!currentInv) return res.status(404).json({ error: "Investigation not found" });

    const newLog = {
      action: "Doctor disputed result",
      reason: reason,
      date: new Date().toISOString(),
      userId: req.user!.id,
      userName: `${req.user!.firstName} ${req.user!.lastName}`,
      userRole: req.user!.role,
    };
    const currentLogs = Array.isArray(currentInv.activityLogs) ? currentInv.activityLogs : [];
    const updatedLogs = [...currentLogs, newLog];

    const inv = await prisma.investigation.update({
      where: { id: currentInv.id },
      data: {
        activityLogs: updatedLogs,
        isDisputed: true,
        disputeReason: reason,
      },
      include: {
        service: { select: { name: true } },
        encounter: { include: { patient: { select: { firstName: true, lastName: true } } } }
      }
    });

    // Notify lab scientists and technicians
    await notifyRoles(
      [UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN],
      NotificationType.SYSTEM_MESSAGE,
      "Result Disputed",
      `Doctor disputed result for ${inv.service.name} (Patient: ${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}). Reason: ${reason}`,
      { investigationId: inv.id }
    );

    return res.json(inv);
  }
);

// POST /api/investigations/:id/reply-dispute — lab replies to dispute without necessarily changing result
router.post(
  "/:id/reply-dispute",
  authorize(UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { reply } = req.body;
    if (!reply) return res.status(400).json({ error: "Reply is required" });

    const currentInv = await prisma.investigation.findUnique({ where: { id: req.params.id as string } });
    if (!currentInv) return res.status(404).json({ error: "Investigation not found" });

    const newLog = {
      action: "Lab replied to dispute",
      reason: reply,
      date: new Date().toISOString(),
      userId: req.user!.id,
      userName: `${req.user!.firstName} ${req.user!.lastName}`,
      userRole: req.user!.role,
    };
    const currentLogs = Array.isArray(currentInv.activityLogs) ? currentInv.activityLogs : [];
    const updatedLogs = [...currentLogs, newLog];

    const inv = await prisma.investigation.update({
      where: { id: currentInv.id },
      data: {
        activityLogs: updatedLogs,
        disputeReply: reply,
        isDisputed: false, // resolve dispute when replying, or we can keep it open. Let's resolve it.
      },
      include: {
        service: { select: { name: true } },
      }
    });

    if (currentInv.orderedById) {
      // Previously WS-only — an offline doctor would never learn the lab had
      // replied to their dispute at all.
      await notifyUser(
        currentInv.orderedById,
        NotificationType.SYSTEM_MESSAGE,
        "Dispute Reply",
        `Lab replied to dispute for ${inv.service.name}: ${reply}`,
        { investigationId: inv.id }
      );
    }

    return res.json(inv);
  }
);

// GET /api/investigations/drive-file/:fileId — streams a scan/attachment stored in
// Google Drive back to the browser. Stored image URLs are Drive viewer-page links
// (HTML, and Drive sends no CORS headers), so the frontend can't read the actual
// bytes from them directly — it fetches them here instead. Only files this app
// created are reachable (the Drive token uses the drive.file scope).
router.get("/drive-file/:fileId", async (req: AuthRequest, res: Response) => {
  const fileId = String(req.params.fileId);
  if (!/^[\w-]{10,}$/.test(fileId)) {
    return res.status(400).json({ error: "Invalid file id" });
  }
  try {
    const { buffer, mimeType } = await downloadFromDrive(fileId);
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.send(buffer);
  } catch (error: any) {
    return res.status(502).json({ error: error.message || "Failed to fetch file from storage" });
  }
});

// POST /api/investigations/:id/upload-image — Upload DICOM / Scan Image
// GET /api/investigations/:id/inline-image/:imageId — a scan image kept in the
// investigation_images table (see lib/inlineImages), as bytes.
router.get("/:id/inline-image/:imageId", async (req: AuthRequest, res: Response) => {
  try {
    const row = await prisma.investigationImage.findUnique({ where: { id: req.params.imageId as string } });
    if (!row || row.investigationId !== req.params.id) return res.status(404).json({ error: "Image not found" });
    const m = row.dataUri.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!m) return res.status(422).json({ error: "Stored image is not readable" });
    const buf = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]), "utf8");
    res.setHeader("Content-Type", row.mimeType || m[1] || "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=86400");
    return res.send(buf);
  } catch (err) {
    console.error("inline-image error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post(
  "/:id/upload-image",
  authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    // Zakatech EMR Cloud keeps radiology to a written report: no scan images are stored.
    if (cloudMode) return res.status(403).json({ error: "Scan image upload is not available on Zakatech EMR Cloud. Please enter a written report." });
    try {
      const { base64Data, mimeType, filename, caption } = req.body;
      if (!base64Data) {
        return res.status(400).json({ error: "base64Data is required" });
      }

      const invId = req.params.id as string;
      const inv = await prisma.investigation.findUnique({ where: { id: invId } });
      if (!inv) return res.status(404).json({ error: "Investigation not found" });

      const nameToUse = filename || `scan_${Date.now()}.${(mimeType || "").includes("dicom") || (filename || "").toLowerCase().endsWith(".dcm") ? "dcm" : "png"}`;
      
      let imageUrl = "";
      try {
        imageUrl = await uploadToDrive(base64Data, mimeType || "image/png", nameToUse, { private: true });
      } catch (e: any) {
        console.warn("Drive upload fallback to data URI:", e.message);
        imageUrl = base64Data.startsWith("data:") ? base64Data : `data:${mimeType || "image/png"};base64,${base64Data}`;
      }
      // Never keep the image inline in resultData (see lib/inlineImages).
      const stored = await externaliseImageUrl(invId, imageUrl, mimeType);
      imageUrl = stored.url;

      const isDicom = nameToUse.toLowerCase().endsWith(".dcm") || (mimeType || "").toLowerCase().includes("dicom");

      const existingData: any = inv.resultData || {};
      const existingImages = Array.isArray(existingData.images) ? existingData.images : [];
      
      const newImageItem = {
        id: `img_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        url: imageUrl,
        name: nameToUse,
        caption: caption || "",
        mimeType: mimeType || (isDicom ? "application/dicom" : "image/png"),
        isDicom,
        uploadedAt: new Date().toISOString(),
      };

      const updatedImages = [...existingImages, newImageItem];
      const updatedResultData = {
        ...existingData,
        images: updatedImages,
      };

      const updated = await prisma.investigation.update({
        where: { id: invId },
        data: {
          resultData: updatedResultData,
        },
      });

      return res.json({ ok: true, image: newImageItem, resultData: updated.resultData });
    } catch (error: any) {
      console.error("Error uploading radiology image:", error);
      return res.status(500).json({ error: error.message || "Failed to upload image" });
    }
  }
);

// DELETE /api/investigations/:id/image/:imageId — Delete image scan
router.delete(
  "/:id/image/:imageId",
  authorize(UserRole.RADIOLOGIST, UserRole.LAB_SCIENTIST, UserRole.LAB_TECHNICIAN, UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const { id, imageId } = req.params;
      const inv = await prisma.investigation.findUnique({ where: { id: id as string } });
      if (!inv) return res.status(404).json({ error: "Investigation not found" });

      const existingData: any = inv.resultData || {};
      const existingImages = Array.isArray(existingData.images) ? existingData.images : [];

      const removedImage = existingImages.find((img: any) => img.id === imageId);
      // The Voluson feed needs the real image data back, not the inline-image reference.
      if (removedImage && isInlineImageRef(removedImage.url)) removedImage.url = await resolveImageUrl(removedImage.url);
      const filteredImages = existingImages.filter((img: any) => img.id !== imageId);
      const updatedResultData = {
        ...existingData,
        images: filteredImages,
      };

      await prisma.investigation.update({
        where: { id: id as string },
        data: { resultData: updatedResultData },
      });

      // A scan that came in from the Voluson (ids are prefixed voluson_) goes back
      // on the live feed as unassigned, so it can be assigned to a patient again.
      if (removedImage && String(removedImage.id).startsWith("voluson_") && removedImage.url) {
        // The image is already removed; a failure to relist it shouldn't fail the delete.
        await restoreVolusonScanToFeed(removedImage).catch((err) =>
          console.error("[Voluson] Failed to put removed scan back on the feed:", err)
        );
      }

      return res.json({ ok: true, images: filteredImages });
    } catch (error: any) {
      return res.status(500).json({ error: error.message || "Failed to delete image" });
    }
  }
);

export default router;
