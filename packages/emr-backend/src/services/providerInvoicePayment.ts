// Posts a payment confirmed by an online provider (Moniepoint link/POS/transfer, Paystack TEST) against an
// invoice and runs every after-payment step a cashier payment runs: balance, visit, queues, admission.
// Moved unchanged from the Moniepoint webhook so both providers behave the same way.
import prisma from "../lib/prisma";
import { generateReceiptNumber } from "./numberService";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { recalculateInsuranceInvoice, broadcastClearedServicesForEncounter, creditInvoicePayment, advanceVisitAfterPayment } from "./invoiceService";

export async function postProviderInvoicePayment(invoiceId: string, amount: any, method: "PAYMENT_LINK"|"POS"|"BANK_TRANSFER", reference: string, notes: string, label: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { patient: true },
  });
  if (invoice) {
    const receiptNo = await generateReceiptNumber();

    await prisma.payment.create({
      data: {
        invoiceId: invoice.id,
        amount,
        method: method as any,
        receiptNo,
        reference,
        notes,
      },
    });

    if (invoice.paymentType === "INSURANCE") {
      await recalculateInsuranceInvoice(invoice.id);
    } else {
      await creditInvoicePayment(invoice.id, Number(amount));
    }

    // Fetch the fully updated invoice to check final balance
    const updatedInvoice = await prisma.invoice.findUnique({
      where: { id: invoice.id },
      include: { partPaymentRequest: true }
    });

    // Notify Cashier and Proprietor
    await notifyRoles(
      [UserRole.CASHIER, UserRole.PROPRIETOR, UserRole.ACCOUNTANT],
      NotificationType.GENERAL,
      "Payment Received",
      `Invoice ${updatedInvoice?.invoiceNo} received ₦${amount} via ${method}.`,
      { invoiceId: updatedInvoice?.id }
    );

    const isFullyPaid = updatedInvoice && Number(updatedInvoice.balanceDue) <= 0;
    const newPaidAmount = updatedInvoice ? Number(updatedInvoice.paidAmount) : 0;
    const approvedPartPayment = updatedInvoice?.partPaymentRequest?.status === "APPROVED" ? updatedInvoice.partPaymentRequest : null;
    const isPartPaymentFulfilled = approvedPartPayment && newPaidAmount >= Number(approvedPartPayment.amountNow);

    if (updatedInvoice && (isFullyPaid || isPartPaymentFulfilled)) {
      await advanceVisitAfterPayment(updatedInvoice.id);

      if (updatedInvoice.paymentType !== "INSURANCE") {
        await prisma.invoice.update({
          where: { id: updatedInvoice.id },
          data: { isClearedToQueue: true, hasUnclearedAddition: false }
        });
      }

      if (updatedInvoice.encounterId) {
        if (newPaidAmount > 0 || isFullyPaid || isPartPaymentFulfilled) {
          // Check if this payment completes/deposits an Admission fee
          const admission = await prisma.admission.findFirst({
            where: {
              encounterId: updatedInvoice.encounterId,
              status: "PENDING_PAYMENT",
            },
          });
          if (admission) {
            await prisma.admission.update({
              where: { id: admission.id },
              data: { status: "PENDING_BED_ASSIGNMENT" },
            });
            // Notify nurses
            await notifyRoles(
              [UserRole.NURSE],
              NotificationType.GENERAL,
              "New Admission Ready",
              `Patient ${invoice.patient.firstName} ${invoice.patient.lastName} has made an admission deposit and needs a bed assignment.`,
              { admissionId: admission.id }
            );
          }
        }

        if (updatedInvoice.paymentType !== "INSURANCE") {
          await broadcastClearedServicesForEncounter(updatedInvoice.encounterId);
        }
      } else if (isFullyPaid && updatedInvoice.notes) {
        // Handle OOP invoices created from HMO rejected items
        try {
          const noteData = JSON.parse(updatedInvoice.notes);
          if (noteData.source === "HMO_REJECTED" && noteData.sourceEncounterId) {
            console.log(`[${label}] OOP invoice ${updatedInvoice.id} from HMO rejection fully paid. Routing items to queues for encounter ${noteData.sourceEncounterId}`);
            await prisma.invoiceLine.updateMany({
              where: { invoiceId: updatedInvoice.id },
              data: { approvalStatus: "APPROVED" }
            });
            await broadcastClearedServicesForEncounter(noteData.sourceEncounterId, false);
          }
        } catch (e) {
          // notes is not JSON, ignore
        }
      }
    }
  }
  return invoice ? { invoiceId: invoice.id } : null;
}
