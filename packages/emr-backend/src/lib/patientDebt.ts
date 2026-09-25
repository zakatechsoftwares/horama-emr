import prisma from "./prisma";

export interface PatientDebt {
  amount: number;
  invoiceCount: number;
  since: Date;
}

/**
 * A patient "owes the hospital" when an OUT_OF_POCKET invoice still has a balance and
 * the patient is past the normal pay-at-the-cashier moment for it: either it was raised
 * on an earlier day, or services were already released on it (cleared to queue/inpatient
 * via a part-payment approval) without it being settled. A same-day invoice that is
 * simply waiting for the cashier is deliberately not counted — that patient is mid-visit,
 * not a debtor. Keyed on the invoice's paymentType, not the patient's current one, so a
 * patient later moved to another payment type (or HMO-rejected lines re-billed OOP)
 * still shows what they owe.
 */
function debtWhere(patientIds?: string[]) {
  const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));
  return {
    ...(patientIds ? { patientId: { in: patientIds } } : {}),
    paymentType: "OUT_OF_POCKET" as const,
    status: { in: ["ISSUED", "PARTIAL"] as any },
    balanceDue: { gt: 0 },
    OR: [{ createdAt: { lt: startOfToday } }, { isClearedToQueue: true }, { isClearedForInpatient: true }],
  };
}

export async function getPatientDebts(patientIds?: string[]): Promise<Record<string, PatientDebt>> {
  const groups = await prisma.invoice.groupBy({
    by: ["patientId"],
    where: debtWhere(patientIds),
    _sum: { balanceDue: true },
    _count: { _all: true },
    _min: { createdAt: true },
  });

  const debts: Record<string, PatientDebt> = {};
  for (const g of groups) {
    debts[g.patientId] = {
      amount: Number(g._sum.balanceDue ?? 0),
      invoiceCount: g._count._all,
      since: g._min.createdAt as Date,
    };
  }
  return debts;
}
