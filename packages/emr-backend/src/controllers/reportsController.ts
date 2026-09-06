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
router.get(
  "/staff-performance",
  authorize(UserRole.PROPRIETOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    const { from, to, role } = req.query as Record<string, string>;
    const range = dateRange(from, to);

    try {
      const [doctorCounts, nurseCounts, labCounts, pharmacistCounts, cashierCounts] = await Promise.all([
        prisma.encounter.groupBy({
          by: ["doctorId"],
          _count: true,
          where: { doctorId: { not: null }, status: { in: ["SUBMITTED", "LOCKED"] }, submittedAt: range },
        }),
        prisma.inpatientVitals.groupBy({
          by: ["recordedById"],
          _count: true,
          where: { recordedAt: range },
        }),
        prisma.investigation.groupBy({
          by: ["techId"],
          _count: true,
          where: { techId: { not: null }, status: "COMPLETED", resultedAt: range },
        }),
        prisma.dispense.groupBy({
          by: ["dispensedById"],
          _count: true,
          where: { dispensedById: { not: null }, dispensedAt: range },
        }),
        prisma.payment.groupBy({
          by: ["processedById"],
          _count: true,
          _sum: { amount: true },
          where: { processedById: { not: null }, paidAt: range },
        }),
      ]);

      // Each bucket's _count shape differs slightly by which fields were selected —
      // normalize to a single { userId, actionCount, amountCollected? } shape per bucket.
      const buckets: { userId: string; actionCount: number; amountCollected?: number }[] = [
        ...doctorCounts.map(c => ({ userId: c.doctorId as string, actionCount: c._count })),
        ...nurseCounts.map(c => ({ userId: c.recordedById as string, actionCount: c._count })),
        ...labCounts.map(c => ({ userId: c.techId as string, actionCount: c._count })),
        ...pharmacistCounts.map(c => ({ userId: c.dispensedById as string, actionCount: c._count })),
        ...cashierCounts.map(c => ({ userId: c.processedById as string, actionCount: c._count, amountCollected: Number(c._sum.amount || 0) })),
      ];

      const userIds = Array.from(new Set(buckets.map(b => b.userId)));
      const users = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, firstName: true, lastName: true, role: true },
      });
      const userById = new Map(users.map(u => [u.id, u]));

      let staff = buckets
        .map(b => {
          const u = userById.get(b.userId);
          if (!u) return null;
          return {
            userId: u.id,
            firstName: u.firstName,
            lastName: u.lastName,
            role: u.role,
            actionCount: b.actionCount,
            amountCollected: b.amountCollected,
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

      if (role) {
        staff = staff.filter(s => s.role === role);
      }
      staff.sort((a, b) => b.actionCount - a.actionCount);

      return res.json({ staff, period: { from: range.gte, to: range.lte } });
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
