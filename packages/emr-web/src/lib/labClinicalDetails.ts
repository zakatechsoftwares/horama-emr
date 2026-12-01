/**
 * Default "clinical details for the laboratory" for each screen that orders tests,
 * built from that screen's own notes. The doctor can edit the result (see
 * ClinicalDetailsField / the ordering screens); these only supply the starting text.
 *
 * Consultation and ward round: presenting complaints, POSITIVE findings from the
 * systemic examination (general examination left out) and differential diagnoses.
 * Antenatal booking / follow-up / postnatal: the complaint and abnormal obstetric
 * findings those forms record (they have no differential-diagnosis field).
 */

type Finding = { label: string; present: boolean; details: string };

export const FHR_FINDING_LABEL = "Fetal heart rate heard";

// Checklist entries that describe a NORMAL finding — ticking them isn't a positive
// finding, so they're left out.
export const NORMAL_EXAM_FINDINGS = new Set([
  "Normal S1 S2", "Vesicular breath sounds", "Soft", "Non-tender",
  "Alert & oriented", "Normal tone", "Normal power (5/5)", "Intact sensation", "Normal reflexes", "Cranial nerves intact",
  "Normal ROM", "Normal vulva", "Normal vagina", "Cervical os closed", "Symmetrical", "No masses",
  "Symphysiofundal height compatible with EGA", "Longitudinal lie", "Cephalic presentation",
]);

const sentence = (label: string, items: string[]) => (items.length ? `${label}: ${items.join(", ")}.` : "");
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

/** Consultation / ward round. */
export function buildLabClinicalDetails(
  complaints: { complaint: string; duration: string }[],
  sysExams: Record<string, Finding[]>,
  differentials: { diagnosis: string }[]
): string {
  const pc = (complaints || [])
    .filter((c) => txt(c.complaint))
    .map((c) => (txt(c.duration) ? `${txt(c.complaint)} (${txt(c.duration)})` : txt(c.complaint)));

  const exam: string[] = [];
  for (const [system, findings] of Object.entries(sysExams || {})) {
    const positive = (findings || [])
      .filter((f) => f?.present)
      .filter((f) => {
        if (f.label === FHR_FINDING_LABEL) {
          const bpm = parseInt(f.details, 10);
          return !isNaN(bpm) && (bpm < 110 || bpm > 160); // only an abnormal fetal heart rate
        }
        return !NORMAL_EXAM_FINDINGS.has(f.label);
      })
      .map((f) => {
        // Free-text entries ("Other finding" / ward round "Others") are just their text.
        const label = f.label === "Other finding" || f.label === "Others" ? "" : f.label;
        const details = txt(f.details);
        return label && details ? `${label} (${details})` : label || details;
      })
      .filter(Boolean);
    if (positive.length) exam.push(`${system}: ${positive.join(", ")}`);
  }

  const ddx = (differentials || []).map((d) => txt(d.diagnosis)).filter(Boolean);
  return join(
    sentence("Presenting complaints", pc),
    exam.length ? `Examination: ${exam.join("; ")}.` : "",
    ddx.length ? `Differential diagnosis: ${ddx.join("; ")}.` : ""
  );
}

// ── Antenatal ────────────────────────────────────────────────────────────────

/** "Heard and regular (140 bpm)" etc. — abnormal when not heard, irregular, or outside 110-160. */
function abnormalFetalHeart(value: unknown): string {
  const v = txt(value);
  if (!v) return "";
  const bpm = parseInt((v.match(/\((\d+) bpm\)/) || [])[1] || "", 10);
  if (/not heard|irregular/i.test(v) || (!isNaN(bpm) && (bpm < 110 || bpm > 160))) return `Fetal heart: ${v}`;
  return "";
}

function obstetricFindings(d: any): string[] {
  const out: string[] = [];
  const oedema = txt(d.pedalOedema);
  if (oedema && !/^(nil|absent|no)/i.test(oedema)) out.push(`Pedal oedema ${oedema}${txt(d.pedalOedemaDetails) ? ` (${txt(d.pedalOedemaDetails)})` : ""}`);
  const lie = txt(d.lie);
  if (lie && !/^longitudinal$/i.test(lie)) out.push(`${lie} lie`);
  const pres = txt(d.presentation) === "Others" ? txt(d.presentationOther) : txt(d.presentation);
  if (pres && !/^cephalic$/i.test(pres)) out.push(`${pres} presentation`);
  const fh = abnormalFetalHeart(d.fetalHeartSounds);
  if (fh) out.push(fh);
  if (txt(d.vaginalExamination)) out.push(`Vaginal examination: ${txt(d.vaginalExamination)}`);
  return out;
}

/** ANC booking (primary assessment). */
export function buildAncBookingClinicalDetails(d: any): string {
  if (!d) return "";
  const findings: string[] = [];
  const gc = txt(d.generalCondition);
  if (gc && !/^good$/i.test(gc)) findings.push(`General condition ${gc.toLowerCase()}`);
  if (/^pale$/i.test(txt(d.pallor))) findings.push("Pallor");
  if (/^jaundiced$/i.test(txt(d.jaundice))) findings.push("Jaundice");
  const fetuses = parseInt(txt(d.noOfFetuses), 10);
  if (!isNaN(fetuses) && fetuses > 1) findings.push(`Multiple pregnancy (${fetuses} fetuses)`);
  findings.push(...obstetricFindings(d));
  const risk = /^high risk$/i.test(txt(d.riskAssessmentStatus))
    ? `High-risk pregnancy${txt(d.riskAssessmentComments) ? `: ${txt(d.riskAssessmentComments)}` : ""}.`
    : "";
  return join("Antenatal booking.", sentence("Examination", findings), risk);
}

/** ANC follow-up visit. */
export function buildAncFollowupClinicalDetails(d: any): string {
  if (!d) return "";
  const ga = txt(d.gaScanWeeks) ? `Antenatal follow-up at ${txt(d.gaScanWeeks)} weeks${txt(d.gaScanDays) ? ` ${txt(d.gaScanDays)} days` : ""}.` : "Antenatal follow-up.";
  const findings: string[] = [];
  const bp = txt(d.bpMmhg).match(/(\d+)\s*\/\s*(\d+)/);
  if (bp && (Number(bp[1]) >= 140 || Number(bp[2]) >= 90)) findings.push(`BP ${bp[1]}/${bp[2]} mmHg`);
  findings.push(...obstetricFindings(d));
  for (const [key, label] of [["urineProtein", "Urine protein"], ["urineSugar", "Urine sugar"]] as const) {
    const v = txt(d[key]);
    if (v && !/^(-|nil|neg)/i.test(v)) findings.push(`${label} ${v}`);
  }
  const pcv = parseFloat(txt(d.pcv));
  if (!isNaN(pcv) && pcv < 30) findings.push(`PCV ${pcv}%`);
  return join(ga, txt(d.presentingComplaint) ? `Presenting complaint: ${txt(d.presentingComplaint)}.` : "", sentence("Examination", findings));
}

/** Postnatal review. */
export function buildPostnatalClinicalDetails(d: any): string {
  if (!d) return "";
  const findings: string[] = [];
  const mother = txt(d.conditionOfMother);
  if (mother && !/^good$/i.test(mother)) findings.push(`Mother's condition ${mother.toLowerCase()}`);
  const baby = txt(d.conditionOfBaby);
  if (baby && !/^alive and well$/i.test(baby)) findings.push(`Baby: ${baby}`);
  return join("Postnatal review.", sentence("Findings", findings), txt(d.postnatalRemarks) ? `Remarks: ${txt(d.postnatalRemarks)}.` : "");
}
