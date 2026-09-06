import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

const router = Router();
router.use(authenticate);
router.use(authorize(UserRole.PROPRIETOR, UserRole.ACCOUNTANT, UserRole.ADMIN));

function dateRange(from?: string, to?: string) {
  const start = from ? new Date(from) : new Date(new Date().setDate(1));
  const end = to ? new Date(to) : new Date();
  end.setHours(23, 59, 59, 999);
  return { gte: start, lte: end };
}

// GET /api/reports/revenue
router.get("/revenue", async (req: AuthRequest, res: Response) => {
  const { from, to } = req.query as Record<string, string>;
  const range = dateRange(from, to);

  const [totalPaid, byMethod, byDay, outstanding, topDebtorsRaw, negativeFamilies, expenses, payroll] = await Promise.all([
    // Total collected
    prisma.payment.aggregate({ _sum: { amount: true }, where: { paidAt: range } }),

    // By payment method
    prisma.payment.groupBy({
      by: ["method"],
      _sum: { amount: true },
      where: { paidAt: range },
    }),

    // Revenue by day
    prisma.payment.groupBy({
      by: ["paidAt"],
      _sum: { amount: true },
      where: { paidAt: range },
      orderBy: { paidAt: "asc" },
    }),

    // Outstanding balances
    prisma.invoice.aggregate({
      _sum: { balanceDue: true },
      where: { status: { in: ["ISSUED", "PARTIAL"] } },
    }),

    // Top debtors using actual invoice balances
    prisma.invoice.groupBy({
      by: ["patientId"],
      _sum: { balanceDue: true },
      where: { status: { in: ["ISSUED", "PARTIAL"] } },
      orderBy: { _sum: { balanceDue: "desc" } },
      take: 10,
    }),

    // Negative family balances
    prisma.familyProfile.aggregate({
      _sum: { accountBalance: true },
      where: { accountBalance: { lt: 0 } }
    }),
    
    // Expenses (PAID)
    prisma.expense.aggregate({ _sum: { amount: true }, where: { date: range, status: "PAID" } }),
    
    // Payroll (PAID)
    prisma.payroll.aggregate({ _sum: { netPay: true }, where: { updatedAt: range, status: "PAID" } })
  ]);

  // Resolve patient details for top debtors
  const patientIds = topDebtorsRaw.map(d => d.patientId);
  const patientsData = await prisma.patient.findMany({
    where: { id: { in: patientIds } },
    select: { id: true, firstName: true, lastName: true, hospitalNumber: true }
  });

  const topPatients = topDebtorsRaw.map(ui => {
    const p = patientsData.find(pd => pd.id === ui.patientId);
    return {
      id: p?.id,
      firstName: p?.firstName,
      lastName: p?.lastName,
      hospitalNumber: p?.hospitalNumber,
      outstandingBalance: ui._sum.balanceDue || 0
    };
  });

  const totalFamilyDebt = Math.abs(Number(negativeFamilies._sum.accountBalance || 0));
  const totalOutstanding = Number(outstanding._sum.balanceDue || 0) + totalFamilyDebt;

  const totalExpenses = Number(expenses._sum.amount || 0);
  const totalPayroll = Number(payroll._sum.netPay || 0);
  const netProfit = Number(totalPaid._sum.amount || 0) - (totalExpenses + totalPayroll);

  return res.json({
    totalCollected: totalPaid._sum.amount || 0,
    totalExpenses,
    totalPayroll,
    netProfit,
    byMethod,
    byDay,
    totalOutstanding,
    topDebtors: topPatients,
    period: { from: range.gte, to: range.lte },
  });
});

