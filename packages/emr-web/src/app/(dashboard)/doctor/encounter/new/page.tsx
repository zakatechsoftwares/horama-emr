"use client";
import { FluidCalculator } from "@/components/FluidCalculator";
import { PaediatricHistorySection } from "@/components/PaediatricHistorySection";
import { emptyPaediatricHistory, type PaediatricHistory } from "@/lib/paediatrics";
import { GrowthCharts } from "@/components/GrowthCharts";
import { ImmunisationPanel } from "@/components/ImmunisationPanel";
import { PaediatricDoseHint, PaediatricWeightBar, paediatricDoseInfo } from "@/components/PaediatricDosing";
import { formatAge, vitalFlags, vitalRangesForAge, muacStatus, isPaediatric } from "@emr/shared";
import { useState, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getEncounterFractures, getPatientFractures } from "@/lib/api/fractures";
import { FractureChartForm } from "@/components/fractures/FractureChartForm";
import { TopBar } from "@/components/TopBar";
import { DebtBanner } from "@/components/DebtBadge";
import { useAuthStore } from "@/store/authStore";
import { PatientHistoryModal } from "@/components/PatientHistoryModal";
import { calculatePrescriptionQuantity, splitDose, splitDuration, FREQUENCY_OPTIONS, expandLoadingDoseRegimens, LoadingDoseRegimen } from "@/lib/prescriptionUtils";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { LoadingDoseScheduleEntry } from "@/components/LoadingDoseScheduleEntry";
import { ClinicalDetailsField, clinicalDetailsOf, withClinicalDetails, missingClinicalDetails } from "@/components/ClinicalDetailsField";
import { SpecimenTypeSelect, missingSpecimenType } from "@/components/SpecimenTypeSelect";
import { buildLabClinicalDetails } from "@/lib/labClinicalDetails";

// ── Checkbox Pill helper ─────────────────────────────────────────────────────
function CheckPill({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`checkbox-pill ${checked ? "checked" : ""}`} onClick={() => onChange(!checked)}>
      {checked ? "✓" : ""} {label}
    </label>
  );
}

