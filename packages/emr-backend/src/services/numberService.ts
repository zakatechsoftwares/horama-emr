import prisma from "../lib/prisma";

let lastPatientSeq = 0;
export async function generateHospitalNumber(): Promise<string> {
  const year = new Date().getFullYear();
  if (lastPatientSeq === 0) {
    const last = await prisma.patient.findFirst({
      where: { hospitalNumber: { startsWith: `EMR-${year}-` } },
      orderBy: { hospitalNumber: 'desc' }
    });
    if (last && last.hospitalNumber) {
      const parts = last.hospitalNumber.split("-");
      if (parts.length === 3) lastPatientSeq = parseInt(parts[2], 10) || 0;
    }
  }
  lastPatientSeq++;
  return `EMR-${year}-${String(lastPatientSeq).padStart(6, "0")}`;
}

let lastInvoiceSeq = 0;
export async function generateInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  if (lastInvoiceSeq === 0) {
    const last = await prisma.invoice.findFirst({
      where: { invoiceNo: { startsWith: `INV-${year}-` } },
      orderBy: { invoiceNo: 'desc' }
    });
    if (last && last.invoiceNo) {
      const parts = last.invoiceNo.split("-");
      if (parts.length === 3) lastInvoiceSeq = parseInt(parts[2], 10) || 0;
    }
  }
  lastInvoiceSeq++;
  return `INV-${year}-${String(lastInvoiceSeq).padStart(6, "0")}`;
}

let lastReceiptSeq = 0;
export async function generateReceiptNumber(): Promise<string> {
  const year = new Date().getFullYear();
  if (lastReceiptSeq === 0) {
    const last = await prisma.payment.findFirst({
      where: { receiptNo: { startsWith: `REC-${year}-` } },
      orderBy: { receiptNo: 'desc' }
    });
    if (last && last.receiptNo) {
      const parts = last.receiptNo.split("-");
      if (parts.length === 3) lastReceiptSeq = parseInt(parts[2], 10) || 0;
    }
  }
  lastReceiptSeq++;
  return `REC-${year}-${String(lastReceiptSeq).padStart(6, "0")}`;
}

// Lab result numbers: LAB-<year>-<seq>, seq zero-padded to 4 digits (it simply
// grows past 9999). The starting point is the highest existing seq for the year,
// read numerically — sorting the strings would put LAB-2026-9999 above
// LAB-2026-10000 and hand out duplicates once a year passes 9,999 results.
// Initialisation is shared through one promise so concurrent first calls can't
// both read the same max, and the counter restarts when the year changes.
let labResultYear = 0;
let lastLabResultSeq = 0;
let labResultInit: Promise<void> | null = null;
export async function generateLabResultNumber(): Promise<string> {
  const year = new Date().getFullYear();
  if (labResultYear !== year) {
    labResultYear = year;
    labResultInit = (async () => {
      const rows = await prisma.$queryRaw<{ max: number | null }[]>`
        SELECT max(split_part("labResultNo", '-', 3)::int) AS max
        FROM investigations
        WHERE "labResultNo" ~ ${`^LAB-${year}-[0-9]+$`}`;
      lastLabResultSeq = Number(rows[0]?.max ?? 0);
    })();
  }
  await labResultInit;
  lastLabResultSeq++;
  return `LAB-${year}-${String(lastLabResultSeq).padStart(4, "0")}`;
}

let lastBloodUnitSeq = 0;
export async function generateBloodUnitNumber(): Promise<string> {
  const year = new Date().getFullYear();
  if (lastBloodUnitSeq === 0) {
    const last = await prisma.bloodUnit.findFirst({
      where: { unitNumber: { startsWith: `${year}/` } },
      orderBy: { unitNumber: 'desc' }
    });
    if (last && last.unitNumber) {
      const parts = last.unitNumber.split("/");
      if (parts.length === 2) lastBloodUnitSeq = parseInt(parts[1], 10) || 0;
    }
  }
  lastBloodUnitSeq++;
  return `${year}/${String(lastBloodUnitSeq).padStart(4, "0")}`;
}
