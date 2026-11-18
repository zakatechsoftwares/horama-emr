import prisma from "./prisma";

export interface LatestDiagnosis {
  diagnoses: string[];
  source: "Consultation" | "Ward Round";
  doctorName: string | null;
  recordedAt: Date;
}

// Differentials are saved as a string[] by both the consultation and ward-round
// forms, but tolerate the { diagnosis } object shape the consultation form uses
// internally in case any rows were stored that way.
function normalize(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((d: any) => (typeof d === "string" ? d : d?.diagnosis))
    .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
    .map((d) => d.trim());
}

// The doctor's current working diagnosis for each admission: the differential
// diagnosis list from the most recent ward round, falling back to the
// consultation that ordered the admission. admission.admissionDiagnosis is a
// one-off snapshot taken when the admission was ordered and never follows the
// patient's course, so nursing views read this instead.
export async function getLatestDiagnoses(
  admissions: { id: string; encounterId: string }[]
): Promise<Map<string, LatestDiagnosis>> {
  const result = new Map<string, LatestDiagnosis>();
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
      submittedAt: true,
      createdAt: true,
      doctor: { select: { firstName: true, lastName: true } },
    },
  });

  const when = (e: { submittedAt: Date | null; createdAt: Date }) => e.submittedAt ?? e.createdAt;
  encounters.sort((a, b) => when(b).getTime() - when(a).getTime());

  for (const adm of admissions) {
    const latest = encounters.find(
      (e) => (e.admissionId === adm.id || e.id === adm.encounterId) && normalize(e.differentialDiagnoses).length > 0
    );
    if (!latest) continue;
    result.set(adm.id, {
      diagnoses: normalize(latest.differentialDiagnoses),
      source: latest.admissionId === adm.id ? "Ward Round" : "Consultation",
      doctorName: latest.doctor ? `Dr ${latest.doctor.firstName} ${latest.doctor.lastName}` : null,
      recordedAt: when(latest),
    });
  }
  return result;
}
