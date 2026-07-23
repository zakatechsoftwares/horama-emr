import prisma from "../lib/prisma";
import { generateInvoiceNumber } from "./numberService";
import { wsManager } from "../lib/wsManager";
import { NotificationType, UserRole } from "@emr/shared";

/**
 * Checks whether a patient was charged a consultation fee in the last 72 hours.
 */
export async function hasBeenChargedConsultationRecently(patientId: string): Promise<boolean> {
  const seventyTwoHoursAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);

  const recentConsultationLine = await prisma.invoiceLine.findFirst({
    where: {
      invoice: {
        patientId,
        createdAt: { gte: seventyTwoHoursAgo },
        status: { not: "WAIVED" },
      },
      OR: [
        { service: { category: "CONSULTATION" } },
        { description: { contains: "Consultation", mode: "insensitive" } },
      ],
    },
  });

  return !!recentConsultationLine;
}

/**
 * Auto-generates an invoice from a submitted encounter.
 * Pulls prices from the Service table for investigations,
 * drug prices from InvoiceLines already created by prescription.
 */
export async function generateInvoiceForEncounter(encounterId: string): Promise<void> {
  const encounter = await prisma.encounter.findUniqueOrThrow({
    where: { id: encounterId },
    include: {
      patient: true,
      investigations: { include: { service: true } },
      prescriptions: {
        include: {
          lines: { include: { drugItem: true } },
        },
      },
    },
  });

  // Check if invoice already exists
  const existing = await prisma.invoice.findUnique({ where: { encounterId } });
  if (existing) return;

  const lines: {
    serviceId?: string;
    drugItemId?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }[] = [];

  // ── Consultation fee ───────────────────────────────────────────────────────
  let consultService = null;
  if (encounter.consultationType) {
    // 1. Try by ID
    consultService = await prisma.service.findFirst({
      where: { id: encounter.consultationType, category: "CONSULTATION" }
    });
    // 2. Try by code
    if (!consultService) {
      consultService = await prisma.service.findFirst({
        where: { code: encounter.consultationType, category: "CONSULTATION" }
      });
    }
    // 3. Try by exact name or name contains (backwards compatibility)
    if (!consultService) {
      consultService = await prisma.service.findFirst({
        where: { name: { contains: encounter.consultationType, mode: "insensitive" }, category: "CONSULTATION" }
      });
    }
  }

  // Fallback to default check if not found
  if (!consultService && encounter.type !== "DIRECT_LAB") {
    const consultCode =
      encounter.type === "EMERGENCY"
        ? "CONS-EMR"
        : encounter.consultationType?.toLowerCase().includes("follow")
        ? "CONS-FUP"
        : "CONS-NEW";
    consultService = await prisma.service.findUnique({ where: { code: consultCode } });
  }

  if (consultService) {
    const isRecentlyCharged = await hasBeenChargedConsultationRecently(encounter.patientId);
    if (!isRecentlyCharged) {
      lines.push({
        serviceId: consultService.id,
        description: consultService.name,
        quantity: 1,
        unitPrice: Number(consultService.price),
        totalPrice: Number(consultService.price),
      });
    }
  }

  // ── Investigations ─────────────────────────────────────────────────────────
  for (const inv of encounter.investigations) {
    lines.push({
      serviceId: inv.service.id,
      description: inv.service.name,
      quantity: 1,
      unitPrice: Number(inv.service.price),
      totalPrice: Number(inv.service.price),
    });
  }

  // ── Procedures ─────────────────────────────────────────────────────────────
  if (encounter.procedures) {
    const selectedProcedures = encounter.procedures as Array<{ serviceId: string }>;
    for (const proc of selectedProcedures) {
      if (proc?.serviceId) {
        const svc = await prisma.service.findUnique({ where: { id: proc.serviceId } });
        if (svc) {
          lines.push({
            serviceId: svc.id,
            description: svc.name,
            quantity: 1,
            unitPrice: Number(svc.price),
            totalPrice: Number(svc.price),
          });
        }
      }
    }
  }

  // ── Admission (Ward name) ──────────────────────────────────────────────────
  const admission = await prisma.admission.findFirst({
    where: { encounterId, status: "PENDING_PAYMENT" },
    include: { ward: { include: { service: true } } }
  });
  if (admission && admission.ward) {
    let wardService = admission.ward.service;
    if (!wardService && admission.ward.serviceId) {
      wardService = await prisma.service.findUnique({ where: { id: admission.ward.serviceId } });
    }
    if (!wardService) {
      wardService = await prisma.service.findFirst({
        where: { name: { contains: admission.ward.name, mode: "insensitive" }, category: "WARD" }
      });
    }
    if (wardService) {
      lines.push({
        serviceId: wardService.id,
        description: `Admission Fee - ${admission.ward.name}`,
        quantity: 1,
        unitPrice: Number(wardService.price),
        totalPrice: Number(wardService.price)
      });
    }
  }

  // ── Drugs (from prescription lines) ───────────────────────────────────────
  for (const prescription of encounter.prescriptions) {
    for (const line of prescription.lines) {
      let unitPrice = 0;
      let billedQuantity = line.quantity;

      if (line.drugItemId) {
        const drug = await prisma.drugItem.findUnique({ where: { id: line.drugItemId } });
        if (drug && drug.sellingPrice) {
          unitPrice = Number(drug.sellingPrice);
          
          // Parse dose string to extract unit
          let doseUnit = "";
          if (line.dose) {
            const match = line.dose.match(/[\d.]+\s*(.*)/);
            if (match) doseUnit = match[1].toLowerCase().trim();
          }

          // Parse strength string to extract value and unit
          let strengthValue = 1;
          let strengthUnit = "";
          if (drug.strength) {
            const match = drug.strength.match(/^([\d.]+)\s*(.*)/);
            if (match) {
              strengthValue = parseFloat(match[1]) || 1;
              strengthUnit = match[2].toLowerCase().trim();
            }
          }

          // Check if dose unit matches the numerator of the strength unit
          const strengthNumerator = strengthUnit.split('/')[0].trim();
          let baseUnitsRequired = line.quantity;
          
          if (doseUnit && strengthNumerator && doseUnit === strengthNumerator) {
             baseUnitsRequired = line.quantity / strengthValue;
          }

          if (drug.conversionFactor && drug.conversionFactor > 0) {
            billedQuantity = Math.ceil(baseUnitsRequired / drug.conversionFactor);
          } else {
            billedQuantity = Math.ceil(baseUnitsRequired);
          }
        }
      }
      lines.push({
        drugItemId: line.drugItemId ?? undefined,
        description: `${line.drugName} ${line.dose} (${line.frequency} for ${line.duration}) x${line.quantity}`,
        quantity: billedQuantity,
        unitPrice: unitPrice,
        totalPrice: unitPrice * billedQuantity,
      });
    }
  }

  const totalAmount = lines.reduce((sum, l) => sum + l.totalPrice, 0);
  const invoiceNo = await generateInvoiceNumber();

  const activeAdmission = await prisma.admission.findFirst({
    where: { patientId: encounter.patientId, status: "ACTIVE" }
  });
  const isAdmitted = encounter.type === "INPATIENT" || encounter.admissionId || !!activeAdmission;

  const invoice = await prisma.invoice.create({
    data: {
      invoiceNo,
      patientId: encounter.patientId,
      encounterId,
      paymentType: encounter.patient.paymentType,
      totalAmount,
      netAmount: totalAmount,
      balanceDue: totalAmount,
      status: "ISSUED",
      issuedAt: new Date(),
      isClearedForInpatient: !!isAdmitted,
      lines: {
        create: lines,
      },
    },
  });

  // Broadcast to appropriate roles based on payment type
  const targetRoles = encounter.patient.paymentType === "INSURANCE" 
    ? [UserRole.RECEPTIONIST, UserRole.ACCOUNTANT] 
    : [UserRole.CASHIER, UserRole.ACCOUNTANT];

  wsManager.broadcast(
    NotificationType.INVOICE_GENERATED,
    {
      invoiceId: invoice.id,
      invoiceNo: invoice.invoiceNo,
      patientName: `${encounter.patient.firstName} ${encounter.patient.lastName}`,
      amount: totalAmount,
    },
    targetRoles
  );

  // If totalAmount is 0 (free encounter), instantly update admission
  if (totalAmount === 0) {
    const admission = await prisma.admission.findFirst({
      where: { encounterId, status: "PENDING_PAYMENT" },
      include: { patient: true }
    });
    if (admission) {
      await prisma.admission.update({
        where: { id: admission.id },
        data: { status: "PENDING_BED_ASSIGNMENT" }
      });
      wsManager.broadcast(
        NotificationType.GENERAL,
        {
          title: "New Admission Ready",
          message: `Patient ${admission.patient.firstName} ${admission.patient.lastName} has a cleared admission fee and needs a bed assignment.`,
          admissionId: admission.id,
        },
        [UserRole.NURSE]
      );
    }
    await broadcastClearedServicesForEncounter(encounterId);
  }
}

