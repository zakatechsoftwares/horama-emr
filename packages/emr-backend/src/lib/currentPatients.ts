/**
 * Patients who are in the hospital now, for the specialty modules' patient dropdowns
 * (ICU/HDU, Dialysis, Fertility, ENT):
 *   - on admission (admission ACTIVE or waiting for a bed), and
 *   - on today's outpatient queue: waiting for the nurse's triage, or already triaged
 *     (visit not completed, cancelled or checked out).
 * One entry per patient; an admission wins over a clinic visit.
 */
import prisma from "./prisma";

export type CurrentPatient = {
  id: string;
  firstName: string;
  lastName: string;
  hospitalNumber: string | null;
  gender: string | null;
  dob: Date | null;
  source: "ADMITTED" | "TRIAGED" | "AWAITING_TRIAGE";
  where: string;
  admissionId?: string;
};

const PERSON = { id: true, firstName: true, lastName: true, hospitalNumber: true, gender: true, dob: true } as const;

/** Midnight today in Nigeria (WAT, UTC+1, no daylight saving). */
export function startOfTodayWAT(now = new Date()): Date {
  const wat = new Date(now.getTime() + 60 * 60 * 1000);
  return new Date(Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate()) - 60 * 60 * 1000);
}

export async function listCurrentPatients(opts: { gender?: "MALE" | "FEMALE"; admittedOnly?: boolean } = {}): Promise<CurrentPatient[]> {
  const patientWhere = opts.gender ? { gender: opts.gender } : {};
  const [admissions, visits] = await Promise.all([
    prisma.admission.findMany({
      where: { status: { in: ["ACTIVE", "PENDING_BED_ASSIGNMENT"] }, patient: patientWhere },
      orderBy: { admissionDate: "desc" },
      take: 500,
      select: { id: true, patient: { select: PERSON }, ward: { select: { name: true } }, bed: { select: { bedNo: true } } },
    }),
    opts.admittedOnly
      ? Promise.resolve([] as any[])
      : prisma.visit.findMany({
          where: { visitDate: { gte: startOfTodayWAT() }, status: { notIn: ["COMPLETED", "CANCELLED"] }, checkedOutAt: null, patient: patientWhere },
          orderBy: { queueNumber: "asc" },
          take: 500,
          select: { status: true, queueNumber: true, patient: { select: PERSON } },
        }),
  ]);
  return mergeCurrentPatients(admissions as any[], visits as any[]);
}

/** Pure merge step (tested): admissions first, then today's visits, one entry per patient, sorted by name. */
export function mergeCurrentPatients(admissions: any[], visits: any[]): CurrentPatient[] {
  const out = new Map<string, CurrentPatient>();
  for (const a of admissions) {
    if (!a?.patient || out.has(a.patient.id)) continue;
    const where = [a.ward?.name || "Ward not assigned", a.bed?.bedNo ? `bed ${a.bed.bedNo}` : ""].filter(Boolean).join(" · ");
    out.set(a.patient.id, { ...a.patient, source: "ADMITTED", where: `Admitted · ${where}`, admissionId: a.id });
  }
  for (const v of visits) {
    if (!v?.patient || out.has(v.patient.id)) continue;
    const waiting = v.status === "WAITING_TRIAGE";
    out.set(v.patient.id, {
      ...v.patient,
      source: waiting ? "AWAITING_TRIAGE" : "TRIAGED",
      where: `Clinic queue #${v.queueNumber} · ${waiting ? "waiting for triage" : "triaged"}`,
    });
  }
  return [...out.values()].sort((x, y) => `${x.lastName} ${x.firstName}`.localeCompare(`${y.lastName} ${y.firstName}`));
}
