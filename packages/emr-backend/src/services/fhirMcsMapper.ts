import type { DiagnosticReport, Observation, Specimen, CodeableConcept } from "fhir/r4";

type McsResultData = {
  mcs: {
    specimenType: string;
    microscopy: Record<string, string | undefined>;
    culture: {
      growth?: string;
      organisms?: { organism: string; colonyCount: string }[];
      cultureNotes?: string;
    };
    sensitivity: { antibioticId: string; antibioticName: string; result: "S" | "I" | "R" }[];
  };
};

// Loosely matches the include shape used by GET /investigations/:id — only the fields
// this mapper actually reads.
export interface McsInvestigation {
  id: string;
  status: string;
  result: string | null;
  resultData: unknown;
  createdAt: Date;
  resultedAt: Date | null;
  service: { name: string };
  encounter: {
    patient: { firstName: string; lastName: string };
  };
}

const MICROSCOPY_LABELS: Record<string, string> = {
  appearance: "Appearance",
  wbcPusCells: "WBC / Pus Cells",
  rbc: "RBC",
  epithelialCells: "Epithelial Cells",
  casts: "Casts",
  organismsSeen: "Organisms Seen",
  otherFindings: "Other Findings",
};

const CULTURE_LABELS: Record<string, string> = {
  growth: "Growth",
  cultureNotes: "Culture Notes",
};

const SENSITIVITY_DISPLAY: Record<string, string> = {
  S: "Susceptible",
  I: "Intermediate",
  R: "Resistant",
};

const textConcept = (text: string): CodeableConcept => ({ text });

/**
 * Maps a completed/partial MCS Investigation into a FHIR R4 DiagnosticReport with
 * contained Observations. Internal-standardization only — this is a pure JSON-shaping
 * function, not a client for any external FHIR server. Every organism/specimen/finding
 * CodeableConcept below is deliberately text-only: this system has no real terminology
 * binding (no LOINC/SNOMED lookup), so fabricating plausible-looking codes would be
 * actively wrong. The only real coded systems used are the two standard HL7 terminology
 * codesystems that apply generically regardless of local terminology setup: the
 * DiagnosticServiceSection category (v2-0074/MB) and the susceptibility interpretation
 * (v2-0078/S,I,R).
 */
export function investigationToFhirDiagnosticReport(inv: McsInvestigation): DiagnosticReport {
  const data = inv.resultData as McsResultData;
  const mcs = data.mcs;

  const observations: Observation[] = [];

  const microscopyComponents = Object.entries(mcs.microscopy)
    .filter(([, value]) => value)
    .map(([key, value]) => ({
      code: textConcept(MICROSCOPY_LABELS[key] || key),
      valueString: value as string,
    }));
  if (microscopyComponents.length > 0) {
    observations.push({
      resourceType: "Observation",
      id: "microscopy",
      status: "final",
      code: textConcept("Microscopy"),
      component: microscopyComponents,
    });
  }

  const cultureComponents = Object.entries({ growth: mcs.culture.growth, cultureNotes: mcs.culture.cultureNotes })
    .filter(([, value]) => value)
    .map(([key, value]) => ({
      code: textConcept(CULTURE_LABELS[key] || key),
      valueString: value as string,
    }));
  if (cultureComponents.length > 0) {
    observations.push({
      resourceType: "Observation",
      id: "culture",
      status: "final",
      code: textConcept("Culture"),
      component: cultureComponents,
    });
  }

  // A culture can grow more than one organism — each gets its own Observation,
  // matching the same one-finding-per-Observation pattern used for sensitivity rows.
  (mcs.culture.organisms || []).forEach((org, idx) => {
    if (!org.organism) return;
    observations.push({
      resourceType: "Observation",
      id: `culture-organism-${idx}`,
      status: "final",
      code: textConcept(org.organism),
      valueString: org.colonyCount || undefined,
    });
  });

  mcs.sensitivity.forEach((row, idx) => {
    observations.push({
      resourceType: "Observation",
      id: `sensitivity-${idx}`,
      status: "final",
      code: textConcept(row.antibioticName),
      interpretation: [
        {
          coding: [
            {
              system: "http://terminology.hl7.org/CodeSystem/v2-0078",
              code: row.result,
              display: SENSITIVITY_DISPLAY[row.result] || row.result,
            },
          ],
        },
      ],
    });
  });

  const patientName = `${inv.encounter.patient.firstName} ${inv.encounter.patient.lastName}`.trim();

  const specimen: Specimen = {
    resourceType: "Specimen",
    id: "specimen",
    type: textConcept(mcs.specimenType),
  };

  return {
    resourceType: "DiagnosticReport",
    status: inv.status === "COMPLETED" ? "final" : "partial",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/v2-0074",
            code: "MB",
            display: "Microbiology",
          },
        ],
      },
    ],
    code: textConcept(inv.service.name),
    subject: { display: patientName },
    specimen: [{ reference: "#specimen" }],
    effectiveDateTime: inv.createdAt.toISOString(),
    issued: (inv.resultedAt || inv.createdAt).toISOString(),
    conclusion: inv.result || undefined,
    contained: [specimen, ...observations],
    result: observations.map((o) => ({ reference: `#${o.id}` })),
  };
}