/**
 * Broadcasts WebSocket notifications for prescriptions and investigations
 * ONLY when an invoice is fully cleared.
 */
export async function broadcastClearedServicesForEncounter(encounterId: string, forceClearInvoice: boolean = true): Promise<void> {
  const enc = await prisma.encounter.findUnique({
    where: { id: encounterId },
    include: {
      patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
      prescriptions: { include: { lines: true } },
      investigations: true,
      invoice: true
    }
  });
  if (!enc) return;

  if (enc.invoice && forceClearInvoice) {
    await prisma.invoice.update({
      where: { id: enc.invoice.id },
      data: { isClearedToQueue: true }
    });
  }

  for (const prescription of enc.prescriptions) {
    if (prescription.lines.length > 0) {
      wsManager.broadcast(
        NotificationType.PRESCRIPTION_READY,
        {
          prescriptionId: prescription.id,
          patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
          hospitalNumber: enc.patient.hospitalNumber,
          drugCount: prescription.lines.length,
        },
        [UserRole.PHARMACIST]
      );
    }
  }

  if (enc.investigations.length > 0) {
    wsManager.broadcast(
      NotificationType.INVESTIGATION_ORDERED,
      {
        investigations: enc.investigations,
        patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
        hospitalNumber: enc.patient.hospitalNumber,
        count: enc.investigations.length,
      },
      [UserRole.LAB_TECHNICIAN, UserRole.LAB_SCIENTIST, UserRole.RADIOLOGIST]
    );
  }
}

