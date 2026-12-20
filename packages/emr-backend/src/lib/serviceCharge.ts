import prisma from "./prisma";
import { statusAfterCharge } from "./invoiceStatus";

/**
 * Adds a service charge to the patient's admission invoice, or else to today's visit
 * invoice — the same totals and cashier flag as blood-transfusion and ward-round
 * charges. Used by clinic modules (dialysis sessions, ENT procedures) whose work
 * isn't tied to one encounter. Returns a note for the screen when nothing is billed.
 */
export async function addServiceCharge(
  patientId: string,
  admissionId: string | null,
  serviceId: string,
  categories: readonly string[],
): Promise<{ invoiceLineId: string | null; note: string }> {
  const service = await prisma.service.findFirst({ where: { id: serviceId, isActive: true, category: { in: [...categories] as any } } });
  if (!service) return { invoiceLineId: null, note: "Not billed: service not found" };
  let invoice = null;
  if (admissionId) {
    const a = await prisma.admission.findUnique({ where: { id: admissionId }, select: { encounterId: true } });
    if (a?.encounterId) invoice = await prisma.invoice.findUnique({ where: { encounterId: a.encounterId } });
  }
  if (!invoice) {
    const today = new Date(new Date().toDateString());
    invoice = await prisma.invoice.findFirst({ where: { patientId, encounterId: { not: null }, createdAt: { gte: today }, status: { not: "WAIVED" } }, orderBy: { createdAt: "desc" } });
  }
  if (!invoice) return { invoiceLineId: null, note: "Not billed: no admission or visit today — bill at the cashier" };
  const price = Number(service.price);
  const line = await prisma.invoiceLine.create({
    data: { invoiceId: invoice.id, serviceId: service.id, description: service.name, quantity: 1, unitPrice: service.price, totalPrice: price },
  });
  if (invoice.paymentType === "INSURANCE") {
    const { recalculateInsuranceInvoice } = await import("../services/invoiceService");
    await recalculateInsuranceInvoice(invoice.id);
  } else {
    const total = Number(invoice.totalAmount) + price;
    const net = Math.max(0, total - Number(invoice.discount));
    const balance = Math.max(0, net - Number(invoice.paidAmount));
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: {
        totalAmount: total, netAmount: net, balanceDue: balance,
        status: statusAfterCharge(balance, Number(invoice.paidAmount), invoice.status),
        hasUnclearedAddition: (invoice.isClearedToQueue || invoice.isClearedForInpatient) && balance > 0 && invoice.paymentType !== "FAMILY_DEFERRED",
      },
    });
  }
  return { invoiceLineId: line.id, note: `Billed ${service.name} to ${invoice.invoiceNo}` };
}
