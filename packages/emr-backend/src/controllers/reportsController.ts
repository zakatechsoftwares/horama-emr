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

export default router;