/**
 * Recalculates the totals, balance due, and status of an insurance invoice
 * based on the authorization status of its lines.
 */
export async function recalculateInsuranceInvoice(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      lines: {
        include: {
          hmoAuthorization: true
        }
      },
      payments: true
    }
  });

  if (invoice.paymentType !== "INSURANCE") {
    return;
  }

  // Calculate totals
  const totalAmount = Number(invoice.totalAmount);
  const discount = Number(invoice.discount);
  const netAmount = Math.max(0, totalAmount - discount);

  // Denied or unrequested lines must be paid out of pocket.
  // Lines that have NO authorization requested (hmoAuthorization is null) are considered out-of-pocket (denied coverage).
  const deniedTotal = invoice.lines
    .filter(l => !l.hmoAuthorization || l.hmoAuthorization.status === "DENIED")
    .reduce((sum, l) => sum + Number(l.totalPrice), 0);

  // Authorized lines (HMO status is AUTHORIZED) are covered by the HMO.
  const authorizedTotal = invoice.lines
    .filter(l => l.hmoAuthorization?.status === "AUTHORIZED")
    .reduce((sum, l) => sum + Number(l.totalPrice), 0);

  // Check if there are any lines awaiting decision
  const hasPending = invoice.lines.some(
    l => l.hmoAuthorization && (l.hmoAuthorization.status === "PENDING" || l.hmoAuthorization.status === "REVIEW_REQUIRED")
  );

  // Payments made by patient out of pocket
  const patientPaid = invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0);

  // Balance Due = Invoice Subtotal - Covered by HMO - Amount Paid - Discount
  // If there are pending lines, they are NOT "Covered by HMO" yet, so this formula implies they temporarily increase the balance due until approved.
  const balanceDue = Math.max(0, totalAmount - authorizedTotal - patientPaid - discount);

  // Status determination
  let status: "DRAFT" | "ISSUED" | "PARTIAL" | "PAID" | "WAIVED" = "ISSUED";
  if (invoice.status === "WAIVED") {
    status = "WAIVED";
  } else if (balanceDue <= 0 && !hasPending) {
    status = "PAID";
  } else if (patientPaid > 0 || authorizedTotal > 0) {
    status = "PARTIAL";
  } else {
    status = "ISSUED";
  }

  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      netAmount,
      paidAmount: patientPaid,
      balanceDue,
      status,
      paidAt: (status === "PAID") ? new Date() : null
    }
  });

  // Check if this payment/authorization completes an Admission fee
  const admissionLine = invoice.lines.find(l => l.description.startsWith("Admission Fee"));
  const isAdmissionAuthorized = admissionLine && admissionLine.hmoAuthorization?.status === "AUTHORIZED";

  if (((balanceDue <= 0 && !hasPending) || isAdmissionAuthorized) && invoice.encounterId) {
    const admission = await prisma.admission.findFirst({
      where: { encounterId: invoice.encounterId, status: "PENDING_PAYMENT" },
      include: { patient: true }
    });
    if (admission) {
      await prisma.admission.update({
        where: { id: admission.id },
        data: { status: "PENDING_BED_ASSIGNMENT" }
      });
      // Notify nurses
      wsManager.broadcast(
        NotificationType.GENERAL,
        {
          title: "New Admission Ready",
          message: `Patient ${admission.patient.firstName} ${admission.patient.lastName} has paid or authorized the admission fee and needs a bed assignment.`,
          admissionId: admission.id,
        },
        [UserRole.NURSE]
      );
    }
  }

  // If the invoice is now fully cleared by HMO, broadcast and mark as fully cleared
  if (balanceDue <= 0 && !hasPending && invoice.encounterId && invoice.status === "PAID") {
    await broadcastClearedServicesForEncounter(invoice.encounterId);
  } else if (authorizedTotal > 0 && invoice.encounterId) {
    // If not fully cleared, but SOME items are authorized, poke the frontend to refetch.
    // The GET endpoints will handle the line-level filtering.
    const enc = await prisma.encounter.findUnique({
      where: { id: invoice.encounterId },
      include: {
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true } },
        prescriptions: { include: { lines: true } },
        investigations: true
      }
    });
    if (enc) {
      for (const prescription of enc.prescriptions) {
        if (prescription.lines.length > 0) {
          wsManager.broadcast(
            NotificationType.PRESCRIPTION_READY,
            {
              prescriptionId: prescription.id,
              patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
              hospitalNumber: enc.patient.hospitalNumber,
              drugCount: prescription.lines.length,
            },
            [UserRole.PHARMACIST]
          );
        }
      }
      if (enc.investigations.length > 0) {
        wsManager.broadcast(
          NotificationType.INVESTIGATION_ORDERED,
          {
            investigations: enc.investigations,
            patientName: `${enc.patient.firstName} ${enc.patient.lastName}`,
            hospitalNumber: enc.patient.hospitalNumber,
            count: enc.investigations.length,
          },
          [UserRole.LAB_TECHNICIAN, UserRole.LAB_SCIENTIST, UserRole.RADIOLOGIST]
        );
      }
    }
  }
}

