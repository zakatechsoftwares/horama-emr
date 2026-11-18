import prisma from "./prisma";

interface NoteMeta {
  source: "Consultation" | "Ward Round";
  doctorName: string | null;
  recordedAt: Date;
}

export interface LatestDiagnosis extends NoteMeta {
  diagnoses: string[];
}

export interface LatestPlan extends NoteMeta {
  lines: string[];
}

export interface LatestClinicalNotes {
  diagnosis: LatestDiagnosis | null;
  plan: LatestPlan | null;
}

// Differentials are saved as a string[] by both the consultation and ward-round
// forms, but tolerate the { diagnosis } object shape the consultation form uses
// internally in case any rows were stored that way.
function normalizeDiagnoses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((d: any) => (typeof d === "string" ? d : d?.diagnosis))
    .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
    .map((d) => d.trim());
}

// managementPlan is newline-separated free text. The consultation form may
// prefix it with a machine tag ("[VITALS_FREQ:4h] 📊 Vitals Monitoring: 4
// Hourly") — drop the tag, keep the human-readable label.
function normalizePlan(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split("\n")
    .map((l) => l.replace(/\[VITALS_FREQ:[^\]]*\]\s*/g, "").trim())
    .filter(Boolean);
}

// The doctor's current working diagnosis and management plan for each
// admission: each taken from the most recent note that actually records it —
// the latest submitted ward round, falling back to the consultation that
// ordered the admission. They're picked independently, so a ward round that
// only revises the plan doesn't blank out the diagnosis (or vice versa).
// admission.admissionDiagnosis is a one-off snapshot taken when the admission
// was ordered and never follows the patient's course, so nursing views read
// this instead.
export async function getLatestClinicalNotes(
  admissions: { id: string; encounterId: string }[]
): Promise<Map<string, LatestClinicalNotes>> {
  const result = new Map<string, LatestClinicalNotes>();
  if (admissions.length === 0) return result;

  const encounters = await prisma.encounter.findMany({
    where: {
      OR: [
        // The admitting consultation, whatever its status — an admission can be
        // ordered while the consultation is still being finalized.
        { id: { in: admissions.map((a) => a.encounterId) } },
        // Ward rounds; DRAFT ones are a single doctor's unsaved work.
        { admissionId: { in: admissions.map((a) => a.id) }, status: { not: "DRAFT" } },
      ],
    },
    select: {
      id: true,
      admissionId: true,
      differentialDiagnoses: true,
      managementPlan: true,
      submittedAt: true,
      createdAt: true,
      doctor: { select: { firstName: true, lastName: true } },
    },
  });

  const when = (e: { submittedAt: Date | null; createdAt: Date }) => e.submittedAt ?? e.createdAt;
  encounters.sort((a, b) => when(b).getTime() - when(a).getTime());

  for (const adm of admissions) {
    const mine = encounters.filter((e) => e.admissionId === adm.id || e.id === adm.encounterId);
    const meta = (e: (typeof encounters)[number]): NoteMeta => ({
      source: e.admissionId === adm.id ? "Ward Round" : "Consultation",
      doctorName: e.doctor ? `Dr ${e.doctor.firstName} ${e.doctor.lastName}` : null,
      recordedAt: when(e),
    });

    const dx = mine.find((e) => normalizeDiagnoses(e.differentialDiagnoses).length > 0);
    const plan = mine.find((e) => normalizePlan(e.managementPlan).length > 0);
    result.set(adm.id, {
      diagnosis: dx ? { diagnoses: normalizeDiagnoses(dx.differentialDiagnoses), ...meta(dx) } : null,
      plan: plan ? { lines: normalizePlan(plan.managementPlan), ...meta(plan) } : null,
    });
  }
  return result;
}
