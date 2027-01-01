// Posts a payment confirmed by an online provider (Moniepoint link/POS/transfer, Paystack TEST) against an
// invoice and runs every after-payment step a cashier payment runs: balance, visit, queues, admission.
// Moved unchanged from the Moniepoint webhook so both providers behave the same way.
import prisma from "../lib/prisma";
import { Prisma } from "@prisma/client";
import { generateReceiptNumber } from "./numberService";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { recalculateInsuranceInvoice, broadcastClearedServicesForEncounter, advanceVisitAfterPayment } from "./invoiceService";

type Method = "PAYMENT_LINK" | "POS" | "BANK_TRANSFER";

/**
 * Inside the caller's transaction: lock the invoice, create the receipt and credit the bill from the
 * locked figures (never from a value read earlier). Returns the payment and the bill after the credit.
 */
export async function creditInvoiceInTx(tx: Prisma.TransactionClient, invoiceId: string, amountKobo: number, method: Method, reference: string, notes: string) {
  const [inv] = await tx.$queryRaw<{ id: string; netAmount: string; paidAmount: string; status: string }[]>`
    SELECT id, "netAmount"::text, "paidAmount"::text, status::text FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
  if (!inv) throw new Error("Invoice not found");
  const receiptNo = await generateReceiptNumber();
  const amount = new Prisma.Decimal(amountKobo).div(100);
  const payment = await tx.payment.create({ data: { invoiceId, amount, method: method as any, receiptNo, reference, notes } });
  const paidK = Math.round(Number(inv.paidAmount) * 100) + amountKobo;
  const netK = Math.round(Number(inv.netAmount) * 100);
  const balK = Math.max(0, netK - paidK);
  const invoice = await tx.invoice.update({ where: { id: invoiceId }, data: {
    paidAmount: new Prisma.Decimal(paidK).div(100), balanceDue: new Prisma.Decimal(balK).div(100),
    status: balK <= 0 ? "PAID" : paidK > 0 ? "PARTIAL" : (inv.status as any), paidAt: balK <= 0 ? new Date() : null,
  } });
  return { payment, invoice };
}

/**
 * After the money is committed: notifications, visit and queue progress, admission release. Every step
 * checks current state first, so running it again (a retry) does not advance anything twice.
 */
export async function runPaymentFollowUp(invoiceId: string, amount: any, method: string, label: string) {
  await paymentReceivedNotice(invoiceId, amount, method);
  await runPaymentClinical(invoiceId, label);
}

/** "Payment Received" for cashiers, accountants and the proprietor. */
export async function paymentReceivedNotice(invoiceId: string, amount: any, method: string) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, invoiceNo: true } });
  await notifyRoles([UserRole.CASHIER, UserRole.PROPRIETOR, UserRole.ACCOUNTANT], NotificationType.GENERAL, "Payment Received",
    `Invoice ${inv?.invoiceNo} received ₦${amount} via ${method}.`, { invoiceId: inv?.id });
}

/**
 * Visit, queue, admission and HMO-rejection steps after a payment. Each step acts only if the current state
 * still needs it (visit still WAITING_PAYMENT, admission still PENDING_PAYMENT, ...), so a retry after an
 * interruption finishes what is left and repeats nothing that changes data.
 */
export async function runPaymentClinical(invoiceId: string, label: string) {
  const patient = (await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { patient: { select: { firstName: true, lastName: true } } } }))?.patient;
    const updatedInvoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { partPaymentRequest: true }
    });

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
              `Patient ${patient?.firstName ?? ""} ${patient?.lastName ?? ""} has made an admission deposit and needs a bed assignment.`,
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

/** Moniepoint webhook: post a confirmed payment atomically, then run the follow-up. */
export async function postProviderInvoicePayment(invoiceId: string, amount: any, method: Method, reference: string, notes: string, label: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, paymentType: true } });
  if (!invoice) return null;
  if (invoice.paymentType === "INSURANCE") {
    const receiptNo = await generateReceiptNumber();
    await prisma.payment.create({ data: { invoiceId, amount, method: method as any, receiptNo, reference, notes } });
    await recalculateInsuranceInvoice(invoiceId);
  } else {
    await prisma.$transaction(tx => creditInvoiceInTx(tx, invoiceId, Math.round(Number(amount) * 100), method, reference, notes));
  }
  await runPaymentFollowUp(invoiceId, amount, method, label);
  return { invoiceId };
}