function Section({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="glass" style={{ marginBottom: 12, overflow: "hidden" }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        style={{ width: "100%", padding: "14px 20px", background: "rgba(46,74,158,0.08)", border: "none", borderBottom: open ? "1px solid var(--border-color)" : "none", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", color: "var(--text-primary)", textAlign: "left" }}
      >
        <span>{icon}</span>
        <span style={{ fontWeight: 700, fontSize: "0.9rem", flex: 1 }}>{title}</span>
        <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && <div style={{ padding: 20 }}>{children}</div>}
    </div>
  );
}

const rosItems = {
  General: ["Fever", "Chills", "Weight loss", "Weight gain", "Fatigue", "Malaise", "Appetite change", "Night sweats"],
  Cardiovascular: ["Chest pain", "Palpitations", "Orthopnea", "PND", "Pedal edema", "Syncope"],
  Respiratory: ["Cough", "Sputum production", "Haemoptysis", "Wheeze", "Dyspnoea", "Pleuritic chest pain"],
  Gastrointestinal: ["Abdominal pain", "Nausea", "Vomiting", "Diarrhoea", "Constipation", "Haematemesis", "Malaena", "Anorexia", "Bloating"],
  Genitourinary: ["Dysuria", "Frequency", "Urgency", "Haematuria", "Flank pain", "Urethral discharge", "Incontinence"],
  Neurological: ["Headache", "Dizziness", "Weakness", "Numbness", "Seizures", "Tremors", "Visual changes", "Speech difficulty", "Gait disturbance"],
  Musculoskeletal: ["Joint pain", "Joint swelling", "Stiffness", "Muscle weakness", "Back pain", "Reduced ROM"],
  Endocrine: ["Polyuria", "Polydipsia", "Polyphagia", "Heat intolerance", "Cold intolerance"],
  Dermatological: ["Rash", "Pruritus", "Ulcers", "Bruising", "Discolouration", "Hair loss"],
};

const examSystemsList = {
  Cardiovascular: ["Normal S1 S2", "Murmur", "Gallop", "Heave/Thrill"],
  Respiratory: ["Vesicular breath sounds", "Crepitations", "Wheezes", "Rhonchi", "Decreased air entry"],
  Abdominal: ["Soft", "Non-tender", "Hepatomegaly", "Splenomegaly", "Mass", "Guarding/Rebound"],
  Neurological: ["Alert & oriented", "Normal tone", "Normal power (5/5)", "Intact sensation", "Normal reflexes", "Cranial nerves intact"],
  Musculoskeletal: ["Normal ROM", "Joint swelling", "Deformity", "Tenderness"],
};

const femaleExamSystems = {
  Pelvic: ["Normal vulva", "Normal vagina", "Cervical os closed", "Cervical excitation tenderness", "Adnexal tenderness/mass"],
  Breast: ["Symmetrical", "No masses", "Nipple discharge", "Axillary lymphadenopathy"]
};

const CONTRACEPTION_METHODS = [
  "Combined oral contraceptive pill",
  "Progestogen-only pill",
  "Injectable (Depo-Provera / DMPA)",
  "Injectable (Sayana Press)",
  "Implant (Implanon / Jadelle)",
  "IUCD (copper)",
  "Hormonal IUS (Mirena)",
  "Male condom",
  "Female condom",
  "Emergency contraception",
  "Natural family planning / rhythm",
  "Lactational amenorrhoea",
  "Withdrawal",
  "Tubal ligation",
  "Partner vasectomy",
  "Other",
];

const CONTRACEPTION_DURATIONS = ["Less than 1 month", "1 – 3 months", "3 – 6 months", "6 – 12 months", "1 – 2 years", "2 – 5 years", "More than 5 years"];

const CONTRACEPTION_STILL_USING = "Still using";
const CONTRACEPTION_WHEN_STOPPED = [CONTRACEPTION_STILL_USING, "Less than 1 month ago", "1 – 3 months ago", "3 – 6 months ago", "6 – 12 months ago", "1 – 2 years ago", "2 – 5 years ago", "More than 5 years ago"];

const CONTRACEPTION_OTHER_REASON = "Other";
const CONTRACEPTION_STOP_REASONS = [
  "Side effects",
  "Desired pregnancy",
  "Method failure (became pregnant)",
  "Irregular or excessive bleeding",
  "Amenorrhoea",
  "Weight gain",
  "Headache / dizziness",
  "Health concern / medical contraindication",
  "Partner objection",
  "Cost / access",
  "No longer sexually active",
  "Menopause",
  CONTRACEPTION_OTHER_REASON,
];

type ContraceptionEntry = { method: string; duration: string; whenStopped: string; reason: string; reasonOther?: string };
const emptyContraceptionEntry = (): ContraceptionEntry => ({ method: "", duration: "", whenStopped: "", reason: "", reasonOther: "" });

const FHR_FINDING_LABEL = "Fetal heart rate heard";

const obsExamSystems = {
  Obstetrics: ["Symphysiofundal height compatible with EGA", "Longitudinal lie", "Cephalic presentation", FHR_FINDING_LABEL]
};

export default function NewEncounterPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const { user } = useAuthStore();

  const visitId = params.get("visitId");
  const patientId = params.get("patientId");

  const [encounterId, setEncounterId] = useState<string | null>(null);
  const [patient, setPatient] = useState<any>(null);
  const [currentVitals, setCurrentVitals] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showFractureForm, setShowFractureForm] = useState(false);

  // Fractures are saved through their own endpoint (not the note's Save Draft / Submit),
  // so they are queried separately from the note's exam data.
  const { data: noteFractures = [] } = useQuery({
    queryKey: ["encounter-fractures", encounterId],
    queryFn: () => getEncounterFractures(encounterId as string),
    enabled: !!encounterId,
  });
  const { data: patientFractures = [] } = useQuery({
    queryKey: ["patient-fractures", patient?.id],
    queryFn: () => getPatientFractures(patient.id),
    enabled: !!patient?.id,
  });
  const priorFractures = patientFractures.filter((f) => !noteFractures.some((n) => n.id === f.id));
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState(0);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showRestoreBanner, setShowRestoreBanner] = useState(false);
  const [cachedDraftData, setCachedDraftData] = useState<any>(null);

  // Form state
  const [consultationType, setConsultationType] = useState("");
  const [consultationPlace, setConsultationPlace] = useState("CLINIC");
  const [historySource, setHistorySource] = useState("Patient");
  const [isObstetric, setIsObstetric] = useState(false);
  // Children (under 16) get the paediatric layout by default; the doctor can switch
  // to the adult layout (e.g. for an adolescent). "" until the patient is known.
  const [consultationLayout, setConsultationLayout] = useState<"" | "PAEDIATRIC" | "ADULT">("");
  const [paedHistory, setPaedHistory] = useState<PaediatricHistory>(emptyPaediatricHistory());
  const [complaints, setComplaints] = useState([{ complaint: "", duration: "" }]);
  const [hpc, setHpc] = useState("");
  const [ros, setRos] = useState<Record<string, string[]>>({});
  const [rosOther, setRosOther] = useState<Record<string, string>>({});
  const [functionalImpact, setFunctionalImpact] = useState({ reducedOralIntake: false, ableToAmbulate: true, ableForADL: true, missingWorkSchool: false, bedBound: false });

  const [recentEvents, setRecentEvents] = useState([
    { label: "Hospital visits / admissions", present: false, details: "" },
    { label: "Self-medication", present: false, details: "" },
    { label: "Herbal / traditional medications", present: false, details: "" },
    { label: "Recent procedures", present: false, details: "" },
    { label: "Trauma", present: false, details: "" },
    { label: "Travel history", present: false, details: "" },
  ]);

  const [obsStatus, setObsStatus] = useState({ G: 0, P: 0, A: 0, L: 0 });
  const [indexPregnancy, setIndexPregnancy] = useState("");

  // Advanced OB/GYN History
  const [obsRiskFactors, setObsRiskFactors] = useState({ priorCesarean: false, previousPph: false, hypertensiveDisorders: false, gestationalDiabetes: false, recurrentMiscarriage: false, rhIncompatibility: false, placentaPreviaAccreta: false, previousUterineSurgery: false, previousPerinatalDeath: false });
  const [pastPregComps, setPastPregComps] = useState({ hyperemesis: false, anemia: false, gestationalDiabetes: false, hypertensiveDisorders: false, pretermLabor: false, placentaPrevia: false, abruption: false, cervicalInsufficiency: false, multipleGestation: false, fetalGrowthRestriction: false });
  const [pastDeliveries, setPastDeliveries] = useState([{ year: "", spontaneousConception: true, modeOfDelivery: "", indicationForOperative: "", neonatalOutcome: "", birthWeight: "", complications: "" }]);
  const [pastMiscarriages, setPastMiscarriages] = useState([{ spontaneousConception: true, confirmed: false, ga: "", type: "spontaneous", management: "none", complications: "" }]);
  const [gynHistory, setGynHistory] = useState({ lmp: "", lastChildbirth: "", menarcheAge: "", cycleLength: "", regularity: "", duration: "", amountOfFlow: "", clots: false, intermenstrualBleeding: false, postcoitalBleeding: false, dysmenorrhea: false, stis: false, partnerSymptoms: false, dyspareunia: false, priorPelvicInfections: false, lastPapSmear: "", priorAbnormalResults: false, colposcopy: false, cervicalTreatment: "", followUp: "", menopauseAge: "", postmenopausalBleeding: false, hormoneTherapy: false, vaginalDryness: false, vasomotorSymptoms: false, breastLumps: false, breastPain: false, nippleDischarge: false, breastSkinChanges: false, priorImaging: "", familyHistoryCancer: false, contraceptionHistory: [] as ContraceptionEntry[] });

  const [pastConditions, setPastConditions] = useState([
    { label: "Hypertension", present: false, details: "" },
    { label: "Diabetes Mellitus", present: false, details: "" },
    { label: "Asthma", present: false, details: "" },
    { label: "CKD", present: false, details: "" },
    { label: "HIV", present: false, details: "" },
    { label: "SCD", present: false, details: "" },
    { label: "Epilepsy", present: false, details: "" },
  ]);
  const [otherMedicalConditions, setOtherMedicalConditions] = useState("");

  const [pastProcedures, setPastProcedures] = useState([{ procedure: "", date: "", treatment: "" }]);

  const [medications, setMedications] = useState("");
  const [allergies, setAllergies] = useState("");
  const [familyHistory, setFamilyHistory] = useState("");
  const [socialHistory, setSocialHistory] = useState("");
  const [generalExam, setGeneralExam] = useState({ conscious: true, alert: true, oriented: true, distress: "no distress", appearance: "not ill-looking", hydration: "well hydrated", nutrition: "well nourished", pallor: false, jaundice: false, cyanosis: false, clubbing: false, pedalEdema: false, lymphadenopathy: false });

  const [sysExams, setSysExams] = useState<Record<string, { label: string, present: boolean, details: string }[]>>({});

  const [problemList, setProblemList] = useState([{ problem: "" }]);
  const [differentials, setDifferentials] = useState([{ diagnosis: "" }]);
  const [managementPlanList, setManagementPlanList] = useState([{ plan: "" }]);
  const [vitalsFrequency, setVitalsFrequency] = useState<string>("");

  // Drug prescription state
  const [rxLines, setRxLines] = useState([{ drugItemId: "", drugName: "", doseQty: "", doseUnit: "mg", frequency: "", durationQty: "", durationUnit: "days", quantity: 1, route: "oral", mgPerKg: "", overrideReason: "" }]);
  const [pharmacyDrugs, setPharmacyDrugs] = useState<any[]>([]);
  // Children (under 16): the weight doses are based on — today's vitals weight,
  // editable — and each line's dose checked against the drug's paediatric limits.
  const [dosingWeight, setDosingWeight] = useState("");
  const [loadingDoseRegimens, setLoadingDoseRegimens] = useState<LoadingDoseRegimen[]>([]);

  const paedDoseInfo = (line: typeof rxLines[0]) =>
    paediatricDoseInfo(line, pharmacyDrugs.find((d) => d.id === line.drugItemId), parseFloat(dosingWeight) > 0 ? parseFloat(dosingWeight) : null);

  const updateRxLine = (index: number, fields: Partial<typeof rxLines[0]>) => {
    setRxLines((prev) =>
      prev.map((line, j) => {
        if (j !== index) return line;
        const updated = { ...line, ...fields };
        
        const drug = pharmacyDrugs.find(d => d.id === updated.drugItemId);
        
        const combinedDose = `${updated.doseQty || ""} ${updated.doseUnit || ""}`.trim();
        const combinedDuration = `${updated.durationQty || ""} ${updated.durationUnit || ""}`.trim();
        updated.quantity = calculatePrescriptionQuantity(
          combinedDose,
          updated.frequency,
          combinedDuration,
          drug?.strength,
          drug?.form
        );
        return updated;
      })
    );
  };

  // Investigation orders
  const [invOrders, setInvOrders] = useState<{ serviceName: string; serviceId: string; urgency: string; clinicalDetails?: string; specimenType?: string }[]>([{ serviceName: "", serviceId: "", urgency: "ROUTINE" }]);
  const [radOrders, setRadOrders] = useState<{ serviceName: string; serviceId: string; urgency: string; clinicalDetails?: string; specimenType?: string }[]>([{ serviceName: "", serviceId: "", urgency: "ROUTINE" }]);
  const [services, setServices] = useState<{ id: string; name: string; category: string; price: any; code?: string | null; }[]>([]);
  // Clinical details follow the notes (buildLabClinicalDetails) until the doctor edits them.
  const [clinicalDetailsEdited, setClinicalDetailsEdited] = useState(false);

  // Investigations sent to the lab immediately via "Order Now" — real orders already
  // in the lab's queue, separate from invOrders (which stay editable drafts until
  // submit). Keeping these out of invOrders avoids re-sending them as duplicates.
  const [orderedInvestigations, setOrderedInvestigations] = useState<any[]>([]);
  const [quickOrderingIdx, setQuickOrderingIdx] = useState<number | null>(null);

  // Procedure selection state
  const [selectedProcedures, setSelectedProcedures] = useState<{ serviceId: string; serviceName: string }[]>([]);
  const [currentProcId, setCurrentProcId] = useState("");
  const [currentOtherServiceId, setCurrentOtherServiceId] = useState("");

  // Admission
  const [admissionWardId, setAdmissionWardId] = useState("");
  const [wards, setWards] = useState<{ id: string; name: string; service?: { name: string; category: string; price: any } | null }[]>([]);

  // Follow-up appointment (optional, scheduled alongside submit)
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpTime, setFollowUpTime] = useState("");
  const [followUpReason, setFollowUpReason] = useState("");

  useEffect(() => {
    // Maps a previously-saved legacy text value (e.g. an old draft that stored
    // "New Patient" as a plain label rather than a service id) onto the matching
    // CONSULTATION service id. Leaves a genuinely empty selection alone — the
    // field defaults empty and must be chosen explicitly, it is never auto-picked.
    if (!consultationType || services.length === 0) return;
    const consults = services.filter((s) => s.category === "CONSULTATION");
    const matched = consults.find(
      (s) =>
        s.id === consultationType ||
        s.code === consultationType ||
        s.name === consultationType ||
        s.name.toLowerCase().includes(consultationType.toLowerCase())
    );
    if (matched && matched.id !== consultationType) {
      setConsultationType(matched.id);
    }
  }, [services, consultationType]);

  // Consultation Type is compulsory unless the patient already had a consultation
  // encounter submitted within the last 72 hours (a fast follow-up doesn't need it
  // re-selected every time).
  const hasRecentConsultation = (patient?.encounters || []).some(
    (e: any) => e.status !== "DRAFT" && e.submittedAt && (Date.now() - new Date(e.submittedAt).getTime()) < 72 * 60 * 60 * 1000
  );
  const consultationTypeRequired = !hasRecentConsultation;

  useEffect(() => {
    api.get("/services").then((r) => setServices(r.data));
    api.get("/pharmacy/drugs").then((r) => setPharmacyDrugs(r.data));
    api.get("/wards").then((r) => setWards(r.data));
    if (patientId) {
      api.get(`/patients/${patientId}`).then((r) => setPatient(r.data));
      api.get(`/visits?patientId=${patientId}`).then((r) => {
        const vList = r.data || [];
        const match = (visitId ? vList.find((v: any) => v.id === visitId) : null) || vList[0];
        if (match?.vitalSigns) {
          setCurrentVitals(match.vitalSigns);
          if (match.vitalSigns.weight != null) setDosingWeight((w) => w || String(match.vitalSigns.weight));
        }
      });
      api.post("/encounters", { patientId, visitId, consultationType, consultationPlace }).then((r) => {
        const encounter = r.data;
        setEncounterId(encounter.id);

        // Fetch full encounter details to populate draft data if it already existed
        if (r.status === 200) {
          api.get(`/encounters/${encounter.id}`).then((res) => {
            const data = res.data;
            if (data.consultationType) setConsultationType(data.consultationType);
            if (data.consultationPlace) setConsultationPlace(data.consultationPlace);
            if (data.historySource) setHistorySource(data.historySource);
            if (data.isObstetric !== undefined) setIsObstetric(data.isObstetric);
            if (data.consultationLayout === "PAEDIATRIC" || data.consultationLayout === "ADULT") setConsultationLayout(data.consultationLayout);
            if (data.paediatricHistory) setPaedHistory({ ...emptyPaediatricHistory(), ...data.paediatricHistory });

            if (data.presentingComplaints) setComplaints(data.presentingComplaints);
            if (data.historyOfPresentingComplaint) setHpc(data.historyOfPresentingComplaint);
            if (data.reviewOfSystems) {
              const { _otherBySystem, ...systemsData } = data.reviewOfSystems;
              setRos(systemsData);
              if (_otherBySystem) setRosOther(_otherBySystem);
            }

            setFunctionalImpact({
              reducedOralIntake: data.reducedOralIntake ?? false,
              ableToAmbulate: data.ableToAmbulate ?? true,
              ableForADL: data.ableForADL ?? true,
              missingWorkSchool: data.missingWorkSchool ?? false,
              bedBound: data.bedBound ?? false,
            });

            setRecentEvents([
              { label: "Hospital visits / admissions", present: !!data.recentHospitalVisit, details: data.recentHospitalVisit || "" },
              { label: "Self-medication", present: !!data.selfMedication, details: data.selfMedication || "" },
              { label: "Herbal / traditional medications", present: !!data.herbalMedications, details: data.herbalMedications || "" },
              { label: "Recent procedures", present: !!data.recentProcedures, details: data.recentProcedures || "" },
              { label: "Trauma", present: !!data.trauma, details: data.trauma || "" },
              { label: "Travel history", present: !!data.travelHistory, details: data.travelHistory || "" },
            ]);

            setObsStatus({
              G: data.gravida ?? 0,
              P: data.para ?? 0,
              A: data.abortions ?? 0,
              L: data.livingChildren ?? 0,
            });

            if (data.obstetricsGynHistory) {
              const obGyn = data.obstetricsGynHistory;
              if (obGyn.indexPregnancy) setIndexPregnancy(obGyn.indexPregnancy);
              if (obGyn.obsRiskFactors) setObsRiskFactors(obGyn.obsRiskFactors);
              if (obGyn.pastPregComps) setPastPregComps(obGyn.pastPregComps);
              if (obGyn.pastDeliveries) setPastDeliveries(obGyn.pastDeliveries);
              if (obGyn.pastMiscarriages) setPastMiscarriages(obGyn.pastMiscarriages);
              if (obGyn.gynHistory) setGynHistory(obGyn.gynHistory);
            }

            if (data.pastMedicalHistory) {
              if (Array.isArray(data.pastMedicalHistory)) {
                setPastConditions(data.pastMedicalHistory);
              } else {
                if (data.pastMedicalHistory.conditions) setPastConditions(data.pastMedicalHistory.conditions);
                if (data.pastMedicalHistory.other) setOtherMedicalConditions(data.pastMedicalHistory.other);
              }
            }
            if (data.pastSurgicalHistory) setPastProcedures(data.pastSurgicalHistory);

            if (data.medicationHistory) setMedications(data.medicationHistory);
            if (data.allergyHistory) setAllergies(data.allergyHistory);
            if (data.familyHistory) setFamilyHistory(data.familyHistory);
            if (data.socialHistory) setSocialHistory(data.socialHistory);

            if (data.generalExamination) setGeneralExam(data.generalExamination);

            const sysExamsDraft: any = {};
            if (data.cardiovascularExam) sysExamsDraft["Cardiovascular"] = data.cardiovascularExam;
            if (data.respiratoryExam) sysExamsDraft["Respiratory"] = data.respiratoryExam;
            if (data.abdominalExam) sysExamsDraft["Abdominal"] = data.abdominalExam;
            if (data.neurologicalExam) sysExamsDraft["Neurological"] = data.neurologicalExam;
            if (data.musculoskeletalExam) sysExamsDraft["Musculoskeletal"] = data.musculoskeletalExam;

            if (data.obGynExam) {
              if (data.obGynExam.pelvic) sysExamsDraft["Pelvic"] = data.obGynExam.pelvic;
              if (data.obGynExam.breast) sysExamsDraft["Breast"] = data.obGynExam.breast;
              if (data.obGynExam.obstetrics) sysExamsDraft["Obstetrics"] = data.obGynExam.obstetrics;
            }
            setSysExams(prev => ({ ...prev, ...sysExamsDraft }));

            if (data.problemList) setProblemList(data.problemList.map((p: string) => ({ problem: p })));
            if (data.differentialDiagnoses) setDifferentials(data.differentialDiagnoses.map((d: string) => ({ diagnosis: d })));
            if (data.managementPlan) setManagementPlanList(data.managementPlan.split("\n").map((p: string) => ({ plan: p })));

            if (data.procedures) setSelectedProcedures(data.procedures);

            if (data.prescriptions && data.prescriptions.length > 0) {
              const lines = data.prescriptions.flatMap((p: any) => p.lines.map((l: any) => {
                const { doseQty, doseUnit } = splitDose(l.dose || "");
                const { durationQty, durationUnit } = splitDuration(l.duration || "");
                return {
                  drugItemId: l.drugItemId || "",
                  drugName: l.drugName || "",
                  doseQty,
                  doseUnit,
                  frequency: l.frequency || "",
                  durationQty,
                  durationUnit,
                  quantity: l.quantity || 1,
                  route: l.route || "oral",
                  mgPerKg: "",
                  overrideReason: l.doseOverrideReason || "",
                };
              }));
              if (lines.length > 0) {
                setRxLines(lines);
              }
            }

            if (data.investigations && data.investigations.length > 0) {
              const relevant = data.investigations.filter((inv: any) => inv.service?.category === "LABORATORY" || inv.service?.category === "RADIOLOGY" || inv.service?.category === "ULTRASOUND");

              // Already sent to the lab via "Order Now" — real orders, shown read-only,
              // never re-added to the editable draft list below (that would duplicate them).
              const alreadyOrdered = relevant.filter((inv: any) => inv.committedEarly);
              if (alreadyOrdered.length > 0) setOrderedInvestigations(alreadyOrdered);

              const mergedInvestigations = relevant
                .filter((inv: any) => !inv.committedEarly)
                .map((inv: any) => ({
                  serviceId: inv.serviceId || "",
                  serviceName: inv.service?.name || "",
                  urgency: inv.urgency || "ROUTINE",
                  clinicalDetails: inv.clinicalDetails || "",
                  specimenType: inv.specimenType || "",
                }));
              if (mergedInvestigations.length > 0) {
                setInvOrders(mergedInvestigations);
                // Saved text is kept as the doctor's own (it may have been edited);
                // "Refresh from notes" rebuilds it.
                if (mergedInvestigations.some((o: any) => o.clinicalDetails)) setClinicalDetailsEdited(true);
              }
            }

            if (data.admission) {
              setAdmissionWardId(data.admission.wardId || "");
            }
          });
        }
      });
    }
  }, [patientId, visitId]);

  useEffect(() => {
    // Seed exam systems state. `patient` loads asynchronously (starts null), so this
    // must merge in newly-applicable systems (female/obstetric) as they become known
    // rather than gating on "already initialized" — otherwise Pelvic/Breast/Obstetrics
    // never get added since the base systems already populated the object on mount.
    const allSystems = { ...examSystemsList, ...(patient?.gender === "FEMALE" ? femaleExamSystems : {}), ...(patient?.gender === "FEMALE" && isObstetric ? obsExamSystems : {}) };
    setSysExams(prev => {
      const next = { ...prev };
      for (const [sys, findings] of Object.entries(allSystems)) {
        if (!next[sys]) {
          next[sys] = findings.map(f => ({ label: f, present: false, details: "" }));
        }
      }
      return next;
    });
  }, [patient, isObstetric]);

  const isFemale = patient?.gender === "FEMALE";
  const isChildPatient = isPaediatric(patient?.dob);
  useEffect(() => {
    if (patient && !consultationLayout) setConsultationLayout(isPaediatric(patient.dob) ? "PAEDIATRIC" : "ADULT");
  }, [patient, consultationLayout]);
  const paediatricLayout = isChildPatient && consultationLayout === "PAEDIATRIC";

  const toggleRos = (system: string, item: string) => {
    setRos((prev) => {
      const current = prev[system] || [];
      return { ...prev, [system]: current.includes(item) ? current.filter((x) => x !== item) : [...current, item] };
    });
  };

  const handleSysExamChange = (sys: string, index: number, field: "present" | "details", value: any) => {
    setSysExams(prev => {
      const updatedSys = [...(prev[sys] || [])];
      updatedSys[index] = { ...updatedSys[index], [field]: value };
      return { ...prev, [sys]: updatedSys };
    });
  };

  const saveDraft = async () => {
    if (!encounterId) return;
    const getRecentEventStr = (label: string) => {
      const evt = recentEvents.find(e => e.label === label);
      return evt?.present ? (evt.details || "Yes") : "";
    };

    await api.patch(`/encounters/${encounterId}`, {
      consultationType, consultationPlace, historySource, isObstetric,
      consultationLayout: consultationLayout || null,
      paediatricHistory: paediatricLayout ? paedHistory : null,
      presentingComplaints: complaints,
      historyOfPresentingComplaint: hpc,
      reviewOfSystems: { ...ros, _otherBySystem: rosOther },
      ...functionalImpact,
      pastMedicalHistory: { conditions: pastConditions, other: otherMedicalConditions },
      pastSurgicalHistory: pastProcedures,
      medicationHistory: medications,
      allergyHistory: allergies,
      familyHistory,
      socialHistory,
      procedures: selectedProcedures,
      obstetricsGynHistory: isFemale ? { indexPregnancy: obsStatus.G >= 1 ? indexPregnancy : null, obsRiskFactors, pastPregComps, pastDeliveries, pastMiscarriages, gynHistory } : null,
      generalExamination: generalExam,
      cardiovascularExam: sysExams["Cardiovascular"] || null,
      respiratoryExam: sysExams["Respiratory"] || null,
      abdominalExam: sysExams["Abdominal"] || null,
      neurologicalExam: sysExams["Neurological"] || null,
      musculoskeletalExam: sysExams["Musculoskeletal"] || null,
      obGynExam: isFemale ? { pelvic: sysExams["Pelvic"] || null, breast: sysExams["Breast"] || null, obstetrics: sysExams["Obstetrics"] || null } : null,
      problemList: problemList.map((p) => p.problem).filter(Boolean),
      differentialDiagnoses: differentials.map((d) => d.diagnosis).filter(Boolean),
      managementPlan: (() => {
        const base = managementPlanList.map((p) => p.plan).filter(Boolean).join("\n");
        if (!vitalsFrequency) return base;
        const map: Record<string, string> = {
          "15m": "Quarter-hourly (15 mins)",
          "30m": "Half-hourly (30 mins)",
          "1h": "1 Hourly", "2h": "2 Hourly", "4h": "4 Hourly",
          "6h": "6 Hourly", "8h": "8 Hourly", "12h": "12 Hourly", "24h": "Once Daily"
        };
        const tag = `[VITALS_FREQ:${vitalsFrequency}]`;
        const label = `📊 Vitals Monitoring: ${map[vitalsFrequency] || vitalsFrequency}`;
        return `${tag} ${label}${base ? `\n${base}` : ""}`;
      })(),
      recentHospitalVisit: getRecentEventStr("Hospital visits / admissions"),
      selfMedication: getRecentEventStr("Self-medication"),
      herbalMedications: getRecentEventStr("Herbal / traditional medications"),
      recentProcedures: getRecentEventStr("Recent procedures"),
      trauma: getRecentEventStr("Trauma"),
      travelHistory: getRecentEventStr("Travel history"),
      gravida: isFemale ? obsStatus.G : null,
      para: isFemale ? obsStatus.P : null,
      abortions: isFemale ? obsStatus.A : null,
      livingChildren: isFemale ? obsStatus.L : null,
    });
  };

  // Check for cached local draft on load
  useEffect(() => {
    if (!patientId || !visitId) return;
    const key = `emr_draft_encounter_${patientId}_${visitId}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const age = Date.now() - parsed.timestamp;
        if (age < 24 * 60 * 60 * 1000) {
          setCachedDraftData(parsed);
          setShowRestoreBanner(true);
        } else {
          localStorage.removeItem(key);
        }
      } catch (e) {
        console.error("Failed to parse cached draft", e);
      }
    }
  }, [patientId, visitId]);

  // Auto-save form inputs to localStorage on state changes
  useEffect(() => {
    if (!patientId || !visitId) return;
    
    // Check if there is any meaningful unsaved data to prevent backing up an empty draft
    const hasData = hpc || 
                    complaints.some(c => c.complaint) || 
                    rxLines.some(l => l.drugItemId) ||
                    invOrders.some(o => o.serviceId) ||
                    radOrders.some(o => o.serviceId) ||
                    selectedProcedures.length > 0 ||
                    problemList.some(p => p.problem) ||
                    differentials.some(d => d.diagnosis);

    if (!hasData) return;

    const backup = {
      timestamp: Date.now(),
      consultationType,
      consultationPlace,
      historySource,
      isObstetric,
      consultationLayout,
      paedHistory,
      complaints,
      hpc,
      ros,
      functionalImpact,
      recentEvents,
      obsStatus,
      indexPregnancy,
      obsRiskFactors,
      pastPregComps,
      pastDeliveries,
      pastMiscarriages,
      gynHistory,
      pastConditions,
      otherMedicalConditions,
      pastProcedures,
      medications,
      allergies,
      familyHistory,
      socialHistory,
      generalExam,
      sysExams,
      problemList,
      differentials,
      managementPlanList,
      rxLines,
      invOrders,
      clinicalDetailsEdited,
      radOrders,
      selectedProcedures,
      admissionWardId
    };

    localStorage.setItem(`emr_draft_encounter_${patientId}_${visitId}`, JSON.stringify(backup));
  }, [
    patientId, visitId, consultationType, consultationPlace, historySource, isObstetric, consultationLayout, paedHistory,
    complaints, hpc, ros, functionalImpact, recentEvents, obsStatus, indexPregnancy,
    obsRiskFactors, pastPregComps, pastDeliveries, pastMiscarriages, gynHistory,
    pastConditions, otherMedicalConditions, pastProcedures, medications, allergies, familyHistory, socialHistory,
    generalExam, sysExams, problemList, differentials, managementPlanList, rxLines,
    invOrders, radOrders, selectedProcedures, admissionWardId
  ]);

  const handleRestoreDraft = () => {
    if (!cachedDraftData) return;
    const data = cachedDraftData;

    if (data.consultationType) setConsultationType(data.consultationType);
    if (data.consultationPlace) setConsultationPlace(data.consultationPlace);
    if (data.historySource) setHistorySource(data.historySource);
    if (data.isObstetric !== undefined) setIsObstetric(data.isObstetric);
    if (data.consultationLayout) setConsultationLayout(data.consultationLayout);
    if (data.paedHistory) setPaedHistory({ ...emptyPaediatricHistory(), ...data.paedHistory });
    if (data.complaints) setComplaints(data.complaints);
    if (data.hpc !== undefined) setHpc(data.hpc);
    if (data.ros) setRos(data.ros);
    if (data.functionalImpact) setFunctionalImpact(data.functionalImpact);
    if (data.recentEvents) setRecentEvents(data.recentEvents);
    if (data.obsStatus) setObsStatus(data.obsStatus);
    if (data.indexPregnancy !== undefined) setIndexPregnancy(data.indexPregnancy);
    if (data.obsRiskFactors) setObsRiskFactors(data.obsRiskFactors);
    if (data.pastPregComps) setPastPregComps(data.pastPregComps);
    if (data.pastDeliveries) setPastDeliveries(data.pastDeliveries);
    if (data.pastMiscarriages) setPastMiscarriages(data.pastMiscarriages);
    if (data.gynHistory) setGynHistory(data.gynHistory);
    if (data.pastConditions) setPastConditions(data.pastConditions);
    if (data.otherMedicalConditions !== undefined) setOtherMedicalConditions(data.otherMedicalConditions);
    if (data.pastProcedures) setPastProcedures(data.pastProcedures);
    if (data.medications !== undefined) setMedications(data.medications);
    if (data.allergies !== undefined) setAllergies(data.allergies);
    if (data.familyHistory !== undefined) setFamilyHistory(data.familyHistory);
    if (data.socialHistory !== undefined) setSocialHistory(data.socialHistory);
    if (data.generalExam) setGeneralExam(data.generalExam);
    if (data.sysExams) setSysExams(data.sysExams);
    if (data.problemList) setProblemList(data.problemList);
    if (data.differentials) setDifferentials(data.differentials);
    if (data.managementPlanList) setManagementPlanList(data.managementPlanList);
    if (data.rxLines) setRxLines(data.rxLines);
    if (data.invOrders) setInvOrders(data.invOrders);
    if (typeof data.clinicalDetailsEdited === "boolean") setClinicalDetailsEdited(data.clinicalDetailsEdited);
    if (data.radOrders) setRadOrders(data.radOrders);
    if (data.selectedProcedures) setSelectedProcedures(data.selectedProcedures);
    if (data.admissionWardId !== undefined) setAdmissionWardId(data.admissionWardId);

    setShowRestoreBanner(false);
  };

  const handleDiscardCachedDraft = () => {
    if (patientId && visitId) {
      localStorage.removeItem(`emr_draft_encounter_${patientId}_${visitId}`);
    }
    setShowRestoreBanner(false);
  };

  // Sends one investigation to the lab right now, without finishing/submitting the
  // rest of the note — for when the patient should go get a quick test done while
  // the doctor moves on to the next patient in queue, then comes back to this draft
  // once the result is in.
  const isLabService = (serviceId: string) => services.find((s) => s.id === serviceId)?.category === "LABORATORY";

  // Pre-fill the clinical details from the notes, and keep them in step while the
  // doctor hasn't edited them.
  const autoClinicalDetails = useMemo(
    () => buildLabClinicalDetails(complaints, sysExams, differentials),
    [complaints, sysExams, differentials]
  );
  useEffect(() => {
    if (clinicalDetailsEdited) return;
    const apply = <T extends { clinicalDetails?: string }>(list: T[]) =>
      list.every((o) => (o.clinicalDetails || "") === autoClinicalDetails) ? list : withClinicalDetails(list, autoClinicalDetails);
    setInvOrders(apply);
    setRadOrders(apply);
  }, [autoClinicalDetails, clinicalDetailsEdited]);

  const handleQuickOrder = async (index: number) => {
    const order = invOrders[index];
    if (!order?.serviceId || !encounterId) return;
    const clinicalDetails = clinicalDetailsOf(invOrders, radOrders).trim();
    if (!clinicalDetails) {
      toast.error("Enter the clinical details for the laboratory before ordering a test.");
      return;
    }
    if (isLabService(order.serviceId) && !order.specimenType) {
      toast.error("Select the specimen type for this test before ordering it.");
      return;
    }
    setQuickOrderingIdx(index);
    try {
      const { data } = await api.post("/investigations/quick-order", {
        encounterId,
        patientId,
        serviceId: order.serviceId,
        urgency: order.urgency,
        clinicalDetails,
        specimenType: order.specimenType || undefined,
      });
      setOrderedInvestigations((prev) => [...prev, data]);
      setInvOrders((prev) => {
        const remaining = prev.filter((_, i) => i !== index);
        return remaining.length > 0 ? remaining : [{ serviceName: "", serviceId: "", urgency: "ROUTINE", clinicalDetails }];
      });
      toast.success(`${order.serviceName || "Test"} ordered and billed to the patient's invoice`);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to send this test to the lab");
    } finally {
      setQuickOrderingIdx(null);
    }
  };

  const handleSaveDraftClick = async () => {
    if (!encounterId) return;
    setSaving(true);
    setError("");
    try {
      await saveDraft();

      // Save prescriptions (even if empty, to clear drafts if cleared).
      // quantity comes from calculatePrescriptionQuantity via updateRxLine, which is
      // strength- and form-aware (e.g. converts "500mg" against a 500mg tablet, and
      // caps liquids/creams to 1 unit) — recomputing it here from the raw dose number
      // alone would ignore drug strength entirely.
      const validRx = rxLines.filter((l) => l.drugItemId && l.doseQty);
      const mappedRx = validRx.map((l) => ({
        drugItemId: l.drugItemId,
        drugName: l.drugName,
        dose: `${l.doseQty} ${l.doseUnit}`.trim(),
        frequency: l.frequency,
        duration: `${l.durationQty} ${l.durationUnit}`.trim(),
        quantity: l.quantity,
        route: l.route,
        ...(isPaediatric(patient?.dob)
          ? { weightKgUsed: parseFloat(dosingWeight) > 0 ? parseFloat(dosingWeight) : undefined, doseOverrideReason: l.overrideReason?.trim() || undefined }
          : {}),
      }));
      const regimenLines = expandLoadingDoseRegimens(loadingDoseRegimens, pharmacyDrugs);
      await api.post("/prescriptions", { encounterId, patientId, lines: [...mappedRx, ...regimenLines] });

      // Save investigations and radiology
      const validInv = [...invOrders, ...radOrders].filter((o) => o.serviceId);
      await api.post("/investigations", { encounterId, patientId, orders: validInv.map((o) => ({ serviceId: o.serviceId, urgency: o.urgency, clinicalDetails: o.clinicalDetails, specimenType: o.specimenType })) });

      // Save admission
      await api.post("/admissions", {
        patientId,
        encounterId,
        wardId: admissionWardId || "",
        admissionDiagnosis: differentials.map((d) => d.diagnosis.trim()).filter(Boolean).join(", ") || "Pending Assessment",
        admissionType: consultationType === "Emergency" ? "Emergency" : "Elective"
      });

      if (patientId && visitId) {
        localStorage.removeItem(`emr_draft_encounter_${patientId}_${visitId}`);
      }

      router.push("/doctor");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save draft");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    // Children: doses need a weight, and any dose outside the drug's paediatric
    // limits needs a reason (the server checks the same).
    if (isPaediatric(patient?.dob)) {
      const prescribed = rxLines.filter((l) => l.drugItemId && l.doseQty);
      if (prescribed.length > 0 && !(parseFloat(dosingWeight) > 0)) {
        const msg = "Enter the child's weight (kg) used for dosing in the prescriptions section.";
        setError(msg);
        toast.error(msg);
        return;
      }
      const flagged = prescribed.find((l) => paedDoseInfo(l).warnings.length > 0 && !l.overrideReason?.trim());
      if (flagged) {
        const msg = `${flagged.drugName}: ${paedDoseInfo(flagged).warnings.join("; ")}. Correct the dose or give a reason.`;
        setError(msg);
        toast.error(msg);
        return;
      }
    }
    if (consultationTypeRequired && !consultationType) {
      const msg = "Please select a Consultation Type before submitting.";
      setError(msg);
      toast.error(msg);
      setActiveTab(0);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const validDifferentials = differentials.map((d) => d.diagnosis).filter(Boolean);
    if (validDifferentials.length === 0) {
      const msg = "Please add at least one differential diagnosis before submitting.";
      setError(msg);
      toast.error(msg);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Not a native <form>, so the inputs' `required` attribute has no effect —
    // enforce it here instead, same as the checks above.
    if (scheduleFollowUp && (!followUpDate || !followUpTime || !followUpReason)) {
      const msg = "Please fill in the follow-up date, time, and reason, or uncheck Schedule Follow-up Appointment.";
      setError(msg);
      toast.error(msg);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Clinical details are required on every test request (the server enforces it too).
    if (missingClinicalDetails(invOrders, radOrders)) {
      const msg = "Please enter the clinical details for the laboratory — required whenever tests are requested.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (missingSpecimenType(invOrders, isLabService)) {
      const msg = "Please select the specimen type for every laboratory test.";
      setError(msg);
      toast.error(msg);
      return;
    }

    if (!encounterId) return;
    setSubmitting(true);
    setError("");
    try {
      await saveDraft();

      // Create prescriptions. quantity comes from calculatePrescriptionQuantity via
      // updateRxLine, which is strength- and form-aware (e.g. converts "500mg" against
      // a 500mg tablet, and caps liquids/creams to 1 unit) — recomputing it here from
      // the raw dose number alone would ignore drug strength entirely.
      const validRx = rxLines.filter((l) => l.drugItemId && l.doseQty);
      const mappedRx = validRx.map((l) => ({
        drugItemId: l.drugItemId,
        drugName: l.drugName,
        dose: `${l.doseQty} ${l.doseUnit}`.trim(),
        frequency: l.frequency,
        duration: `${l.durationQty} ${l.durationUnit}`.trim(),
        quantity: l.quantity,
        route: l.route,
        ...(isPaediatric(patient?.dob)
          ? { weightKgUsed: parseFloat(dosingWeight) > 0 ? parseFloat(dosingWeight) : undefined, doseOverrideReason: l.overrideReason?.trim() || undefined }
          : {}),
      }));
      const regimenLines = expandLoadingDoseRegimens(loadingDoseRegimens, pharmacyDrugs);
      await api.post("/prescriptions", { encounterId, patientId, lines: [...mappedRx, ...regimenLines] });

      // Create investigations and radiology
      const validInv = [...invOrders, ...radOrders].filter((o) => o.serviceId);
      await api.post("/investigations", { encounterId, patientId, orders: validInv.map((o) => ({ serviceId: o.serviceId, urgency: o.urgency, clinicalDetails: o.clinicalDetails, specimenType: o.specimenType })) });

      // Create admission if selected
      await api.post("/admissions", {
        patientId,
        encounterId,
        wardId: admissionWardId || "",
        admissionDiagnosis: differentials.map((d) => d.diagnosis.trim()).filter(Boolean).join(", ") || "Pending Assessment",
        admissionType: consultationType === "Emergency" ? "Emergency" : "Elective"
      });

      await api.post(`/encounters/${encounterId}/submit`);

      if (scheduleFollowUp && followUpDate && followUpTime) {
        const dateTime = new Date(`${followUpDate}T${followUpTime}`);
        await api.post("/appointments", {
          patientId,
          doctorId: null, // Unassigned — reception/scheduling allocates on the day
          date: dateTime.toISOString(),
          reason: followUpReason || "Follow-up",
          notes: `Follow-up from consultation.\n\n[SCHEDULER_ID:${user?.id}]\n[SCHEDULER_NAME:Dr. ${user?.firstName} ${user?.lastName}]`
        });
      }

      if (patientId && visitId) {
        localStorage.removeItem(`emr_draft_encounter_${patientId}_${visitId}`);
      }
      queryClient.invalidateQueries();
      router.push("/doctor");
    } catch (err: any) {
      const msg = err.response?.data?.error || "Failed to submit encounter";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // "Paediatric History" is index 7 (rendering is keyed by index) but shown after Review of Systems.
  const tabs = ["Encounter Info", "Complaints & HPC", "Review of Systems", "OB/GYN History", "Past History", "Examination", "Assessment & Plan", "Paediatric History"];
  const tabOrder = ["Encounter Info", "Complaints & HPC", "Review of Systems", "Paediatric History", "OB/GYN History", "Past History", "Examination", "Assessment & Plan"];
  // OB/GYN only for female patients in the adult layout; Paediatric History only in the paediatric layout.
  const visibleTabs = tabOrder.filter(t => (t !== "OB/GYN History" || (isFemale && !paediatricLayout)) && (t !== "Paediatric History" || paediatricLayout));

  const currentVisibleIdx = visibleTabs.indexOf(tabs[activeTab]);
  const isFirstTab = currentVisibleIdx === 0;
  const isFinalTab = tabs[activeTab] === "Assessment & Plan";

  const handleNext = () => {
    if (currentVisibleIdx < visibleTabs.length - 1) {
      const nextTabName = visibleTabs[currentVisibleIdx + 1];
      setActiveTab(tabs.indexOf(nextTabName));
    }
  };

  const handlePrev = () => {
    if (currentVisibleIdx > 0) {
      const prevTabName = visibleTabs[currentVisibleIdx - 1];
      setActiveTab(tabs.indexOf(prevTabName));
    }
  };

  return (
    <>
      <TopBar title="Clinical Consultation Note" subtitle={`New Encounter${consultationType ? ` — ${consultationType}` : ""}`} />
      <div className="page-content page-with-bottom-bar">
        <DebtBanner patientId={patientId} />

        {error && (
          <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            ⚠️ {error}
          </div>
        )}

        {patient && (
          <div className="glass" style={{ padding: "16px 20px", marginBottom: 20, display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center" }}>
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Patient</div>
              <div style={{ fontWeight: 700, fontSize: "1.2rem", color: "var(--teal-400)" }}>
                👤 {patient.firstName} {patient.lastName}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
                {patient.hospitalNumber} • {patient.gender} • {formatAge(patient.dob, { estimated: patient.dobEstimated })}
              </div>
            </div>
            {patient.phone && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Phone</div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{patient.phone}</div>
              </div>
            )}
            {patient.paymentType && (
              <div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Scheme / Payment</div>
                <span className="badge badge-teal" style={{ marginTop: 4, display: "inline-block" }}>{patient.paymentType}</span>
              </div>
            )}
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center" }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowHistoryModal(true)}>
                📖 View Medical History
              </button>
            </div>
          </div>
        )}

        {/* Paediatric / adult layout switch — children only */}
        {isChildPatient && consultationLayout && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 16, padding: "10px 16px", borderRadius: "var(--radius-md)", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.25)", fontSize: "0.85rem" }}>
            <span>
              🧒 <strong>{formatAge(patient?.dob, { estimated: patient?.dobEstimated })} — {consultationLayout === "PAEDIATRIC" ? "paediatric consultation layout" : "adult consultation layout"}</strong>
              <span style={{ color: "var(--text-muted)" }}> · weight-based dosing and child vital-sign ranges apply either way</span>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const next = consultationLayout === "PAEDIATRIC" ? "ADULT" : "PAEDIATRIC";
                setConsultationLayout(next);
                if ((next === "ADULT" && tabs[activeTab] === "Paediatric History") || (next === "PAEDIATRIC" && tabs[activeTab] === "OB/GYN History")) setActiveTab(0);
              }}
            >
              {consultationLayout === "PAEDIATRIC" ? "Switch to adult layout" : "Switch to paediatric layout"}
            </button>
          </div>
        )}

        {/* Vital Signs Summary Banner — colours use the normal ranges for the patient's age */}
        {currentVitals && (() => {
          const vFlags = vitalFlags(currentVitals, patient?.dob);
          const vRanges = vitalRangesForAge(patient?.dob);
          const flagColor = (k: keyof typeof vFlags) => (vFlags[k] ? "var(--red-400)" : "inherit");
          const flagNote = (k: keyof typeof vFlags, r?: { min: number; max: number }) =>
            vFlags[k] && r ? <span style={{ display: "block", fontSize: "0.68rem", color: "var(--red-400)", fontWeight: 600 }}>{vFlags[k] === "HIGH" ? "↑" : "↓"} normal {r.min}–{r.max}</span> : null;
          const pewsLevelColor = currentVitals.pewsScore == null ? "" : currentVitals.pewsScore >= 5 ? "var(--red-400)" : currentVitals.pewsScore === 4 ? "#fb923c" : currentVitals.pewsScore === 3 ? "var(--amber-400)" : "var(--green-400)";
          return (
          <div className="glass" style={{ padding: "14px 20px", marginBottom: 24, borderLeft: "4px solid var(--teal-500)", background: "rgba(20,184,166,0.06)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.05em", display: "flex", alignItems: "center", gap: 6 }}>
                🩺 Patient Vital Signs
              </div>
              {currentVitals.createdAt && (
                <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                  Recorded: {new Date(currentVitals.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ({new Date(currentVitals.createdAt).toLocaleDateString()})
                </div>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 20, fontSize: "0.88rem" }}>
              {(currentVitals.bloodPressureSystolic || currentVitals.bloodPressureDiastolic) && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Blood Pressure</span>
                  <strong style={{ color: flagColor("bloodPressureSystolic") }}>
                    {currentVitals.bloodPressureSystolic ?? "—"}/{currentVitals.bloodPressureDiastolic ?? "—"} mmHg
                  </strong>
                  {flagNote("bloodPressureSystolic", vRanges.systolicBp)}
                </div>
              )}
              {currentVitals.pulseRate != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Pulse Rate</span>
                  <strong style={{ color: flagColor("pulseRate") }}>
                    {currentVitals.pulseRate} bpm
                  </strong>
                  {flagNote("pulseRate", vRanges.heartRate)}
                </div>
              )}
              {currentVitals.temperature != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Temperature</span>
                  <strong style={{ color: flagColor("temperature") }}>
                    {currentVitals.temperature} °C
                  </strong>
                </div>
              )}
              {currentVitals.spo2 != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>SpO₂</span>
                  <strong style={{ color: flagColor("spo2") }}>
                    {currentVitals.spo2} %
                  </strong>
                </div>
              )}
              {currentVitals.respiratoryRate != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Resp. Rate</span>
                  <strong style={{ color: flagColor("respiratoryRate") }}>{currentVitals.respiratoryRate} /min</strong>
                  {flagNote("respiratoryRate", vRanges.respiratoryRate)}
                </div>
              )}
              {(currentVitals.weight != null || currentVitals.height != null) && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Weight / Height / BMI</span>
                  <strong>
                    {currentVitals.weight ? `${currentVitals.weight}kg` : "—"} / {currentVitals.height ? `${currentVitals.height}cm` : "—"}
                    {currentVitals.bmi ? ` (${currentVitals.bmi} kg/m²)` : ""}
                  </strong>
                </div>
              )}
              {currentVitals.headCircumference != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Head Circ.</span>
                  <strong>{currentVitals.headCircumference} cm</strong>
                </div>
              )}
              {currentVitals.muac != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>MUAC</span>
                  <strong style={{ color: muacStatus(currentVitals.muac)?.level === "SAM" ? "var(--red-400)" : muacStatus(currentVitals.muac)?.level === "MAM" ? "var(--amber-400)" : "inherit" }}>
                    {currentVitals.muac} cm{muacStatus(currentVitals.muac)?.level !== "NORMAL" ? ` (${muacStatus(currentVitals.muac)?.level})` : ""}
                  </strong>
                </div>
              )}
              {currentVitals.pewsScore != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>PEWS</span>
                  <strong style={{ color: pewsLevelColor }}>{currentVitals.pewsScore}/9</strong>
                </div>
              )}
              {currentVitals.bloodGlucose != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Blood Glucose</span>
                  <strong>{currentVitals.bloodGlucose} mg/dL</strong>
                </div>
              )}
              {currentVitals.painScore != null && Number(currentVitals.painScore) > 0 && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>Pain Score</span>
                  <strong style={{ color: Number(currentVitals.painScore) >= 7 ? "var(--red-400)" : "var(--amber-400)" }}>{currentVitals.painScore}/10</strong>
                </div>
              )}
              {currentVitals.gcs != null && (
                <div>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", display: "block", textTransform: "uppercase" }}>GCS</span>
                  <strong>{currentVitals.gcs}/15</strong>
                </div>
              )}
            </div>
            {currentVitals.notes && (
              <div style={{ marginTop: 8, paddingTop: 6, borderTop: "1px dashed rgba(255,255,255,0.08)", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                📝 <strong>Nurse Notes:</strong> {currentVitals.notes}
              </div>
            )}
          </div>
          );
        })()}

        {/* WHO growth charts — children under 16 */}
        {patient?.id && isPaediatric(patient?.dob) && (
          <details className="glass" style={{ padding: "14px 20px", marginBottom: 24, borderLeft: "4px solid var(--teal-500)" }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.85rem", color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              📈 Growth charts (WHO)
            </summary>
            <div style={{ marginTop: 12 }}>
              <GrowthCharts patientId={patient.id} />
            </div>
          </details>
        )}
        {patient?.id && isPaediatric(patient?.dob) && (
          <details className="glass" style={{ padding: "14px 20px", marginBottom: 24, borderLeft: "4px solid var(--teal-500)" }}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.85rem", color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              💉 Immunisations (recorded by nurses)
            </summary>
            <div style={{ marginTop: 12 }}>
              <ImmunisationPanel patientId={patient.id} />
            </div>
          </details>
        )}

        {showRestoreBanner && cachedDraftData && (
          <div className="glass" style={{ padding: "14px 20px", marginBottom: 24, borderLeft: "4px solid var(--amber-500)", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", background: "rgba(245,158,11,0.06)" }}>
            <span style={{ fontSize: "1.2rem" }}>⚠️</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: "var(--amber-400)", fontSize: "0.9rem" }}>Unsaved Changes Detected</div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
                We found an unsaved backup of this form from {new Date(cachedDraftData.timestamp).toLocaleTimeString()} ({new Date(cachedDraftData.timestamp).toLocaleDateString()}) due to an unexpected exit.
              </div>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  background: "linear-gradient(135deg, var(--amber-400), #d97706)",
                  color: "#0f172a",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  padding: "8px 14px",
                  border: "none",
                  borderRadius: "var(--radius-sm)",
                  cursor: "pointer"
                }}
                onClick={handleRestoreDraft}
              >
                ⚡ Restore Draft
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{
                  fontSize: "0.8rem",
                  padding: "8px 14px",
                  border: "1px solid var(--border-color)",
                  borderRadius: "var(--radius-sm)",
                  cursor: "pointer"
                }}
                onClick={handleDiscardCachedDraft}
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Tab Bar */}
        <div style={{ display: "flex", gap: 8, marginBottom: 20, overflowX: "auto", padding: "4px 4px 12px 4px", maxWidth: "100%" }}>
          {visibleTabs.map((tab) => {
            const i = tabs.indexOf(tab);
            return (
              <button key={tab} type="button" onClick={() => setActiveTab(i)} style={{ flexShrink: 0, padding: "8px 16px", borderRadius: "var(--radius-md)", border: `1px solid ${activeTab === i ? "var(--teal-500)" : "var(--border-color)"}`, background: activeTab === i ? "rgba(46,74,158,0.15)" : "transparent", color: activeTab === i ? "var(--teal-400)" : "var(--text-muted)", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", transition: "all 0.15s" }}>
                {tab}
              </button>
            )
          })}
        </div>

        {/* Tab Content Area (minHeight prevents layout shaking) */}
        <div style={{ minHeight: "65vh" }}>


          {/* Tab 0 — Encounter Info */}
          {activeTab === 0 && (
            <Section title="Encounter Information" icon="📋">
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
                <div>
                  <label className="form-label">
                    Consultation Type{consultationTypeRequired && <span style={{ color: "var(--red-400)" }}> *</span>}
                  </label>
                  <SearchableSelect className="form-control" value={consultationType} onChange={(e) => setConsultationType(e.target.value)}>
                    <option value="">— Select —</option>
                    {services.filter(s => s.category === "CONSULTATION").map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} (₦{Number(s.price).toLocaleString()})
                      </option>
                    ))}
                    {consultationType && !services.some(s => s.id === consultationType) && (
                      <option value={consultationType}>{consultationType}</option>
                    )}
                  </SearchableSelect>
                  {!consultationTypeRequired && (
                    <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>
                      Optional — patient had a consultation encounter within the last 72 hours.
                    </div>
                  )}
                </div>
                <div>
                  <label className="form-label">Place of Consultation</label>
                  <SearchableSelect className="form-control" value={consultationPlace} onChange={(e) => setConsultationPlace(e.target.value)}>
                    <option value="CLINIC">Clinic</option>
                    <option value="EMERGENCY">Emergency Department</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Source of History</label>
                  <SearchableSelect className="form-control" value={historySource} onChange={(e) => setHistorySource(e.target.value)}>
                    <option>Patient</option>
                    <option>Relative</option>
                    <option>Referral Letter</option>
                    <option>Patient & Relative</option>
                  </SearchableSelect>
                </div>
              </div>
              <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 12 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "0.875rem" }}>
                  <input type="checkbox" checked={isObstetric} onChange={(e) => setIsObstetric(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--teal-500)" }} />
                  <span>This is an Obstetric/Gynaecological encounter</span>
                </label>
              </div>
            </Section>
          )}

          {/* Tab 1 — Complaints */}
          {activeTab === 1 && (
            <>
              <Section title="Presenting Complaints" icon="🤒">
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 200px 40px", gap: 10, marginBottom: 8, fontWeight: 600, color: "var(--text-muted)", fontSize: "0.8rem" }}>
                  <div>Complaint</div>
                  <div>Duration</div>
                  <div></div>
                </div>
                {complaints.map((c, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                    <input className="form-control" style={{ flex: 1 }} value={c.complaint} onChange={(e) => setComplaints((prev) => prev.map((x, j) => j === i ? { ...x, complaint: e.target.value } : x))} placeholder="e.g. Cough, Chest pain" />
                    <input className="form-control" style={{ width: 200 }} value={c.duration} onChange={(e) => setComplaints((prev) => prev.map((x, j) => j === i ? { ...x, duration: e.target.value } : x))} placeholder="e.g. 3 days" />
                    {complaints.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setComplaints((p) => p.filter((_, j) => j !== i))}>🗑</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setComplaints((p) => [...p, { complaint: "", duration: "" }])}>+ Add Complaint</button>
              </Section>

              <Section title="History of Presenting Complaint" icon="📝">
                <textarea className="form-control" rows={8} value={hpc} onChange={(e) => setHpc(e.target.value)} placeholder="Document the illness chronologically and in detail..." />
              </Section>

              <Section title="Functional Impact" icon="🏃">
                <div className="checkbox-group">
                  {[
                    ["reducedOralIntake", "Reduced oral intake"],
                    ["ableToAmbulate", "Able to ambulate"],
                    ["ableForADL", "Able to perform ADL"],
                    ["missingWorkSchool", "Missing work/school"],
                    ["bedBound", "Bed-bound"],
                  ].map(([key, label]) => (
                    <CheckPill key={key} label={label} checked={(functionalImpact as any)[key]} onChange={(v) => setFunctionalImpact((p) => ({ ...p, [key]: v }))} />
                  ))}
                </div>
              </Section>

              <Section title="Recent Events Before Presentation" icon="📅">
                {recentEvents.map((evt, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, width: 250, cursor: "pointer" }}>
                      <input type="checkbox" checked={evt.present} onChange={(e) => setRecentEvents(prev => prev.map((x, j) => j === i ? { ...x, present: e.target.checked } : x))} style={{ width: 16, height: 16, accentColor: "var(--teal-500)" }} />
                      <span style={{ fontSize: "0.875rem" }}>{evt.label}</span>
                    </label>
                    {evt.present && (
                      <input className="form-control" style={{ flex: 1 }} value={evt.details} onChange={(e) => setRecentEvents(prev => prev.map((x, j) => j === i ? { ...x, details: e.target.value } : x))} placeholder="Optional details..." />
                    )}
                  </div>
                ))}
              </Section>
            </>
          )}

          {/* Tab 2 — ROS */}
          {activeTab === 2 && (
            <div>
              {Object.entries(rosItems).map(([system, items]) => (
                <Section key={system} title={system} icon="🔍">
                  <div className="checkbox-group">
                    {items.map((item) => (
                      <CheckPill key={item} label={item} checked={(ros[system] || []).includes(item)} onChange={() => toggleRos(system, item)} />
                    ))}
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <label className="form-label">Others</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Any other symptom not listed above..."
                      value={rosOther[system] || ""}
                      onChange={(e) => setRosOther((prev) => ({ ...prev, [system]: e.target.value }))}
                    />
                  </div>
                </Section>
              ))}
            </div>
          )}

          {/* Tab 3 — OB/GYN History */}
          {activeTab === 7 && paediatricLayout && (
            <Section title="Paediatric History" icon="🧒">
              <PaediatricHistorySection value={paedHistory} onChange={setPaedHistory} dob={patient?.dob} />
            </Section>
          )}

          {activeTab === 3 && isFemale && !paediatricLayout && (
            <>
              <Section title="Obstetrics Status" icon="🤰">
                <div style={{ display: "flex", gap: 16, marginBottom: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span>Gravidity (G):</span><input type="number" className="form-control" style={{ width: 80 }} value={obsStatus.G} onChange={(e) => setObsStatus(p => ({ ...p, G: parseInt(e.target.value) || 0 }))} min={0} /></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span>Parity (P):</span><input type="number" className="form-control" style={{ width: 80 }} value={obsStatus.P} onChange={(e) => setObsStatus(p => ({ ...p, P: parseInt(e.target.value) || 0 }))} min={0} /></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span>Abortions (A):</span><input type="number" className="form-control" style={{ width: 80 }} value={obsStatus.A} onChange={(e) => setObsStatus(p => ({ ...p, A: parseInt(e.target.value) || 0 }))} min={0} /></div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span>Living (L):</span><input type="number" className="form-control" style={{ width: 80 }} value={obsStatus.L} onChange={(e) => setObsStatus(p => ({ ...p, L: parseInt(e.target.value) || 0 }))} min={0} /></div>
                </div>
                {obsStatus.G >= 1 && (
                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>History of Index Pregnancy</label>
                    <textarea className="form-control" rows={3} value={indexPregnancy} onChange={e => setIndexPregnancy(e.target.value)} placeholder="Details of current/index pregnancy..." />
                  </div>
                )}
              </Section>

              <Section title="Past Obstetrics History" icon="👶">
                <label className="form-label" style={{ fontWeight: "bold" }}>Previous Deliveries</label>
                <div style={{ overflowX: "auto", marginBottom: 20, maxWidth: "100%" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                    <thead>
                      <tr>
                        {["Year", "Spontaneous", "Mode", "Indication", "Outcome", "Weight", "Complications", ""].map((h) => <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {pastDeliveries.map((del, i) => (
                        <tr key={i}>
                          <td style={{ padding: "6px 8px" }}><input type="number" className="form-control" value={del.year} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, year: e.target.value } : x))} placeholder="YYYY" style={{ width: 70 }} /></td>
                          <td style={{ padding: "6px 8px", textAlign: "center" }}><input type="checkbox" checked={del.spontaneousConception} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, spontaneousConception: e.target.checked } : x))} /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={del.modeOfDelivery} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, modeOfDelivery: e.target.value } : x))} placeholder="SVD/CS..." /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={del.indicationForOperative} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, indicationForOperative: e.target.value } : x))} placeholder="Indication..." /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={del.neonatalOutcome} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, neonatalOutcome: e.target.value } : x))} placeholder="Alive/..." /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={del.birthWeight} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, birthWeight: e.target.value } : x))} placeholder="kg" style={{ width: 60 }} /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={del.complications} onChange={(e) => setPastDeliveries(p => p.map((x, j) => j === i ? { ...x, complications: e.target.value } : x))} placeholder="PPH, preeclampsia..." /></td>
                          <td style={{ padding: "6px 8px" }}>{pastDeliveries.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setPastDeliveries(p => p.filter((_, j) => j !== i))}>✕</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setPastDeliveries(p => [...p, { year: "", spontaneousConception: true, modeOfDelivery: "", indicationForOperative: "", neonatalOutcome: "", birthWeight: "", complications: "" }])}>+ Add Delivery</button>
                </div>

                <label className="form-label" style={{ fontWeight: "bold" }}>Previous Miscarriages / Abortions</label>
                <div style={{ overflowX: "auto", marginBottom: 20, maxWidth: "100%" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                    <thead>
                      <tr>
                        {["Spont. Conception", "Confirmed?", "GA", "Type", "Management", "Complications", ""].map((h) => <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {pastMiscarriages.map((misc, i) => (
                        <tr key={i}>
                          <td style={{ padding: "6px 8px", textAlign: "center" }}><input type="checkbox" checked={misc.spontaneousConception} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, spontaneousConception: e.target.checked } : x))} /></td>
                          <td style={{ padding: "6px 8px", textAlign: "center" }}><input type="checkbox" checked={misc.confirmed} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, confirmed: e.target.checked } : x))} /></td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={misc.ga} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, ga: e.target.value } : x))} placeholder="Weeks" style={{ width: 70 }} /></td>
                          <td style={{ padding: "6px 8px" }}>
                            <SearchableSelect className="form-control" value={misc.type} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, type: e.target.value } : x))}>
                              <option value="spontaneous">Spontaneous</option>
                              <option value="induced">Induced</option>
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <SearchableSelect className="form-control" value={misc.management} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, management: e.target.value } : x))}>
                              <option value="none">None</option><option value="medical">Medical</option><option value="mva">MVA</option><option value="d&c">D&C</option>
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px" }}><input className="form-control" value={misc.complications} onChange={(e) => setPastMiscarriages(p => p.map((x, j) => j === i ? { ...x, complications: e.target.value } : x))} placeholder="Sepsis, bleeding..." /></td>
                          <td style={{ padding: "6px 8px" }}>{pastMiscarriages.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setPastMiscarriages(p => p.filter((_, j) => j !== i))}>✕</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => setPastMiscarriages(p => [...p, { spontaneousConception: true, confirmed: false, ga: "", type: "spontaneous", management: "none", complications: "" }])}>+ Add Miscarriage</button>
                </div>

                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Obstetric Risk Factors</label>
                    <div className="checkbox-group" style={{ flexDirection: "column" }}>
                      {[
                        ["priorCesarean", "Prior cesarean section"], ["previousPph", "Previous PPH"], ["hypertensiveDisorders", "Hypertensive disorders of pregnancy"],
                        ["gestationalDiabetes", "Gestational diabetes"], ["recurrentMiscarriage", "Recurrent miscarriage"], ["rhIncompatibility", "Rh incompatibility"],
                        ["placentaPreviaAccreta", "Placenta previa or accreta"], ["previousUterineSurgery", "Previous uterine surgery"], ["previousPerinatalDeath", "Previous perinatal death"]
                      ].map(([key, label]) => <CheckPill key={key} label={label} checked={(obsRiskFactors as any)[key]} onChange={(v) => setObsRiskFactors(p => ({ ...p, [key]: v }))} />)}
                    </div>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Past Pregnancy Complications</label>
                    <div className="checkbox-group" style={{ flexDirection: "column" }}>
                      {[
                        ["hyperemesis", "Hyperemesis"], ["anemia", "Anemia"], ["pretermLabor", "Preterm labor"], ["abruption", "Abruption"],
                        ["cervicalInsufficiency", "Cervical insufficiency"], ["multipleGestation", "Multiple gestation"], ["fetalGrowthRestriction", "Fetal growth restriction"]
                      ].map(([key, label]) => <CheckPill key={key} label={label} checked={(pastPregComps as any)[key]} onChange={(v) => setPastPregComps(p => ({ ...p, [key]: v }))} />)}
                    </div>
                  </div>
                </div>
              </Section>

              <Section title="Gynaecologic History" icon="🚺">
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Menstrual History</label>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
                      <div>
                        <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>Last Menstrual Period</label>
                        <input type="date" className="form-control" value={gynHistory.lmp} onChange={e => setGynHistory(p => ({ ...p, lmp: e.target.value }))} />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>Last Childbirth</label>
                        <input type="date" className="form-control" value={gynHistory.lastChildbirth} onChange={e => setGynHistory(p => ({ ...p, lastChildbirth: e.target.value }))} />
                      </div>
                      <input className="form-control" placeholder="Menarche age" value={gynHistory.menarcheAge} onChange={e => setGynHistory(p => ({ ...p, menarcheAge: e.target.value }))} />
                      <input className="form-control" placeholder="Cycle length (days)" value={gynHistory.cycleLength} onChange={e => setGynHistory(p => ({ ...p, cycleLength: e.target.value }))} />
                      <input className="form-control" placeholder="Duration of flow" value={gynHistory.duration} onChange={e => setGynHistory(p => ({ ...p, duration: e.target.value }))} />
                      <input className="form-control" placeholder="Amount of flow" value={gynHistory.amountOfFlow} onChange={e => setGynHistory(p => ({ ...p, amountOfFlow: e.target.value }))} />
                    </div>
                    <div className="checkbox-group" style={{ flexDirection: "column" }}>
                      {[["clots", "Clots"], ["intermenstrualBleeding", "Intermenstrual bleeding"], ["postcoitalBleeding", "Postcoital bleeding"], ["dysmenorrhea", "Dysmenorrhea"]].map(([k, l]) => <CheckPill key={k} label={l} checked={(gynHistory as any)[k]} onChange={v => setGynHistory(p => ({ ...p, [k]: v }))} />)}
                    </div>
                  </div>

                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Sexual & Infection History</label>
                    <div className="checkbox-group" style={{ flexDirection: "column", marginBottom: 16 }}>
                      {[["stis", "STIs"], ["partnerSymptoms", "Partner symptoms"], ["dyspareunia", "Dyspareunia"], ["priorPelvicInfections", "Prior pelvic infections"]].map(([k, l]) => <CheckPill key={k} label={l} checked={(gynHistory as any)[k]} onChange={v => setGynHistory(p => ({ ...p, [k]: v }))} />)}
                    </div>

                    <label className="form-label" style={{ fontWeight: "bold" }}>Breast History</label>
                    <div className="checkbox-group" style={{ flexDirection: "column", marginBottom: 8 }}>
                      {[["breastLumps", "Lumps"], ["breastPain", "Pain"], ["nippleDischarge", "Nipple discharge"], ["breastSkinChanges", "Skin changes"], ["familyHistoryCancer", "Family history of breast/ovarian cancer"]].map(([k, l]) => <CheckPill key={k} label={l} checked={(gynHistory as any)[k]} onChange={v => setGynHistory(p => ({ ...p, [k]: v }))} />)}
                    </div>
                    <input className="form-control" placeholder="Prior imaging details..." value={gynHistory.priorImaging} onChange={e => setGynHistory(p => ({ ...p, priorImaging: e.target.value }))} />
                  </div>

                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Cervical Screening</label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <input className="form-control" placeholder="Last Pap smear / HPV test date & result" value={gynHistory.lastPapSmear} onChange={e => setGynHistory(p => ({ ...p, lastPapSmear: e.target.value }))} />
                      <input className="form-control" placeholder="Cervical treatment" value={gynHistory.cervicalTreatment} onChange={e => setGynHistory(p => ({ ...p, cervicalTreatment: e.target.value }))} />
                      <input className="form-control" placeholder="Follow-up details" value={gynHistory.followUp} onChange={e => setGynHistory(p => ({ ...p, followUp: e.target.value }))} />
                    </div>
                    <div className="checkbox-group" style={{ marginTop: 8 }}>
                      <CheckPill label="Prior abnormal results" checked={gynHistory.priorAbnormalResults} onChange={v => setGynHistory(p => ({ ...p, priorAbnormalResults: v }))} />
                      <CheckPill label="Colposcopy" checked={gynHistory.colposcopy} onChange={v => setGynHistory(p => ({ ...p, colposcopy: v }))} />
                    </div>
                  </div>

                  <div>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Menopausal History</label>
                    <input className="form-control" placeholder="Age at menopause" style={{ marginBottom: 8 }} value={gynHistory.menopauseAge} onChange={e => setGynHistory(p => ({ ...p, menopauseAge: e.target.value }))} />
                    <div className="checkbox-group" style={{ flexDirection: "column" }}>
                      {[["postmenopausalBleeding", "Postmenopausal bleeding"], ["hormoneTherapy", "Hormone therapy"], ["vaginalDryness", "Vaginal dryness"], ["vasomotorSymptoms", "Vasomotor symptoms"]].map(([k, l]) => <CheckPill key={k} label={l} checked={(gynHistory as any)[k]} onChange={v => setGynHistory(p => ({ ...p, [k]: v }))} />)}
                    </div>
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label" style={{ fontWeight: "bold" }}>Contraception History</label>
                    {/* Saved records from before this field existed have no contraceptionHistory key. */}
                    {(gynHistory.contraceptionHistory || []).length === 0 && (
                      <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 8 }}>No contraception recorded.</div>
                    )}
                    {(gynHistory.contraceptionHistory || []).map((entry: ContraceptionEntry, i: number) => {
                      const update = (patch: Partial<ContraceptionEntry>) =>
                        setGynHistory(p => ({ ...p, contraceptionHistory: (p.contraceptionHistory || []).map((x: ContraceptionEntry, j: number) => j === i ? { ...x, ...patch } : x) }));
                      const stopped = !!entry.whenStopped && entry.whenStopped !== CONTRACEPTION_STILL_USING;
                      return (
                        <div key={i} style={{ padding: 12, marginBottom: 10, background: "rgba(0,0,0,0.1)", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                            <div>
                              <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>Method</label>
                              <SearchableSelect className="form-control" value={entry.method} onChange={e => update({ method: e.target.value })}>
                                <option value="">Select method...</option>
                                {CONTRACEPTION_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                              </SearchableSelect>
                            </div>
                            <div>
                              <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>Duration used</label>
                              <SearchableSelect className="form-control" value={entry.duration} onChange={e => update({ duration: e.target.value })}>
                                <option value="">Select duration...</option>
                                {CONTRACEPTION_DURATIONS.map(d => <option key={d} value={d}>{d}</option>)}
                              </SearchableSelect>
                            </div>
                            <div>
                              <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>When stopped</label>
                              <SearchableSelect className="form-control" value={entry.whenStopped} onChange={e => update({ whenStopped: e.target.value, ...(e.target.value === CONTRACEPTION_STILL_USING ? { reason: "", reasonOther: "" } : {}) })}>
                                <option value="">Select...</option>
                                {CONTRACEPTION_WHEN_STOPPED.map(w => <option key={w} value={w}>{w}</option>)}
                              </SearchableSelect>
                            </div>
                          </div>
                          {stopped && (
                            <div style={{ marginTop: 8 }}>
                              <label className="form-label" style={{ fontWeight: 400, fontSize: "0.78rem" }}>Reason for discontinuation</label>
                              <SearchableSelect className="form-control" value={entry.reason} onChange={e => update({ reason: e.target.value, ...(e.target.value !== CONTRACEPTION_OTHER_REASON ? { reasonOther: "" } : {}) })}>
                                <option value="">Select reason...</option>
                                {CONTRACEPTION_STOP_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                              </SearchableSelect>
                              {entry.reason === CONTRACEPTION_OTHER_REASON && (
                                <input className="form-control" style={{ marginTop: 8 }} placeholder="Specify other reason..." value={entry.reasonOther || ""} onChange={e => update({ reasonOther: e.target.value })} />
                              )}
                            </div>
                          )}
                          <div style={{ marginTop: 8, textAlign: "right" }}>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => setGynHistory(p => ({ ...p, contraceptionHistory: (p.contraceptionHistory || []).filter((_: ContraceptionEntry, j: number) => j !== i) }))}>🗑 Remove</button>
                          </div>
                        </div>
                      );
                    })}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setGynHistory(p => ({ ...p, contraceptionHistory: [...(p.contraceptionHistory || []), emptyContraceptionEntry()] }))}>+ Add Contraceptive Method</button>
                  </div>
                </div>
              </Section>
            </>
          )}

          {/* Tab 4 — Past History */}
          {activeTab === 4 && (
            <>
              <Section title="Past Medical History" icon="📒">
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <label className="form-label" style={{ marginBottom: 12 }}>Relevant Conditions</label>
                    {pastConditions.map((cond, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
                        <label style={{ display: "flex", alignItems: "center", gap: 8, width: 200, cursor: "pointer" }}>
                          <input type="checkbox" checked={cond.present} onChange={(e) => setPastConditions(prev => prev.map((x, j) => j === i ? { ...x, present: e.target.checked } : x))} style={{ width: 16, height: 16, accentColor: "var(--teal-500)" }} />
                          <span style={{ fontSize: "0.875rem" }}>{cond.label}</span>
                        </label>
                        {cond.present && (
                          <input className="form-control" style={{ flex: 1 }} value={cond.details} onChange={(e) => setPastConditions(prev => prev.map((x, j) => j === i ? { ...x, details: e.target.value } : x))} placeholder="Optional details (e.g. date of diagnosis, meds)..." />
                        )}
                      </div>
                    ))}
                    <div style={{ marginTop: 8 }}>
                      <label className="form-label" style={{ marginBottom: 8 }}>Other Medical Conditions</label>
                      <textarea className="form-control" rows={3} value={otherMedicalConditions} onChange={(e) => setOtherMedicalConditions(e.target.value)} placeholder="Enter any other medical conditions not listed above..." />
                    </div>
                  </div>
                </div>
              </Section>

              <Section title="Past Surgical / Procedure History" icon="🔪">
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 150px 1fr 40px", gap: 10, marginBottom: 8, fontWeight: 600, color: "var(--text-muted)", fontSize: "0.8rem" }}>
                  <div>Procedure / Condition</div>
                  <div>Date</div>
                  <div>Treatment / Details</div>
                  <div></div>
                </div>
                {pastProcedures.map((proc, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                    <input className="form-control" style={{ flex: 1 }} value={proc.procedure} onChange={(e) => setPastProcedures((prev) => prev.map((x, j) => j === i ? { ...x, procedure: e.target.value } : x))} placeholder="Procedure" />
                    <input type="date" className="form-control" style={{ width: 150 }} value={proc.date} onChange={(e) => setPastProcedures((prev) => prev.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} />
                    <input className="form-control" style={{ flex: 1 }} value={proc.treatment} onChange={(e) => setPastProcedures((prev) => prev.map((x, j) => j === i ? { ...x, treatment: e.target.value } : x))} placeholder="Treatment / Details" />
                    {pastProcedures.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setPastProcedures((p) => p.filter((_, j) => j !== i))}>✕</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPastProcedures((p) => [...p, { procedure: "", date: "", treatment: "" }])}>+ Add Procedure</button>
              </Section>

              <Section title="Medication & Allergy History" icon="💊">
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  <div>
                    <label className="form-label">Current Medications</label>
                    <textarea className="form-control" rows={4} value={medications} onChange={(e) => setMedications(e.target.value)} placeholder="Drug | Dose | Frequency | Duration" />
                  </div>
                  <div>
                    <label className="form-label">Allergy History</label>
                    <textarea className="form-control" rows={4} value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="Drug / food / environmental allergies and reactions..." />
                  </div>
                </div>
              </Section>

              <Section title="Family & Social History" icon="👨‍👩‍👧">
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                  <div>
                    <label className="form-label">Family History</label>
                    <textarea className="form-control" rows={4} value={familyHistory} onChange={(e) => setFamilyHistory(e.target.value)} placeholder="HTN, DM, Stroke, Heart disease, SCD, Cancer, similar illness..." />
                  </div>
                  <div>
                    <label className="form-label">Social History</label>
                    <textarea className="form-control" rows={4} value={socialHistory} onChange={(e) => setSocialHistory(e.target.value)} placeholder="Occupation, education, smoking, alcohol, recreational drugs, sexual history..." />
                  </div>
                </div>
              </Section>
            </>
          )}

          {/* Tab 5 — Examination */}
          {activeTab === 5 && (
            <>
              <Section title="General Examination" icon="🩺">
                <div className="checkbox-group" style={{ marginBottom: 16 }}>
                  {[["conscious", "Conscious"], ["alert", "Alert"], ["oriented", "Oriented to T/P/P"], ["pallor", "Pallor"], ["jaundice", "Jaundice"], ["cyanosis", "Cyanosis"], ["clubbing", "Clubbing"], ["pedalEdema", "Pedal Oedema"], ["lymphadenopathy", "Lymphadenopathy"]].map(([k, l]) => (
                    <CheckPill key={k} label={l} checked={(generalExam as any)[k]} onChange={(v) => setGeneralExam((p) => ({ ...p, [k]: v }))} />
                  ))}
                </div>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
                  {[["distress", ["no distress", "mild distress", "moderate distress", "severe distress", "respiratory distress"]], ["appearance", ["not ill-looking", "acutely ill-looking", "chronically ill-looking"]], ["hydration", ["well hydrated", "mildly dehydrated", "moderately dehydrated", "severely dehydrated"]], ["nutrition", ["well nourished", "undernourished", "cachectic", "obese"]]].map(([key, opts]) => (
                    <div key={key as string}>
                      <label className="form-label">{(key as string).charAt(0).toUpperCase() + (key as string).slice(1)}</label>
                      <SearchableSelect className="form-control" value={(generalExam as any)[key as string]} onChange={(e) => setGeneralExam((p) => ({ ...p, [key as string]: e.target.value }))}>
                        {(opts as string[]).map((o) => <option key={o} value={o}>{o}</option>)}
                      </SearchableSelect>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="Fractures / Injuries" icon="🦴">
                {noteFractures.length === 0 && (
                  <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 12 }}>No fractures charted on this note.</div>
                )}
                {noteFractures.map((f) => (
                  <div key={f.id} style={{ padding: "10px 12px", border: "1px solid var(--border-color)", borderRadius: 6, marginBottom: 8 }}>
                    <strong>{f.anatomicalSite}</strong> — {f.fractureType}
                    <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginLeft: 8 }}>
                      {f.isOpen ? "· Open " : ""}{f.isDisplaced ? "· Displaced " : ""}· {f.managementType === "SURGICAL" ? "Surgical" : "Conservative"}
                    </span>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                      Injured {new Date(f.injuryDateTime).toLocaleString()} · Healing: {f.healingStatus || "not yet recorded"}
                    </div>
                  </div>
                ))}

                {user?.role === "DOCTOR" && encounterId && !showFractureForm && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowFractureForm(true)}>+ Chart fracture</button>
                )}
                {showFractureForm && encounterId && patient && (
                  <div style={{ marginTop: 12 }}>
                    <FractureChartForm
                      patientId={patient.id}
                      encounterId={encounterId}
                      onSaved={() => {
                        setShowFractureForm(false);
                        queryClient.invalidateQueries({ queryKey: ["encounter-fractures", encounterId] });
                        queryClient.invalidateQueries({ queryKey: ["patient-fractures", patient.id] });
                      }}
                      onCancel={() => setShowFractureForm(false)}
                    />
                  </div>
                )}

                {priorFractures.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-muted)", marginBottom: 8 }}>Prior fractures for this patient</div>
                    {priorFractures.map((f) => (
                      <div key={f.id} style={{ fontSize: "0.85rem", padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                        {f.anatomicalSite} — {f.fractureType} · {new Date(f.injuryDateTime).toLocaleDateString()} · Healing: {f.healingStatus || "not yet recorded"}
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              {Object.keys(sysExams).map((sys) => (
                <Section key={sys} title={`${sys} Examination`} icon="🔬">
                  {sysExams[sys].map((finding, index) => (
                    <div key={index} style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, width: 300, cursor: "pointer" }}>
                        <input type="checkbox" checked={finding.present} onChange={(e) => handleSysExamChange(sys, index, "present", e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--teal-500)" }} />
                        <span style={{ fontSize: "0.875rem" }}>{finding.label}</span>
                      </label>
                      {finding.present && finding.label === FHR_FINDING_LABEL ? (
                        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <input
                            type="number"
                            min={0}
                            max={300}
                            className="form-control"
                            style={{ width: 120 }}
                            value={finding.details.replace(/\s*bpm$/i, "")}
                            onChange={(e) => handleSysExamChange(sys, index, "details", e.target.value ? `${e.target.value} bpm` : "")}
                            placeholder="e.g. 140"
                          />
                          <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>bpm</span>
                          {(() => {
                            const bpm = parseInt(finding.details, 10);
                            if (isNaN(bpm) || (bpm >= 110 && bpm <= 160)) return null;
                            return <span style={{ fontSize: "0.78rem", color: "var(--amber-400)" }}>⚠️ Outside the normal range (110–160 bpm)</span>;
                          })()}
                        </div>
                      ) : finding.present && (
                        <input className="form-control" style={{ flex: 1 }} value={finding.details} onChange={(e) => handleSysExamChange(sys, index, "details", e.target.value)} placeholder="Optional details..." />
                      )}
                    </div>
                  ))}
                  <div style={{ marginTop: 12 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                      setSysExams(prev => {
                        const updated = [...prev[sys], { label: "Other finding", present: true, details: "" }];
                        return { ...prev, [sys]: updated };
                      });
                    }}>+ Add Custom Finding</button>
                  </div>
                </Section>
              ))}
            </>
          )}

          {/* Tab 6 — Assessment & Plan (includes Procedures, Prescriptions, and Investigations) */}
          {activeTab === 6 && (
            <>
              <Section title="Problem List" icon="📌">
                {problemList.map((p, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                    <input className="form-control" value={p.problem} onChange={(e) => setProblemList((prev) => prev.map((x, j) => j === i ? { problem: e.target.value } : x))} placeholder={`Problem ${i + 1}`} />
                    {problemList.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setProblemList((p) => p.filter((_, j) => j !== i))}>🗑</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setProblemList((p) => [...p, { problem: "" }])}>+ Add Problem</button>
              </Section>

              <Section title="Differential Diagnoses" icon="🧠">
                {differentials.map((d, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                    <input className="form-control" value={d.diagnosis} onChange={(e) => setDifferentials((prev) => prev.map((x, j) => j === i ? { diagnosis: e.target.value } : x))} placeholder={`Differential ${i + 1}`} />
                    {differentials.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setDifferentials((p) => p.filter((_, j) => j !== i))}>🗑</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDifferentials((p) => [...p, { diagnosis: "" }])}>+ Add Differential</button>
              </Section>

              {isPaediatric(patient?.dob) && (
                <Section title="IV Fluids Calculator (child)" icon="💧">
                  <FluidCalculator
                    dob={patient?.dob}
                    defaultWeightKg={parseFloat(dosingWeight) || currentVitals?.weight || null}
                    onAddToPlan={(text) => setManagementPlanList((prev) => {
                      const filled = prev.filter((x) => x.plan.trim());
                      return [...filled, { plan: text }];
                    })}
                  />
                </Section>
              )}
              <Section title="Management Plan" icon="📋">
                <div style={{ marginBottom: 16, background: "rgba(0,0,0,0.1)", padding: 14, borderRadius: 8, border: "1px solid var(--border-color)" }}>
                  <label className="form-label" style={{ fontWeight: 600, color: "var(--teal-400)", marginBottom: 6 }}>
                    📊 Vital Signs Monitoring Frequency
                  </label>
                  <SearchableSelect
                    className="form-control"
                    value={vitalsFrequency}
                    onChange={(e) => setVitalsFrequency(e.target.value)}
                    style={{ maxWidth: 360 }}
                  >
                    <option value="">Routine (As needed)</option>
                    <option value="15m">⚡ Quarter-hourly (Every 15 mins)</option>
                    <option value="30m">⚡ Half-hourly (Every 30 mins)</option>
                    <option value="1h">⏱️ 1 Hourly (Every 1 hour)</option>
                    <option value="2h">⏱️ 2 Hourly (Every 2 hours)</option>
                    <option value="4h">⏱️ 4 Hourly (Every 4 hours)</option>
                    <option value="6h">⏱️ 6 Hourly (Every 6 hours)</option>
                    <option value="8h">⏱️ 8 Hourly (Every 8 hours)</option>
                    <option value="12h">⏱️ 12 Hourly (Every 12 hours)</option>
                    <option value="24h">📅 Once Daily (Every 24 hours)</option>
                  </SearchableSelect>
                </div>
                {managementPlanList.map((planItem, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                    <input className="form-control" value={planItem.plan} onChange={(e) => setManagementPlanList((prev) => prev.map((x, j) => j === i ? { plan: e.target.value } : x))} placeholder={`Plan ${i + 1}`} />
                    {managementPlanList.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setManagementPlanList((p) => p.filter((_, j) => j !== i))}>🗑</button>}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setManagementPlanList((p) => [...p, { plan: "" }])}>+ Add Plan</button>

                <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                  <SearchableSelect
                    className="form-control"
                    value={currentOtherServiceId}
                    onChange={(e) => setCurrentOtherServiceId(e.target.value)}
                    style={{ flex: 1 }}
                  >
                    <option value="">+ Add from services (Other)...</option>
                    {services.filter((s) => s.category === "OTHER").map((s) => (
                      <option key={s.id} value={s.id}>{s.name} {s.price ? `— ₦${Number(s.price).toLocaleString()}` : ""}</option>
                    ))}
                  </SearchableSelect>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      if (!currentOtherServiceId) return;
                      const svc = services.find((s) => s.id === currentOtherServiceId);
                      if (svc) {
                        setManagementPlanList((p) => {
                          const withoutBlank = p.filter((x) => x.plan.trim() !== "");
                          return [...withoutBlank, { plan: svc.name }];
                        });
                      }
                      setCurrentOtherServiceId("");
                    }}
                  >
                    + Add to Plan
                  </button>
                </div>
              </Section>

              <Section title="Investigation Orders" icon="🔬">
                {orderedInvestigations.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>
                      Already sent to the lab
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {orderedInvestigations.map((inv) => (
                        <div key={inv.id} style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.25)", fontSize: "0.85rem" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span>{inv.status === "COMPLETED" ? "✅" : "✓"} {inv.service?.name || "Test"}</span>
                            <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                              <span className={`badge ${inv.status === "COMPLETED" ? "badge-green" : "badge-teal"}`} style={{ fontSize: "0.7rem" }}>{inv.status}</span>
                              <span style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>{inv.urgency}</span>
                            </span>
                          </div>
                          {inv.result && (
                            <div style={{ marginTop: 6, fontSize: "0.8rem", color: "var(--teal-400)" }}>{inv.result}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <ClinicalDetailsField
                  value={clinicalDetailsOf(invOrders, radOrders)}
                  required={invOrders.some((o) => o.serviceId) || radOrders.some((o) => o.serviceId)}
                  autoFilled={!clinicalDetailsEdited}
                  onChange={(text) => {
                    setClinicalDetailsEdited(true);
                    setInvOrders((p) => withClinicalDetails(p, text));
                    setRadOrders((p) => withClinicalDetails(p, text));
                  }}
                  onRefresh={() => {
                    setClinicalDetailsEdited(false);
                    setInvOrders((p) => withClinicalDetails(p, autoClinicalDetails));
                    setRadOrders((p) => withClinicalDetails(p, autoClinicalDetails));
                  }}
                />
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem", marginBottom: 12 }}>
                    <thead>
                      <tr>
                        {["Lab Test", "Specimen", "Urgency", ""].map((h) => (
                          <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {invOrders.map((inv, i) => (
                        <tr key={i}>
                          <td style={{ padding: "6px 8px" }}>
                            <SearchableSelect className="form-control" value={inv.serviceId} onChange={(e) => {
                              const svc = services.find((s) => s.id === e.target.value);
                              setInvOrders((p) => p.map((x, j) => j === i ? { ...x, serviceId: e.target.value, serviceName: svc?.name || "", specimenType: "" } : x));
                            }}>
                              <option value="">Select lab test...</option>
                              {services.filter((s) => s.category === "LABORATORY" || s.category === "RADIOLOGY" || s.category === "ULTRASOUND").map((s) => (
                                <option key={s.id} value={s.id} disabled={invOrders.some((x, idx) => idx !== i && x.serviceId === s.id)}>{s.name} {s.price ? `— ₦${Number(s.price).toLocaleString()}` : ""}</option>
                              ))}
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px", width: 210 }}>
                            {inv.serviceId && isLabService(inv.serviceId) ? (
                              <SpecimenTypeSelect
                                value={inv.specimenType || ""}
                                onChange={(v) => setInvOrders((p) => p.map((x, j) => j === i ? { ...x, specimenType: v } : x))}
                              />
                            ) : (
                              <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{inv.serviceId ? "n/a (imaging)" : "—"}</span>
                            )}
                          </td>
                          <td style={{ padding: "6px 8px", width: 160 }}>
                            <SearchableSelect className="form-control" value={inv.urgency} onChange={(e) => setInvOrders((p) => p.map((x, j) => j === i ? { ...x, urgency: e.target.value } : x))}>
                              <option value="ROUTINE">Routine</option>
                              <option value="URGENT">Urgent</option>
                              <option value="STAT">STAT</option>
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                            <div style={{ display: "flex", gap: 6 }}>
                              {encounterId && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={!inv.serviceId || quickOrderingIdx !== null}
                                  onClick={() => handleQuickOrder(i)}
                                  title="Send this test to the lab now, without submitting the whole note"
                                >
                                  {quickOrderingIdx === i ? "Sending..." : "Order Now"}
                                </button>
                              )}
                              {invOrders.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setInvOrders((p) => p.filter((_, j) => j !== i))}>✕</button>}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInvOrders((p) => [...p, { serviceId: "", serviceName: "", urgency: "ROUTINE", clinicalDetails: clinicalDetailsOf(p, radOrders) }])}>+ Add Lab Test</button>
                <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 10, marginBottom: 0 }}>
                  "Order Now" bills that one test to the patient's invoice right away, same as any other order — useful if the patient should go pay and get it done while you see someone else. The lab still waits for payment to clear before acting on it. Everything else here stays a draft until you submit the full note.
                </p>
              </Section>

              {/* <Section title="Imaging / Radiology" icon="🩻">
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem", marginBottom: 12 }}>
                    <thead>
                      <tr>
                        {["Imaging Scan", "Urgency", ""].map((h) => (
                          <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {radOrders.map((inv, i) => (
                        <tr key={i}>
                          <td style={{ padding: "6px 8px" }}>
                            <SearchableSelect className="form-control" value={inv.serviceId} onChange={(e) => {
                              const svc = services.find((s) => s.id === e.target.value);
                              setRadOrders((p) => p.map((x, j) => j === i ? { ...x, serviceId: e.target.value, serviceName: svc?.name || "" } : x));
                            }}>
                              <option value="">Select imaging scan...</option>
                              {services.filter((s) => s.category === "RADIOLOGY").map((s) => (
                                <option key={s.id} value={s.id} disabled={radOrders.some((x, idx) => idx !== i && x.serviceId === s.id)}>{s.name} {s.price ? `— ₦${Number(s.price).toLocaleString()}` : ""}</option>
                              ))}
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px", width: 160 }}>
                            <SearchableSelect className="form-control" value={inv.urgency} onChange={(e) => setRadOrders((p) => p.map((x, j) => j === i ? { ...x, urgency: e.target.value } : x))}>
                              <option value="ROUTINE">Routine</option>
                              <option value="URGENT">Urgent</option>
                              <option value="STAT">STAT</option>
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px", width: 50 }}>
                            {radOrders.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setRadOrders((p) => p.filter((_, j) => j !== i))}>✕</button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRadOrders((p) => [...p, { serviceId: "", serviceName: "", urgency: "ROUTINE", clinicalDetails: clinicalDetailsOf(invOrders, p) }])}>+ Add Imaging Scan</button>
              </Section> */}

              <Section title="Drug Prescriptions" icon="💊">
                {isPaediatric(patient?.dob) && (
                  <PaediatricWeightBar value={dosingWeight} onChange={setDosingWeight} vitalsWeight={currentVitals?.weight ?? null} />
                )}
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                    <thead>
                      <tr>
                        {["Route", "Drug Name", "Dose", "Frequency", "Duration", ""].map((h) => (
                          <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rxLines.map((line, i) => {
                        const selectedDrug = pharmacyDrugs.find(d => d.id === line.drugItemId);
                        return (
                          <tr key={i}>
                            <td style={{ padding: "6px 8px" }}>
                              <SearchableSelect className="form-control" value={line.route} onChange={(e) => updateRxLine(i, { route: e.target.value })}>
                                {["oral", "IV", "IM", "SC", "topical", "inhalation", "sublingual", "rectal"].map((r) => <option key={r} value={r}>{r}</option>)}
                              </SearchableSelect>
                            </td>
                            <td style={{ padding: "6px 8px" }}>
                              <SearchableSelect
                                className="form-control"
                                value={line.drugItemId}
                                style={selectedDrug?.isNearExpiry ? { color: "#dc2626", fontWeight: "bold", borderColor: "#ef4444" } : undefined}
                                onChange={(e) => {
                                  const drug = pharmacyDrugs.find(d => d.id === e.target.value);
                                  if (drug?.requiresLoadingDose) {
                                    setLoadingDoseRegimens((prev) => [...prev, {
                                      regimenGroupId: crypto.randomUUID(),
                                      drugItemId: drug.id,
                                      drugName: drug.genericName,
                                      steps: [
                                        { hour: "0", doseQty: "", doseUnit: "mg", route: line.route || "IV" },
                                        { hour: "12", doseQty: "", doseUnit: "mg", route: line.route || "IV" },
                                        { hour: "24", doseQty: "", doseUnit: "mg", route: line.route || "IV" },
                                      ],
                                      maintenance: { frequency: "OD", doseQty: "", doseUnit: "mg", durationQty: "", durationUnit: "days", route: line.route || "IV" },
                                    }]);
                                    return;
                                  }
                                  updateRxLine(i, { drugItemId: e.target.value, drugName: drug?.genericName || "" });
                                }}
                              >
                                <option value="">Select drug...</option>
                                {pharmacyDrugs.map(drug => (
                                  <option
                                    key={drug.id}
                                    value={drug.id}
                                    disabled={rxLines.some((x, idx) => idx !== i && x.drugItemId === drug.id) || loadingDoseRegimens.some((r) => r.drugItemId === drug.id)}
                                    style={(drug as any).isNearExpiry ? { color: "#dc2626", fontWeight: "bold" } : undefined}
                                  >
                                    {(drug as any).isNearExpiry ? "⚠️ [NEAR EXPIRY] " : ""}
                                    {drug.brandName ? `${drug.brandName} — ${drug.genericName}` : drug.genericName} {drug.strength && `(${drug.strength})`}
                                    {(drug as any).conversionFactor ? ` [Sold per ${drug.unit}, 1 ${(drug as any).baseUnit} = ${(drug as any).conversionFactor} ${drug.unit}]` : ` [Sold per ${drug.unit || (drug as any).baseUnit}]`}
                                    {(drug as any).price ? ` — ₦${Number((drug as any).price).toLocaleString()}` : ""}
                                  </option>
                                ))}
                              </SearchableSelect>
                              {selectedDrug?.isNearExpiry && (
                                <div style={{ color: "#dc2626", fontSize: "0.72rem", fontWeight: "bold", marginTop: 2 }}>
                                  ⚠️ Near Expiry Drug Selected
                                </div>
                              )}
                            </td>
                          <td style={{ padding: "6px 8px" }}>
                            <div style={{ display: "flex", gap: 6 }}>
                              <input
                                type="number"
                                className="form-control"
                                value={line.doseQty}
                                onChange={(e) => updateRxLine(i, { doseQty: e.target.value })}
                                placeholder="e.g. 2 or 500"
                                style={{ flex: 1, minWidth: 60 }}
                              />
                              <SearchableSelect
                                className="form-control"
                                value={line.doseUnit}
                                onChange={(e) => updateRxLine(i, { doseUnit: e.target.value })}
                                style={{ width: 90, flexShrink: 0 }}
                              >
                                {["mg", "g", "ml", "IU", "tablet", "capsule", "sachets", "ampoules", "vials", "puffs", "drops", "bags"].map((u) => (
                                  <option key={u} value={u}>{u}</option>
                                ))}
                              </SearchableSelect>
                            </div>
                            {isPaediatric(patient?.dob) && line.drugItemId && (
                              <PaediatricDoseHint
                                line={line}
                                drug={pharmacyDrugs.find((d) => d.id === line.drugItemId)}
                                weightKg={parseFloat(dosingWeight) > 0 ? parseFloat(dosingWeight) : null}
                                onChange={(fields) => updateRxLine(i, fields)}
                              />
                            )}
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <SearchableSelect className="form-control" value={line.frequency} onChange={(e) => updateRxLine(i, { frequency: e.target.value })}>
                              {FREQUENCY_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                            </SearchableSelect>
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <div style={{ display: "flex", gap: 6 }}>
                              <input
                                type="number"
                                className="form-control"
                                value={line.durationQty}
                                onChange={(e) => updateRxLine(i, { durationQty: e.target.value })}
                                placeholder="5"
                                style={{ flex: 1, minWidth: 50 }}
                              />
                              <SearchableSelect
                                className="form-control"
                                value={line.durationUnit}
                                onChange={(e) => updateRxLine(i, { durationUnit: e.target.value })}
                                style={{ width: 85, flexShrink: 0 }}
                              >
                                <option value="days">days</option>
                                <option value="weeks">weeks</option>
                                <option value="months">months</option>
                                <option value="doses">doses</option>
                              </SearchableSelect>
                            </div>
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            {rxLines.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setRxLines((p) => p.filter((_, j) => j !== i))}>✕</button>}
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={() => setRxLines((p) => [...p, { drugItemId: "", drugName: "", doseQty: "", doseUnit: "mg", frequency: "", durationQty: "", durationUnit: "days", quantity: 1, route: "oral", mgPerKg: "", overrideReason: "" }])}>+ Add Drug</button>
                {loadingDoseRegimens.map((regimen, i) => (
                  <LoadingDoseScheduleEntry
                    key={regimen.regimenGroupId}
                    regimen={regimen}
                    onChange={(updated) => setLoadingDoseRegimens((p) => p.map((r, j) => (j === i ? updated : r)))}
                    onRemove={() => setLoadingDoseRegimens((p) => p.filter((_, j) => j !== i))}
                  />
                ))}
              </Section>

              <Section title="Surgical Procedures" icon="🩺">
                <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
                  <SearchableSelect className="form-control" value={currentProcId} onChange={(e) => setCurrentProcId(e.target.value)} style={{ flex: 1 }}>
                    <option value="">Select a surgical procedure...</option>
                    {services.filter(s => s.category === "SURGICAL_PROCEDURE" || s.category === "PROCEDURE" || s.category === "SURGICAL PROCEDURE").map(proc => (
                      <option key={proc.id} value={proc.id}>
                        {proc.name} {proc.price ? `— ₦${Number(proc.price).toLocaleString()}` : ""}
                      </option>
                    ))}
                  </SearchableSelect>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (!currentProcId) return;
                      const proc = services.find(s => s.id === currentProcId);
                      if (proc && !selectedProcedures.some(p => p.serviceId === proc.id)) {
                        setSelectedProcedures([...selectedProcedures, { serviceId: proc.id, serviceName: proc.name }]);
                      }
                      setCurrentProcId("");
                    }}
                  >
                    + Add Surgical Procedure
                  </button>
                </div>

                {selectedProcedures.length > 0 && (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border-color)" }}>
                          <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)", fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase" }}>Procedure Name</th>
                          <th style={{ padding: "8px 10px", textAlign: "right", color: "var(--text-muted)", fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase" }}>Price</th>
                          <th style={{ padding: "8px 10px", width: 50 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedProcedures.map((proc) => {
                          const originalSvc = services.find(s => s.id === proc.serviceId);
                          return (
                            <tr key={proc.serviceId} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                              <td style={{ padding: "8px 10px" }}>{proc.serviceName}</td>
                              <td style={{ padding: "8px 10px", textAlign: "right" }}>
                                {originalSvc?.price ? `₦${Number(originalSvc.price).toLocaleString()}` : "—"}
                              </td>
                              <td style={{ padding: "8px 10px", textAlign: "center" }}>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => setSelectedProcedures(selectedProcedures.filter(p => p.serviceId !== proc.serviceId))}
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              <Section title="Inpatient Admission" icon="🏥">
                <div style={{ padding: "16px", background: "rgba(46,74,158,0.05)", borderRadius: "var(--radius-md)", border: "1px dashed var(--teal-500)" }}>
                  <label className="form-label" style={{ color: "var(--teal-400)" }}>Admit Patient to Ward</label>
                  <SearchableSelect className="form-control" value={admissionWardId} onChange={(e) => setAdmissionWardId(e.target.value)}>
                    <option value="">-- Do not admit --</option>
                    {wards.map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                        {w.service && (w.service.category === "WARD" || w.service.category === "AMENITY_WARD")
                          ? ` — ${w.service.name} (₦${Number(w.service.price).toLocaleString()})`
                          : ""}
                      </option>
                    ))}
                  </SearchableSelect>
                  <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 10, marginBottom: 0 }}>
                    Selecting a ward generates an admission request and billing invoice. The ward nurse will assign a bed once payment is confirmed.
                  </p>
                </div>
              </Section>

              <Section title="Schedule Follow-up Appointment" icon="📅">
                <div className="glass" style={{ padding: 20, background: "rgba(20, 184, 166, 0.05)", border: "1px solid rgba(20, 184, 166, 0.2)" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontWeight: 600, color: "var(--teal-400)" }}>
                    <input
                      type="checkbox"
                      checked={scheduleFollowUp}
                      onChange={(e) => setScheduleFollowUp(e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: "var(--teal-500)" }}
                    />
                    Schedule Follow-up Appointment (Calendar)
                  </label>

                  {scheduleFollowUp && (
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16 }}>
                      <div>
                        <label className="form-label">Date</label>
                        <input type="date" className="form-control" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} required={scheduleFollowUp} />
                      </div>
                      <div>
                        <label className="form-label">Time</label>
                        <input type="time" className="form-control" value={followUpTime} onChange={(e) => setFollowUpTime(e.target.value)} required={scheduleFollowUp} />
                      </div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <label className="form-label">Reason</label>
                        <input type="text" className="form-control" placeholder="e.g. Review after 2 weeks" value={followUpReason} onChange={(e) => setFollowUpReason(e.target.value)} required={scheduleFollowUp} />
                      </div>
                    </div>
                  )}
                </div>
              </Section>
            </>
          )}
        </div>

        {/* Bottom Action Bar */}
        <div className="bottom-action-bar">
          <button type="button" className="btn btn-secondary" onClick={handlePrev} disabled={isFirstTab}>
            ← Previous
          </button>

          {!isFinalTab ? (
            <button type="button" className="btn btn-primary" onClick={handleNext}>
              Next →
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-lg" onClick={handleSubmit} disabled={submitting || !encounterId}>
              {submitting ? "Submitting..." : "✅ Submit & Generate Invoice"}
            </button>
          )}

          <button type="button" className="btn btn-secondary" onClick={handleSaveDraftClick} disabled={saving || !encounterId}>
            {saving ? "Saving..." : "💾 Save Draft"}
          </button>

          <button type="button" className="btn btn-secondary" onClick={() => router.back()}>Cancel</button>

          <div style={{ marginLeft: "auto", color: "var(--text-muted)", fontSize: "0.8rem", display: "flex", alignItems: "center" }}>
            {encounterId ? "✅ Draft saved" : "⏳ Creating draft..."}
          </div>
        </div>
      </div>
      {showHistoryModal && patientId && (
        <PatientHistoryModal patientId={patientId} onClose={() => setShowHistoryModal(false)} />
      )}
    </>
  );
}