// GET /api/reports/insurance
router.get("/insurance", async (req: AuthRequest, res: Response) => {
  const { from, to } = req.query as Record<string, string>;
  const range = dateRange(from, to);

  const claims = await prisma.insuranceClaim.findMany({
    where: { createdAt: range },
    include: {
      invoice: {
        include: { 
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true, insurancePolicyNo: true } },
          lines: true
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const summary = await prisma.insuranceClaim.groupBy({
    by: ["status"],
    _sum: { claimAmount: true },
    _count: true,
    where: { createdAt: range },
  });

  return res.json({ claims, summary });
});

// GET /api/reports/activity
router.get("/activity", async (req: AuthRequest, res: Response) => {
  const { from, to } = req.query as Record<string, string>;
  const range = dateRange(from, to);

  const [visits, encounters, admissions, discharges] = await Promise.all([
    prisma.visit.count({ where: { visitDate: range } }),
    prisma.encounter.count({ where: { createdAt: range } }),
    prisma.admission.count({ where: { admissionDate: range } }),
    prisma.admission.count({ where: { dischargeDate: range, status: "DISCHARGED" } }),
  ]);

  return res.json({ visits, encounters, admissions, discharges, period: { from: range.gte, to: range.lte } });
});

// GET /api/reports/analytics
router.get("/analytics", async (req: AuthRequest, res: Response) => {
  const { from, to } = req.query as Record<string, string>;
  const range = dateRange(from, to);

  try {
    // 1. Revenue Trends (group payments by day)
    const payments = await prisma.payment.findMany({
      where: { paidAt: range },
      select: { amount: true, paidAt: true, method: true }
    });

    const trendsMap: Record<string, number> = {};
    let totalCollected = 0;
    
    payments.forEach(p => {
      // Group by YYYY-MM-DD
      const day = new Date(p.paidAt).toISOString().split('T')[0];
      trendsMap[day] = (trendsMap[day] || 0) + Number(p.amount);
      totalCollected += Number(p.amount);
    });

    const revenueTrends = Object.entries(trendsMap)
      .map(([date, amount]) => ({ date, amount }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // 2. Income Source Split (from Invoices to capture Payment Type)
    const invoices = await prisma.invoice.findMany({
      where: { issuedAt: range, status: { in: ["PAID", "PARTIAL"] } },
      select: { paymentType: true, totalAmount: true }
    });

    const incomeSourceMap: Record<string, number> = {};
    invoices.forEach(inv => {
      const type = inv.paymentType.replace("_", " ");
      incomeSourceMap[type] = (incomeSourceMap[type] || 0) + Number(inv.totalAmount);
    });
    const incomeSource = Object.entries(incomeSourceMap).map(([name, value]) => ({ name, value }));

    // 3. Top Selling Drugs (Pharmacy Category)
    const pharmacyLines = await prisma.invoiceLine.groupBy({
      by: ["description"],
      _sum: { quantity: true, totalPrice: true },
      where: { drugItemId: { not: null }, invoice: { issuedAt: range } },
      orderBy: { _sum: { quantity: "desc" } },
      take: 10,
    });
    
    const topDrugs = pharmacyLines.map((l: any) => ({
      name: l.description,
      quantity: l._sum.quantity || 0,
      revenue: Number(l._sum.totalPrice || 0)
    }));

    // 4. Most Common Diagnoses (from Encounters)
    const encounters = await prisma.encounter.findMany({
      where: { createdAt: range },
      select: { differentialDiagnoses: true }
    });

    const diagnosisCount: Record<string, number> = {};
    encounters.forEach(enc => {
      if (enc.differentialDiagnoses && Array.isArray(enc.differentialDiagnoses)) {
        enc.differentialDiagnoses.forEach((diag: any) => {
          if (diag.name) {
            diagnosisCount[diag.name] = (diagnosisCount[diag.name] || 0) + 1;
          }
        });
      }
    });

    const topDiagnoses = Object.entries(diagnosisCount)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return res.json({
      revenueTrends,
      incomeSource,
      topDrugs,
      topDiagnoses,
      totalCollected,
      period: { from: range.gte, to: range.lte }
    });
  } catch (error: any) {
    console.error("[Analytics API] Error:", error.message);
    res.status(500).json({ error: "Failed to generate analytics" });
  }
});

// GET /api/reports/staff-performance
// Restricted beyond the file's default authorize() — Accountant can see the rest of
// /reports but not individual staff activity, so this stacks a stricter gate on top.
//
// Cadre-specific KPIs, not a generic action count: each cadre gets the metrics that
// actually describe its own work (see the approved plan). Several source fields
// (Prescription.doctorId, Visit.doctorId/nurseId) get set unconditionally to whoever
// called the creating endpoint regardless of their real role (e.g. a NURSE can create
// a Prescription with doctorId = her own id for a catalog-only IV consumable) — so
// every bucket below is filtered against each user's *actual* role via one shared
// User.findMany join, never trusted from the field name alone.
router.get(
  "/staff-performance",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { from, to } = req.query as Record<string, string>;
    const range = dateRange(from, to);

    try {
      const [
        encounterCounts,
        investigationsOrderedCounts,
        ultrasoundCounts,
        surgeriesDoneCounts,
        prescriptionLines,
        inpatientVitalsCounts,
        vitalSignsCounts,
        medAdminCounts,
        theaterCasesForNurses,
        labTestsCompletedCounts,
        labTestsDisputedCounts,
        dispenses,
        payments,
        patientsRegisteredCounts,
        patientsCheckedInCounts,
        clearedInvoices,
      ] = await Promise.all([
        prisma.encounter.groupBy({
          by: ["doctorId"],
          _count: true,
          where: { doctorId: { not: null }, status: { in: ["SUBMITTED", "LOCKED"] }, submittedAt: range },
        }),
        prisma.investigation.groupBy({
          by: ["orderedById"],
          _count: true,
          where: { orderedById: { not: null }, createdAt: range },
        }),
        prisma.investigation.groupBy({
          by: ["techId"],
          _count: true,
          where: { techId: { not: null }, status: "COMPLETED", resultedAt: range, service: { category: "ULTRASOUND" } },
        }),
        prisma.theaterCase.groupBy({
          by: ["surgeonId"],
          _count: true,
          where: { status: "COMPLETED", createdAt: range },
        }),
        prisma.prescriptionLine.findMany({
          where: { prescription: { createdAt: range } },
          select: {
            drugItemId: true,
            drugName: true,
            drugItem: { select: { genericName: true } },
            prescription: { select: { doctorId: true } },
          },
        }),
        prisma.inpatientVitals.groupBy({
          by: ["recordedById"],
          _count: true,
          where: { recordedAt: range },
        }),
        prisma.vitalSigns.groupBy({
          by: ["recordedById"],
          _count: true,
          where: { recordedAt: range },
        }),
        prisma.medicationAdministration.groupBy({
          by: ["administeredById"],
          _count: true,
          where: { status: "GIVEN", administeredAt: range },
        }),
        prisma.theaterCase.findMany({
          where: { status: "COMPLETED", createdAt: range },
          select: { scrubNurseId: true, circulatingNurseId: true },
        }),
        prisma.investigation.groupBy({
          by: ["techId"],
          _count: true,
          where: { techId: { not: null }, status: "COMPLETED", resultedAt: range, service: { category: { in: ["LABORATORY", "INVESTIGATION"] } } },
        }),
        prisma.investigation.groupBy({
          by: ["techId"],
          _count: true,
          where: { techId: { not: null }, isDisputed: true, resultedAt: range, service: { category: { in: ["LABORATORY", "INVESTIGATION"] } } },
        }),
        prisma.dispense.findMany({
          where: { dispensedById: { not: null }, dispensedAt: range },
          select: {
            dispensedById: true,
            quantity: true,
            prescriptionLine: { select: { drugItemId: true, drugName: true, drugItem: { select: { genericName: true } } } },
          },
        }),
        prisma.payment.findMany({
          where: { processedById: { not: null }, paidAt: range },
          select: { processedById: true, invoiceId: true },
        }),
        prisma.patient.groupBy({
          by: ["registeredById"],
          _count: true,
          where: { registeredById: { not: null }, createdAt: range },
        }),
        prisma.visit.groupBy({
          by: ["checkedInById"],
          _count: true,
          where: { checkedInById: { not: null }, visitDate: range },
        }),
        prisma.invoice.findMany({
          where: { clearedById: { not: null }, clearedAt: range, paymentType: { in: ["INSURANCE", "CORPORATE_DEFERRED"] } },
          select: {
            clearedById: true,
            paymentType: true,
            patient: { select: { hmoCompany: { select: { name: true } }, corporateOrganization: { select: { name: true } } } },
          },
        }),
      ]);

      // drug key used across both doctors' and pharmacists' breakdowns — group by
      // catalog id when the line is tied to one, otherwise fall back to a normalized
      // free-text drug name (doctors can prescribe free-text-only lines).
      const drugKey = (l: { drugItemId: string | null; drugName: string }) => l.drugItemId || l.drugName.trim().toLowerCase();
      const drugLabel = (l: { drugName: string; drugItem: { genericName: string } | null }) => l.drugItem?.genericName || l.drugName;

      // ---- Doctors ----
      const encounterMap = new Map(encounterCounts.map(c => [c.doctorId as string, c._count]));
      const investigationsOrderedMap = new Map(investigationsOrderedCounts.map(c => [c.orderedById as string, c._count]));
      const ultrasoundMap = new Map(ultrasoundCounts.map(c => [c.techId as string, c._count]));
      const surgeriesDoneMap = new Map(surgeriesDoneCounts.map(c => [c.surgeonId as string, c._count]));

      const doctorPrescriptions = new Map<string, { total: number; drugs: Map<string, { label: string; count: number }> }>();
      for (const line of prescriptionLines) {
        const doctorId = line.prescription.doctorId;
        if (!doctorId) continue;
        if (!doctorPrescriptions.has(doctorId)) doctorPrescriptions.set(doctorId, { total: 0, drugs: new Map() });
        const entry = doctorPrescriptions.get(doctorId)!;
        entry.total += 1;
        const key = drugKey(line);
        const label = drugLabel(line);
        const drugEntry = entry.drugs.get(key) || { label, count: 0 };
        drugEntry.count += 1;
        entry.drugs.set(key, drugEntry);
      }

      const doctorIds = new Set<string>([
        ...encounterMap.keys(),
        ...investigationsOrderedMap.keys(),
        ...ultrasoundMap.keys(),
        ...surgeriesDoneMap.keys(),
        ...doctorPrescriptions.keys(),
      ]);

      // ---- Nurses ----
      const vitalsMap = new Map<string, number>();
      for (const c of inpatientVitalsCounts) vitalsMap.set(c.recordedById as string, (vitalsMap.get(c.recordedById as string) || 0) + c._count);
      for (const c of vitalSignsCounts) vitalsMap.set(c.recordedById as string, (vitalsMap.get(c.recordedById as string) || 0) + c._count);
      const medAdminMap = new Map(medAdminCounts.map(c => [c.administeredById as string, c._count]));
      const surgeriesInvolvedMap = new Map<string, number>();
      for (const tc of theaterCasesForNurses) {
        if (tc.scrubNurseId) surgeriesInvolvedMap.set(tc.scrubNurseId, (surgeriesInvolvedMap.get(tc.scrubNurseId) || 0) + 1);
        if (tc.circulatingNurseId) surgeriesInvolvedMap.set(tc.circulatingNurseId, (surgeriesInvolvedMap.get(tc.circulatingNurseId) || 0) + 1);
      }
      const nurseIds = new Set<string>([...vitalsMap.keys(), ...medAdminMap.keys(), ...surgeriesInvolvedMap.keys()]);

      // ---- Lab Scientists / Technicians ----
      const testsCompletedMap = new Map(labTestsCompletedCounts.map(c => [c.techId as string, c._count]));
      const testsDisputedMap = new Map(labTestsDisputedCounts.map(c => [c.techId as string, c._count]));
      const labIds = new Set<string>([...testsCompletedMap.keys(), ...testsDisputedMap.keys()]);

      // ---- Pharmacists ----
      const pharmacistDispenses = new Map<string, { total: number; drugs: Map<string, { label: string; count: number }> }>();
      for (const d of dispenses) {
        const userId = d.dispensedById;
        if (!userId) continue;
        if (!pharmacistDispenses.has(userId)) pharmacistDispenses.set(userId, { total: 0, drugs: new Map() });
        const entry = pharmacistDispenses.get(userId)!;
        entry.total += 1;
        const key = drugKey(d.prescriptionLine);
        const label = drugLabel(d.prescriptionLine);
        const drugEntry = entry.drugs.get(key) || { label, count: 0 };
        drugEntry.count += d.quantity;
        entry.drugs.set(key, drugEntry);
      }
      const pharmacistIds = new Set(pharmacistDispenses.keys());

      // ---- Cashiers ---- (distinct invoiceId per cashier — one invoice can get several partial payments)
      const cashierInvoiceSets = new Map<string, Set<string>>();
      for (const p of payments) {
        const userId = p.processedById;
        if (!userId) continue;
        if (!cashierInvoiceSets.has(userId)) cashierInvoiceSets.set(userId, new Set());
        cashierInvoiceSets.get(userId)!.add(p.invoiceId);
      }
      const cashierIds = new Set(cashierInvoiceSets.keys());

      // ---- Records Clerks ----
      const patientsRegisteredMap = new Map(patientsRegisteredCounts.map(c => [c.registeredById as string, c._count]));
      const patientsCheckedInMap = new Map(patientsCheckedInCounts.map(c => [c.checkedInById as string, c._count]));
      const clerkClearances = new Map<string, { hmo: number; corporate: number; breakdown: Map<string, number> }>();
      for (const inv of clearedInvoices) {
        const userId = inv.clearedById as string;
        if (!clerkClearances.has(userId)) clerkClearances.set(userId, { hmo: 0, corporate: 0, breakdown: new Map() });
        const entry = clerkClearances.get(userId)!;
        if (inv.paymentType === "INSURANCE") entry.hmo += 1;
        else entry.corporate += 1;
        const orgName = inv.patient.hmoCompany?.name || inv.patient.corporateOrganization?.name || "Unknown";
        entry.breakdown.set(orgName, (entry.breakdown.get(orgName) || 0) + 1);
      }
      const clerkIds = new Set<string>([...patientsRegisteredMap.keys(), ...patientsCheckedInMap.keys(), ...clerkClearances.keys()]);

      // ---- Resolve real roles for every id referenced across every cadre ----
      const allIds = Array.from(new Set([...doctorIds, ...nurseIds, ...labIds, ...pharmacistIds, ...cashierIds, ...clerkIds]));
      const users = await prisma.user.findMany({
        where: { id: { in: allIds } },
        select: { id: true, firstName: true, lastName: true, role: true },
      });
      const userById = new Map(users.map(u => [u.id, u]));
      const name = (id: string) => {
        const u = userById.get(id);
        return u ? `${u.firstName} ${u.lastName}` : "Unknown";
      };
      const drugBreakdownArray = (m: Map<string, { label: string; count: number }>) =>
        Array.from(m.values()).sort((a, b) => b.count - a.count).map(d => ({ drug: d.label, count: d.count }));

      const doctors = Array.from(doctorIds)
        .filter(id => userById.get(id)?.role === "DOCTOR")
        .map(id => ({
          userId: id,
          name: name(id),
          encountersSubmitted: encounterMap.get(id) || 0,
          investigationsOrdered: investigationsOrderedMap.get(id) || 0,
          ultrasoundScansDone: ultrasoundMap.get(id) || 0,
          surgeriesDone: surgeriesDoneMap.get(id) || 0,
          prescriptionsTotal: doctorPrescriptions.get(id)?.total || 0,
          drugBreakdown: drugBreakdownArray(doctorPrescriptions.get(id)?.drugs || new Map()),
        }))
        .sort((a, b) => b.encountersSubmitted - a.encountersSubmitted);

      const nurses = Array.from(nurseIds)
        .filter(id => userById.get(id)?.role === "NURSE")
        .map(id => ({
          userId: id,
          name: name(id),
          vitalsRecorded: vitalsMap.get(id) || 0,
          drugsAdministered: medAdminMap.get(id) || 0,
          surgeriesInvolvedIn: surgeriesInvolvedMap.get(id) || 0,
        }))
        .sort((a, b) => b.vitalsRecorded - a.vitalsRecorded);

      const labStaff = Array.from(labIds)
        .filter(id => userById.get(id)?.role === "LAB_SCIENTIST" || userById.get(id)?.role === "LAB_TECHNICIAN")
        .map(id => ({
          userId: id,
          name: name(id),
          role: userById.get(id)!.role,
          testsCompleted: testsCompletedMap.get(id) || 0,
          testsDisputed: testsDisputedMap.get(id) || 0,
        }))
        .sort((a, b) => b.testsCompleted - a.testsCompleted);

      const pharmacists = Array.from(pharmacistIds)
        .filter(id => userById.get(id)?.role === "PHARMACIST")
        .map(id => ({
          userId: id,
          name: name(id),
          dispensesTotal: pharmacistDispenses.get(id)?.total || 0,
          drugBreakdown: drugBreakdownArray(pharmacistDispenses.get(id)?.drugs || new Map()),
        }))
        .sort((a, b) => b.dispensesTotal - a.dispensesTotal);

      const cashiers = Array.from(cashierIds)
        .filter(id => userById.get(id)?.role === "CASHIER")
        .map(id => ({
          userId: id,
          name: name(id),
          invoicesProcessed: cashierInvoiceSets.get(id)?.size || 0,
        }))
        .sort((a, b) => b.invoicesProcessed - a.invoicesProcessed);

      const recordsClerks = Array.from(clerkIds)
        .filter(id => userById.get(id)?.role === "RECEPTIONIST")
        .map(id => {
          const clearances = clerkClearances.get(id);
          return {
            userId: id,
            name: name(id),
            patientsRegistered: patientsRegisteredMap.get(id) || 0,
            patientsCheckedIn: patientsCheckedInMap.get(id) || 0,
            hmoClearances: clearances?.hmo || 0,
            corporateClearances: clearances?.corporate || 0,
            clearanceBreakdown: Array.from(clearances?.breakdown || new Map()).map(([org, count]) => ({ org, count })).sort((a, b) => b.count - a.count),
          };
        })
        .sort((a, b) => b.patientsRegistered - a.patientsRegistered);

      return res.json({
        doctors,
        nurses,
        labStaff,
        pharmacists,
        cashiers,
        recordsClerks,
        period: { from: range.gte, to: range.lte },
      });
    } catch (error: any) {
      console.error("[Staff Performance API] Error:", error.message);
      return res.status(500).json({ error: "Failed to generate staff performance report" });
    }
  }
);

// GET /api/reports/service-analytics
router.get(
  "/service-analytics",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { from, to, category } = req.query as Record<string, string>;
    const range = dateRange(from, to);

    try {
      const lines = await prisma.invoiceLine.groupBy({
        by: ["serviceId"],
        _sum: { quantity: true, totalPrice: true },
        _count: true,
        where: { serviceId: { not: null }, invoice: { issuedAt: range } },
        orderBy: { _sum: { totalPrice: "desc" } },
      });

      const serviceIds = lines.map(l => l.serviceId as string);
      const servicesWhere: any = { id: { in: serviceIds } };
      if (category) servicesWhere.category = category;

      const serviceRows = await prisma.service.findMany({
        where: servicesWhere,
        select: { id: true, name: true, category: true, price: true, isActive: true },
      });
      const serviceById = new Map(serviceRows.map(s => [s.id, s]));

      const services = lines
        .map(l => {
          const s = serviceById.get(l.serviceId as string);
          if (!s) return null; // filtered out by category, or service since deleted
          return {
            serviceId: s.id,
            name: s.name,
            category: s.category,
            price: Number(s.price),
            isActive: s.isActive,
            ordersCount: l._count,
            totalQuantity: l._sum.quantity || 0,
            totalRevenue: Number(l._sum.totalPrice || 0),
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      return res.json({ services, period: { from: range.gte, to: range.lte } });
    } catch (error: any) {
      console.error("[Service Analytics API] Error:", error.message);
      return res.status(500).json({ error: "Failed to generate service analytics" });
    }
  }
);

export default router;
