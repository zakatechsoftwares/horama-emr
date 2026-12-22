"use client";
import { FluidCalculator, FluidPrescribeLine } from "@/components/FluidCalculator";
import { IvRateHistory } from "@/components/IvRateHistory";
import { GrowthResult } from "@/components/ChildGrowthFields";
import { pewsColor } from "@/components/PewsFields";
import { MeowsBadge, useMeowsStatus } from "@/components/MeowsPanel";
import { PaediatricDoseHint, PaediatricWeightBar, paediatricDoseInfo } from "@/components/PaediatricDosing";
import { formatAge, isPaediatric } from "@emr/shared";
import { useState, useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { PatientHistoryModal } from "@/components/PatientHistoryModal";
import { calculatePrescriptionQuantity, splitDose, splitDuration, FREQUENCY_OPTIONS, expandLoadingDoseRegimens, LoadingDoseRegimen } from "@/lib/prescriptionUtils";
import toast from "react-hot-toast";
import ConsentHistoryPanel from "@/components/consent/ConsentHistoryPanel";
import { MedicalReportModal } from "@/app/(dashboard)/doctor/certificates/components/MedicalReportModal";
import { BirthCertificateModal } from "@/app/(dashboard)/doctor/certificates/components/BirthCertificateModal";
import { DeathCertificateModal } from "@/app/(dashboard)/doctor/certificates/components/DeathCertificateModal";
import { SearchableSelect } from "@/components/SearchableSelect";
import { LoadingDoseScheduleEntry, QuantityPreview } from "@/components/LoadingDoseScheduleEntry";
import { OperationNoteForm } from "@/components/theater/OperationNoteForm";
import { getTheaterCases } from "@/lib/api/theater";
import { ClinicalDetailsField, clinicalDetailsOf, withClinicalDetails, missingClinicalDetails } from "@/components/ClinicalDetailsField";
import { SpecimenTypeSelect, missingSpecimenType } from "@/components/SpecimenTypeSelect";
import { buildLabClinicalDetails } from "@/lib/labClinicalDetails";

const THEATRE_STATUS_BADGE: Record<string, string> = {
  SCHEDULED: "badge-slate", READY: "badge-teal", CHECKED_IN: "badge-amber", IN_PROGRESS: "badge-amber",
  RECOVERY: "badge-teal", COMPLETED: "badge-green", CANCELLED: "badge-red",
};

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
        onClick={(e) => { e.preventDefault(); setOpen(!open); }}
        style={{ width: "100%", padding: "14px 20px", background: "rgba(26,94,140,0.08)", border: "none", borderBottom: open ? "1px solid var(--border-color)" : "none", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", color: "var(--text-primary)", textAlign: "left" }}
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

export default function DoctorWardRoundPage() {
  const params = useParams();
  const router = useRouter();
  const admissionId = params.id as string;

  const [activeTab, setActiveTab] = useState("round");
  const [noteTab, setNoteTab] = useState(0); // Sub-tabs for the progress note
  const [saving, setSaving] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const [showMedicalReportModal, setShowMedicalReportModal] = useState(false);
  const [showBirthCertModal, setShowBirthCertModal] = useState(false);
  const [showDeathCertModal, setShowDeathCertModal] = useState(false);
  const [showTransferWard, setShowTransferWard] = useState(false);
  useEffect(() => {
    if(new URLSearchParams(window.location.search).get("transfer")==="1") setShowTransferWard(true);
  },[admissionId]);
  const [transferWardId, setTransferWardId] = useState("");
  const [transferring, setTransferring] = useState(false);

  // Note State
  const [reviewType, setReviewType] = useState("");
  const [consultant, setConsultant] = useState("");
  const [complaints, setComplaints] = useState([{ complaint: "", duration: "" }]);
  const [hpc, setHpc] = useState("");
  const [ros, setRos] = useState<Record<string, string[]>>({});
  // Free-text "Others" per Review of Systems section, keyed by system — kept apart
  // from `ros`'s checkbox selections but folded into the same array (as an
  // "Others: <text>" entry) when saved, so no backend field is needed.
  const [rosOther, setRosOther] = useState<Record<string, string>>({});
  const [generalExam, setGeneralExam] = useState({ conscious: true, alert: true, oriented: true, distress: "no distress", appearance: "not ill-looking", hydration: "well hydrated", nutrition: "well nourished", pallor: false, jaundice: false, cyanosis: false, clubbing: false, pedalEdema: false, lymphadenopathy: false, other: "" });
  const [sysExams, setSysExams] = useState<Record<string, { label: string, present: boolean, details: string }[]>>({});
  // Same idea as rosOther, but for each Examination system section — folded into
  // sysExams[sys] as a { label: "Others", present: true, details } entry on save.
  const [examOther, setExamOther] = useState<Record<string, string>>({});
  const [problemList, setProblemList] = useState([{ problem: "" }]);
  const [differentials, setDifferentials] = useState([{ diagnosis: "" }]);
  const [managementPlanList, setManagementPlanList] = useState([{ plan: "" }]);
  const [vitalsFrequency, setVitalsFrequency] = useState<string>("");

  // Drug prescription state
  const [rxLines, setRxLines] = useState([{ drugItemId: "", drugName: "", doseQty: "", doseUnit: "mg", frequency: "", durationQty: "", durationUnit: "days", quantity: 1, route: "oral", mgPerKg: "", overrideReason: "" }]);
  const [pharmacyDrugs, setPharmacyDrugs] = useState<any[]>([]);
  // Children (under 16): weight used for dosing (latest recorded weight, editable).
  const [dosingWeight, setDosingWeight] = useState("");
  const [latestWeight, setLatestWeight] = useState<number | null>(null);
  const [loadingDoseRegimens, setLoadingDoseRegimens] = useState<LoadingDoseRegimen[]>([]);

  // From the "Prescribe this fluid" button on the paediatric fluid calculator — fills
  // in a Drug Prescriptions row with the computed order instead of the doctor retyping
  // it, and drops the worked-out rate into the plan for the nurse to reference.
  const handlePrescribeFluid = (f: FluidPrescribeLine) => {
    const drug = pharmacyDrugs.find((d) => d.id === f.drugItemId);
    const newLine = {
      drugItemId: f.drugItemId,
      drugName: f.drugName,
      doseQty: f.doseQty,
      doseUnit: f.doseUnit,
      frequency: f.frequency,
      durationQty: f.durationQty,
      durationUnit: f.durationUnit,
      quantity: calculatePrescriptionQuantity(
        `${f.doseQty} ${f.doseUnit}`.trim(),
        f.frequency,
        `${f.durationQty} ${f.durationUnit}`.trim(),
        drug?.strength,
        drug?.form
      ),
      route: f.route,
      mgPerKg: "",
      overrideReason: "",
    };
    setRxLines((prev) => {
      const emptyIdx = prev.findIndex((l) => !l.drugItemId);
      return emptyIdx >= 0 ? prev.map((l, j) => (j === emptyIdx ? newLine : l)) : [...prev, newLine];
    });
    setManagementPlanList((prev) => {
      const filled = prev.filter((x) => x.plan.trim());
      return [...filled, { plan: f.planText }];
    });
    toast.success("Fluid added to Drug Prescriptions — review the duration before submitting");
  };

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

  // Operation Note — the form itself is the shared OperationNoteForm; this page
  // only tracks whether it's open and the note just saved (to offer post-op orders).
  const [showOpNoteForm, setShowOpNoteForm] = useState(false);
  const [savedOpNoteId, setSavedOpNoteId] = useState<string | null>(null);

  // Investigation orders
  const [invOrders, setInvOrders] = useState<{ serviceId: string; serviceName: string; urgency: string; clinicalDetails?: string; specimenType?: string }[]>([{ serviceId: "", serviceName: "", urgency: "ROUTINE" }]);
  const [services, setServices] = useState<{ id: string; name: string; category: string; price: any; code?: string | null; }[]>([]);
  // Clinical details follow the ward round notes (buildLabClinicalDetails) until edited.
  const [clinicalDetailsEdited, setClinicalDetailsEdited] = useState(false);

  useEffect(() => {
    if (services.length > 0 && reviewType) {
      const consults = services.filter((s) => s.category === "CONSULTATION");
      const matched = consults.find(
        (s) =>
          s.id === reviewType ||
          s.code === reviewType ||
          s.name === reviewType ||
          s.name.toLowerCase().includes(reviewType.toLowerCase())
      );
      if (matched && matched.id !== reviewType) {
        setReviewType(matched.id);
      }
    }
  }, [services, reviewType]);

  // Procedures selection state
  const [selectedProcedures, setSelectedProcedures] = useState<{ serviceId: string; serviceName: string }[]>([]);
  const [currentProcId, setCurrentProcId] = useState("");
  const [currentOtherServiceId, setCurrentOtherServiceId] = useState("");

  // Fetch admission
  const { data: admission, refetch: refetchAdmission } = useQuery({
    queryKey: ["admission", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}`).then(r => r.data),
  });

  // Latest recorded weight (triage vitals) — the starting point for a child's dosing weight.
  useEffect(() => {
    const pid = admission?.patientId;
    if (!pid || !isPaediatric(admission?.patient?.dob)) return;
    api.get(`/vitals/patient/${pid}/latest`).then((r) => {
      const w = r.data?.weight;
      if (w != null) {
        setLatestWeight(w);
        setDosingWeight((cur) => cur || String(w));
      }
    }).catch(() => {});
  }, [admission?.patientId, admission?.patient?.dob]);

  // Wards list, for the Transfer Ward action below
  const { data: wards = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["wards"],
    queryFn: () => api.get("/wards").then(r => r.data),
  });

  // Fetch inpatient billing summary for cumulative bill
  const meowsStatus = useMeowsStatus(admission?.patientId);
  const { data: billingSummary, refetch: refetchBillingSummary } = useQuery({
    queryKey: ["inpatient-summary", admission?.patientId],
    queryFn: () => api.get(`/billing/inpatient-summary?patientId=${admission.patientId}`).then(r => r.data),
    enabled: !!admission?.patientId,
  });
  
  const currentAdmissionBilling = billingSummary?.find((b: any) => b.id === admissionId);

  // Fetch vitals
  const { data: vitals = [] } = useQuery({
    queryKey: ["vitals", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}/vitals`).then(r => r.data),
  });

  // Fetch ward rounds
  const { data: rounds = [], refetch: refetchRounds } = useQuery({
    queryKey: ["ward-rounds", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}/ward-rounds`).then(r => r.data),
  });

  // Fetch prescriptions
  const { data: prescriptions = [], refetch: refetchPrescriptions } = useQuery({
    queryKey: ["prescriptions", admissionId],
    queryFn: () => api.get(`/inpatient/admissions/${admissionId}/prescriptions`).then(r => r.data),
  });
  const ivFluidLines = prescriptions.flatMap((rx: any) => rx.lines.map((l: any) => ({ ...l, rxDoctor: rx.doctor, rxCreatedAt: rx.createdAt })).filter((l: any) => l.drugItem?.form === "IV_FLUID"));

  // Fetch procedure clearance
  const { data: clearance } = useQuery({
    queryKey: ["procedure-clearance", admissionId],
    queryFn: () => api.get(`/admissions/${admissionId}/procedure-clearance`).then(r => r.data),
  });

  // Fetch operation notes
  const { data: opNotes = [], refetch: refetchOpNotes } = useQuery({
    queryKey: ["operation-notes", admission?.patientId],
    queryFn: () => api.get(`/operation-notes/patient/${admission.patientId}`).then(r => r.data),
    enabled: !!admission?.patientId,
  });

  // Theatre cases booked on this admission — their operative notes are written
  // from the theatre queue, so the ward only shows their status.
  const { data: theatreCases = [] } = useQuery({
    queryKey: ["theater-cases", "admission", admissionId],
    queryFn: () => getTheaterCases({ admissionId }),
  });

  const handleEdit = async (lineId: string, line: any) => {
    const newDose = prompt("Enter new dose:", line.dose) || line.dose;
    const newFrequency = prompt("Enter new frequency:", line.frequency) || line.frequency;
    const newDuration = prompt("Enter new duration:", line.duration) || line.duration;

    if (newDose === line.dose && newFrequency === line.frequency && newDuration === line.duration) return;

    try {
      await api.patch(`/inpatient/admissions/${admissionId}/prescriptions/lines/${lineId}`, { 
        action: "EDIT", 
        newDose, 
        newFrequency, 
        newDuration 
      });
      refetchPrescriptions();
    } catch (err) {
      toast.error("Failed to update prescription line");
    }
  };

  const handleDiscontinue = async (lineId: string) => {
    if (!confirm("Are you sure you want to discontinue this medication?")) return;
    try {
      await api.patch(`/inpatient/admissions/${admissionId}/prescriptions/lines/${lineId}`, { action: "DISCONTINUE" });
      refetchPrescriptions();
    } catch (err) {
      toast.error("Failed to discontinue medication");
    }
  };

  const handleRecommence = async (lineId: string) => {
    if (!confirm("Are you sure you want to recommence this medication?")) return;
    try {
      await api.patch(`/inpatient/admissions/${admissionId}/prescriptions/lines/${lineId}`, { action: "RECOMMENCE" });
      refetchPrescriptions();
    } catch (err) {
      toast.error("Failed to recommence medication");
    }
  };

  const handleTransferWard = async () => {
    if (!transferWardId) return;
    setTransferring(true);
    try {
      await api.post(`/admissions/${admissionId}/transfer-ward`, { wardId: transferWardId });
      toast.success("Patient transferred — awaiting bed assignment in the new ward");
      setShowTransferWard(false);
      setTransferWardId("");
      refetchAdmission();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to transfer ward");
    } finally {
      setTransferring(false);
    }
  };

  const [expandedMar, setExpandedMar] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api.get("/services").then((r) => setServices(r.data));
    api.get("/pharmacy/drugs").then((r) => setPharmacyDrugs(r.data));
  }, []);

  useEffect(() => {
    // Initialize exam systems state
    const initialExams: any = {};
    for (const [sys, findings] of Object.entries(examSystemsList)) {
      initialExams[sys] = findings.map(f => ({ label: f, present: false, details: "" }));
    }
    setSysExams(prev => Object.keys(prev).length > 0 ? prev : initialExams);
  }, []);

  useEffect(() => {
    if (admissionId) {
      api.get(`/inpatient/admissions/${admissionId}/ward-rounds/draft`).then((res) => {
        const draft = res.data;
        if (!draft) return;

        if (draft.reviewType) setReviewType(draft.reviewType);
        if (draft.consultant) setConsultant(draft.consultant);
        if (draft.intervalHistory) setHpc(draft.intervalHistory);
        if (draft.currentSymptoms) setComplaints(draft.currentSymptoms);

        if (draft.reviewOfSystems) {
          const { clean, other } = splitRosOther(draft.reviewOfSystems);
          setRos(clean);
          setRosOther(other);
        }

        if (draft.generalAppearance) {
          try {
            setGeneralExam((prev) => ({ ...prev, ...JSON.parse(draft.generalAppearance) }));
          } catch (e) {}
        }

        const sysExamsDraft: any = {};
        const examOtherDraft: Record<string, string> = {};
        const examFields: [string, string][] = [
          ["cardiovascularExam", "Cardiovascular"],
          ["respiratoryExam", "Respiratory"],
          ["abdominalExam", "Abdominal"],
          ["neurologicalExam", "Neurological"],
          ["musculoskeletalExam", "Musculoskeletal"],
        ];
        for (const [draftKey, sys] of examFields) {
          if (draft[draftKey]) {
            const { clean, other } = splitExamOther(draft[draftKey]);
            sysExamsDraft[sys] = clean;
            if (other) examOtherDraft[sys] = other;
          }
        }
        setSysExams(prev => ({ ...prev, ...sysExamsDraft }));
        setExamOther(prev => ({ ...prev, ...examOtherDraft }));

        if (draft.clinicalSummary) {
          const diffs = draft.clinicalSummary.replace("Differentials: ", "").split(", ");
          setDifferentials(diffs.map((d: string) => ({ diagnosis: d })));
        }

        if (draft.problemList) setProblemList(draft.problemList.map((p: string) => ({ problem: p })));
        if (draft.plan) {
          const cleanLines = draft.plan
            .split("\n")
            .filter((line: string) => {
              const l = line.trim();
              if (!l) return false;
              if (l.startsWith("Clinical Summary:")) return false;
              if (l.startsWith("Assessment:")) return false;
              if (l.startsWith("Plan:")) return false;
              if (l.startsWith("Differentials:")) return false;
              return true;
            })
            .map((line: string) => ({ plan: line.trim() }));
          if (cleanLines.length > 0) {
            setManagementPlanList(cleanLines);
          }
        }

        if (draft.procedures) setSelectedProcedures(draft.procedures);

        if (draft.draftPrescriptions) {
          const mappedLines = (draft.draftPrescriptions || []).map((l: any) => {
            if (l.doseQty !== undefined && l.durationQty !== undefined) return l;
            const { doseQty, doseUnit } = splitDose(l.dose || "");
            const { durationQty, durationUnit } = splitDuration(l.duration || "");
            return {
              ...l,
              doseQty,
              doseUnit,
              durationQty,
              durationUnit
            };
          });
          setRxLines(mappedLines);
        }
        if (draft.draftInvestigations) {
          setInvOrders(draft.draftInvestigations);
          // Saved text is kept as the doctor's own; "Refresh from notes" rebuilds it.
          if (draft.draftInvestigations.some((o: any) => o.clinicalDetails)) setClinicalDetailsEdited(true);
        }
      });
    }
  }, [admissionId]);

  const toggleRos = (system: string, item: string) => {
    setRos((prev) => {
      const current = prev[system] || [];
      return { ...prev, [system]: current.includes(item) ? current.filter((x) => x !== item) : [...current, item] };
    });
  };

  const OTHERS_PREFIX = "Others: ";

  // Merges rosOther's free text into ros's checkbox arrays as one extra entry per
  // system, so it rides along in the same reviewOfSystems field sent to the backend.
  const buildRosPayload = (): Record<string, string[]> => {
    const merged: Record<string, string[]> = {};
    for (const system of Object.keys(rosItems)) {
      const items = ros[system] || [];
      const other = rosOther[system]?.trim();
      if (items.length === 0 && !other) continue;
      merged[system] = other ? [...items, `${OTHERS_PREFIX}${other}`] : items;
    }
    return merged;
  };

  // Same idea for one Examination system's findings + its Others text.
  const buildExamPayload = (sys: string) => {
    const findings = sysExams[sys];
    if (!findings) return null;
    const other = examOther[sys]?.trim();
    return other ? [...findings, { label: "Others", present: true, details: other }] : findings;
  };

  // Reverses buildRosPayload's encoding when loading a saved draft.
  const splitRosOther = (data: Record<string, string[]>): { clean: Record<string, string[]>; other: Record<string, string> } => {
    const clean: Record<string, string[]> = {};
    const other: Record<string, string> = {};
    for (const [system, items] of Object.entries(data)) {
      const othersItem = items.find((i) => i.startsWith(OTHERS_PREFIX));
      if (othersItem) other[system] = othersItem.slice(OTHERS_PREFIX.length);
      clean[system] = items.filter((i) => !i.startsWith(OTHERS_PREFIX));
    }
    return { clean, other };
  };

  // Reverses buildExamPayload's encoding when loading a saved draft.
  const splitExamOther = (findings: { label: string; present: boolean; details: string }[] | undefined) => {
    if (!findings) return { clean: undefined as typeof findings, other: "" };
    const othersFinding = findings.find((f) => f.label === "Others");
    return { clean: findings.filter((f) => f.label !== "Others"), other: othersFinding?.details || "" };
  };

  const handleSysExamChange = (sys: string, index: number, field: "present" | "details", value: any) => {
    setSysExams(prev => {
      const updatedSys = [...(prev[sys] || [])];
      updatedSys[index] = { ...updatedSys[index], [field]: value };
      return { ...prev, [sys]: updatedSys };
    });
  };


  const saveDraft = async () => {
    if (!admission?.encounterId) return toast.error("Admission is missing encounterId");
    if (!reviewType) return toast.error("Select a review type");
    setSaving(true);
    try {
      const validRx = [...rxLines.filter((l) => l.drugItemId && l.doseQty), ...expandLoadingDoseRegimens(loadingDoseRegimens, pharmacyDrugs)];
      const validInv = invOrders.filter((o) => o.serviceId);

      await api.post(`/inpatient/admissions/${admissionId}/ward-rounds/draft`, {
        reviewType,
        consultant,
        currentSymptoms: complaints,
        intervalHistory: hpc,
        reviewOfSystems: buildRosPayload(),
        generalAppearance: JSON.stringify(generalExam),
        cardiovascularExam: buildExamPayload("Cardiovascular"),
        respiratoryExam: buildExamPayload("Respiratory"),
        abdominalExam: buildExamPayload("Abdominal"),
        neurologicalExam: buildExamPayload("Neurological"),
        musculoskeletalExam: buildExamPayload("Musculoskeletal"),
        problemList: problemList.map((p) => p.problem).filter(Boolean),
        plan: (() => {
          const base = managementPlanList.map((p) => p.plan).filter(Boolean).join("\n");
          if (!vitalsFrequency) return base;
          const map: Record<string, string> = {
            "15m": "Quarter-hourly (15 mins)", "30m": "Half-hourly (30 mins)",
            "1h": "1 Hourly", "2h": "2 Hourly", "4h": "4 Hourly",
            "6h": "6 Hourly", "8h": "8 Hourly", "12h": "12 Hourly", "24h": "Once Daily"
          };
          const tag = `[VITALS_FREQ:${vitalsFrequency}]`;
          const label = `📊 Vitals Monitoring: ${map[vitalsFrequency] || vitalsFrequency}`;
          return `${tag} ${label}${base ? `\n${base}` : ""}`;
        })(),
        procedures: selectedProcedures,
        clinicalSummary: "Differentials: " + differentials.map(d => d.diagnosis).filter(Boolean).join(", "),
        draftPrescriptions: validRx,
        draftInvestigations: validInv.map((o) => ({ serviceId: o.serviceId, serviceName: o.serviceName, urgency: o.urgency, clinicalDetails: o.clinicalDetails, specimenType: o.specimenType }))
      });

      router.push("/doctor/inpatients");
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || "Failed to save progress note draft");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const isLabService = (serviceId: string) => services.find((s) => s.id === serviceId)?.category === "LABORATORY";

  // Pre-fill the clinical details from this ward round's complaints, positive
  // examination findings (each system's "Others" text included; general examination
  // left out) and differentials — kept in step until the doctor edits them.
  const autoClinicalDetails = useMemo(() => {
    const exams: Record<string, { label: string; present: boolean; details: string }[]> = {};
    for (const sys of Object.keys(sysExams)) {
      const other = examOther[sys]?.trim();
      exams[sys] = other ? [...sysExams[sys], { label: "Others", present: true, details: other }] : sysExams[sys];
    }
    return buildLabClinicalDetails(complaints, exams, differentials);
  }, [complaints, sysExams, examOther, differentials]);
  useEffect(() => {
    if (clinicalDetailsEdited) return;
    setInvOrders((list) =>
      list.every((o) => (o.clinicalDetails || "") === autoClinicalDetails) ? list : withClinicalDetails(list, autoClinicalDetails)
    );
  }, [autoClinicalDetails, clinicalDetailsEdited]);

  const submitRound = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!admission?.encounterId) return toast.error("Admission is missing encounterId");
    if (!reviewType) return toast.error("Select a review type");
    if (isPaediatric(admission?.patient?.dob)) {
      const prescribed = rxLines.filter((l) => l.drugItemId && l.doseQty);
      if (prescribed.length > 0 && !(parseFloat(dosingWeight) > 0)) return toast.error("Enter the child's weight (kg) used for dosing in the prescriptions section.");
      const weightKg = parseFloat(dosingWeight);
      const flagged = prescribed.find((l) => paediatricDoseInfo(l, pharmacyDrugs.find((d) => d.id === l.drugItemId), weightKg).warnings.length > 0 && !l.overrideReason?.trim());
      if (flagged) return toast.error(`${flagged.drugName}: dose outside the usual range for this child's weight — correct it or give a reason.`);
    }
    // Clinical details are required on every test request (the server enforces it too).
    if (missingClinicalDetails(invOrders)) return toast.error("Please enter the clinical details for the laboratory — required whenever tests are requested.");
    if (missingSpecimenType(invOrders, isLabService)) return toast.error("Please select the specimen type for every laboratory test.");

    setSaving(true);
    try {
      // 1. Submit Ward Round as Draft first
      const roundRes = await api.post(`/inpatient/admissions/${admissionId}/ward-rounds/draft`, {
        reviewType,
        consultant,
        currentSymptoms: complaints,
        intervalHistory: hpc,
        reviewOfSystems: buildRosPayload(),
        generalAppearance: JSON.stringify(generalExam),
        cardiovascularExam: buildExamPayload("Cardiovascular"),
        respiratoryExam: buildExamPayload("Respiratory"),
        abdominalExam: buildExamPayload("Abdominal"),
        neurologicalExam: buildExamPayload("Neurological"),
        musculoskeletalExam: buildExamPayload("Musculoskeletal"),
        problemList: problemList.map((p) => p.problem).filter(Boolean),
        plan: (() => {
          const base = managementPlanList.map((p) => p.plan).filter(Boolean).join("\n");
          if (!vitalsFrequency) return base;
          const map: Record<string, string> = {
            "15m": "Quarter-hourly (15 mins)", "30m": "Half-hourly (30 mins)",
            "1h": "1 Hourly", "2h": "2 Hourly", "4h": "4 Hourly",
            "6h": "6 Hourly", "8h": "8 Hourly", "12h": "12 Hourly", "24h": "Once Daily"
          };
          const tag = `[VITALS_FREQ:${vitalsFrequency}]`;
          const label = `📊 Vitals Monitoring: ${map[vitalsFrequency] || vitalsFrequency}`;
          return `${tag} ${label}${base ? `\n${base}` : ""}`;
        })(),
        procedures: selectedProcedures,
        clinicalSummary: "Differentials: " + differentials.map(d => d.diagnosis).filter(Boolean).join(", ")
      });

      const wardRoundEncounterId = roundRes.data.id;

      // 2. Submit Prescriptions to Draft
      const validRx = rxLines.filter((l) => l.drugItemId && l.doseQty);
      const mappedRx = validRx.map((l) => ({
        drugItemId: l.drugItemId,
        drugName: l.drugName,
        dose: `${l.doseQty} ${l.doseUnit}`.trim(),
        frequency: l.frequency,
        duration: `${l.durationQty} ${l.durationUnit}`.trim(),
        quantity: l.quantity,
        route: l.route,
        ...(isPaediatric(admission?.patient?.dob)
          ? { weightKgUsed: parseFloat(dosingWeight) > 0 ? parseFloat(dosingWeight) : undefined, doseOverrideReason: l.overrideReason?.trim() || undefined }
          : {}),
      }));
      const regimenLines = expandLoadingDoseRegimens(loadingDoseRegimens, pharmacyDrugs);
      const allRxLines = [...mappedRx, ...regimenLines];
      if (allRxLines.length > 0) {
        await api.post("/prescriptions", { encounterId: wardRoundEncounterId, patientId: admission.patientId, lines: allRxLines });
      }

      // 3. Submit Investigations to Draft
      const validInv = invOrders.filter((o) => o.serviceId);
      if (validInv.length > 0) {
        await api.post("/investigations", { encounterId: wardRoundEncounterId, patientId: admission.patientId, orders: validInv.map((o) => ({ serviceId: o.serviceId, urgency: o.urgency, clinicalDetails: o.clinicalDetails, specimenType: o.specimenType })) });
      }

      // 4. Finalize Submission (Generates invoice, broadcasts to queues)
      await api.post(`/encounters/${wardRoundEncounterId}/submit`);

      // Reset form
      setReviewType("");
      setConsultant("");
      setComplaints([{ complaint: "", duration: "" }]);
      setHpc("");
      setRos({});
      setRosOther({});
      setExamOther({});
      setProblemList([{ problem: "" }]);
      setDifferentials([{ diagnosis: "" }]);
      setManagementPlanList([{ plan: "" }]);
      setRxLines([{ drugItemId: "", drugName: "", doseQty: "", doseUnit: "mg", frequency: "", durationQty: "", durationUnit: "days", quantity: 1, route: "oral", mgPerKg: "", overrideReason: "" }]);
      setLoadingDoseRegimens([]);
      setInvOrders([{ serviceId: "", serviceName: "", urgency: "ROUTINE" }]);
      setClinicalDetailsEdited(false);
      setSelectedProcedures([]);
      setCurrentProcId("");
      setNoteTab(0);

      await Promise.all([refetchRounds(), refetchPrescriptions(), refetchBillingSummary()]);
      setActiveTab("history");
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || "Failed to save progress note");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (!admission) return <div className="page-content">Loading...</div>;

  const latestVitals = vitals[0];

  const noteTabs = ["Complaints & History", "Review of Systems", "Examination", "Assessment & Plan"];

  return (
    <>
      <TopBar title="Ward Round & Progress Note" subtitle={`Patient: ${(admission.patient ? admission.patient.firstName + ' ' + admission.patient.lastName : '')} | Ward: ${admission.ward?.name || admission.bed?.ward?.name || "—"}${admission.bed ? ` (Bed ${admission.bed.bedNo})` : " (awaiting bed assignment)"}`} />
      
      <div className={`page-content ${activeTab === "round" ? "page-with-bottom-bar" : ""}`}>
        
        {/* Patient Summary Card */}
        <div className="glass" style={{ padding: "16px 20px", marginBottom: 24, display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center" }}>
          {admission.patient && (
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Patient</div>
              <div style={{ fontWeight: 700, fontSize: "1.2rem", color: "var(--teal-400)" }}>
                👤 {admission.patient.firstName} {admission.patient.lastName}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
                {admission.patient.hospitalNumber} • {admission.patient.gender} • {formatAge(admission.patient.dob, { estimated: admission.patient.dobEstimated })}
                {admission.patient.dob && (Date.now() - new Date(admission.patient.dob).getTime()) / 86400000 < 90 && (
                  <a href={`/doctor/scbu/${admissionId}`} className="btn btn-secondary btn-sm" style={{ marginLeft: 10 }}>🍼 Newborn chart</a>
                )}
              </div>
            </div>
          )}
          <div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Admission Diagnosis</div>
            <div style={{ fontWeight: 700, fontSize: "1.1rem", marginTop: 4 }}>{admission.admissionDiagnosis || "Pending Assessment"}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Date Admitted</div>
            <div style={{ fontWeight: 600, marginTop: 4 }}>{new Date(admission.admissionDate).toLocaleDateString()}</div>
          </div>
          {currentAdmissionBilling && (
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--red-300)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Cumulative Bill Due</div>
              <div style={{ fontWeight: 700, marginTop: 4, color: "var(--red-400)" }}>
                ₦{Number(currentAdmissionBilling.cumulativeBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
            </div>
          )}
          {latestVitals && (
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Latest Vitals</div>
              <div style={{ fontSize: "0.85rem", marginTop: 4, display: "flex", gap: 12, flexWrap: "wrap" }}>
                <span>Temp: <strong>{latestVitals.temperature}°C</strong></span>
                <span>BP: <strong>{latestVitals.bloodPressureSystolic}/{latestVitals.bloodPressureDiastolic} mmHg</strong></span>
                <span>Pulse: <strong>{latestVitals.pulseRate ?? "—"} bpm</strong></span>
                <span>SpO₂: <strong>{latestVitals.spo2}%</strong></span>
                {latestVitals.respiratoryRate && <span>Resp: <strong>{latestVitals.respiratoryRate}/m</strong></span>}
                {latestVitals.weight && <span>Wt: <strong>{latestVitals.weight}kg</strong></span>}
              </div>
            </div>
          )}
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowMedicalReportModal(true)}>
              📄 Issue Medical Report
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowBirthCertModal(true)}>
              👶 Issue Birth Cert
            </button>
            <button type="button" className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)", borderColor: "rgba(239,68,68,0.4)" }} onClick={() => setShowDeathCertModal(true)}>
              📜 Issue Death Cert
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowHistoryModal(true)}>
              📖 History
            </button>
            {admission.status === "DISCHARGED" ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.push(`/inpatient/${admissionId}/discharge-summary`)}>
                📄 View Discharge Summary
              </button>
            ) : (
              <>
                {admission.status === "ACTIVE" && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowTransferWard(true)}>
                    🔄 Transfer Ward
                  </button>
                )}
                <button type="button" className="btn btn-primary btn-sm" style={{ background: "var(--amber-500)", color: "#000", border: "none" }} onClick={() => router.push(`/inpatient/${admissionId}/discharge`)}>
                  🏥 Discharge Patient
                </button>
              </>
            )}
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
          <button className={`btn ${activeTab === "round" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("round")}>Write Progress Note</button>
          <button className={`btn ${activeTab === "history" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("history")}>View Past Notes ({rounds.length})</button>
          <button className={`btn ${activeTab === "chart" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("chart")}>Review Vitals Chart</button>
          <button className={`btn ${activeTab === "mar" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("mar")}>Medications (MAR)</button>
          <button className={`btn ${activeTab === "ivfluids" ? "btn-primary" : "btn-secondary"}`} onClick={() => setActiveTab("ivfluids")}>IV Fluids</button>
          {(clearance?.hasClearedProcedure || theatreCases.length > 0 || opNotes.length > 0) && (
            <button className={`btn ${activeTab === "operation-notes" ? "btn-primary" : "btn-secondary"}`} style={activeTab !== "operation-notes" ? { background: "rgba(239,68,68,0.1)", color: "var(--red-400)", border: "1px solid var(--red-400)" } : { background: "var(--red-500)", border: "none" }} onClick={() => setActiveTab("operation-notes")}>🔪 Operation Notes</button>
          )}
          <button className={`btn ${activeTab === "consents" ? "btn-primary" : "btn-secondary"}`} style={activeTab !== "consents" ? { background: "rgba(99,102,241,0.1)", color: "var(--violet-400)", border: "1px solid var(--violet-400)" } : { background: "var(--violet-600)", border: "none" }} onClick={() => setActiveTab("consents")}>📋 Consents</button>
        </div>

        {activeTab === "round" && (<>
          <div className="glass animate-fade-up" style={{ padding: 24, maxWidth: "100%", overflowX: "hidden" }}>
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>New Ward Round / Progress Note</h2>
            
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
              <div>
                <label className="form-label">Review Type</label>
                <SearchableSelect className="form-control" value={reviewType} onChange={e => setReviewType(e.target.value)}>
                  <option value="">-- Select Review Type --</option>
                  {services.filter(s => s.category === "CONSULTATION").map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} (₦{Number(s.price).toLocaleString()})
                    </option>
                  ))}
                  {reviewType && !services.some(s => s.id === reviewType) && (
                    <option value={reviewType}>{reviewType}</option>
                  )}
                </SearchableSelect>
              </div>
              <div>
                <label className="form-label">Consultant / Supervising Doctor (Optional)</label>
                <input className="form-control" value={consultant} onChange={e => setConsultant(e.target.value)} placeholder="Dr. Smith" />
              </div>
            </div>

            {/* Note Sub-tabs */}
            <div style={{ display: "flex", gap: 8, marginBottom: 20, overflowX: "auto", padding: "4px 4px 12px 4px", maxWidth: "100%" }}>
              {noteTabs.map((tab, i) => (
                <button key={tab} type="button" onClick={() => setNoteTab(i)} style={{ flexShrink: 0, padding: "8px 16px", borderRadius: "var(--radius-md)", border: `1px solid ${noteTab === i ? "var(--teal-500)" : "var(--border-color)"}`, background: noteTab === i ? "rgba(26,94,140,0.15)" : "transparent", color: noteTab === i ? "var(--teal-400)" : "var(--text-muted)", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", transition: "all 0.15s" }}>
                  {tab}
                </button>
              ))}
            </div>

            <div style={{ minHeight: "50vh" }}>
              {/* Tab 0: Complaints & HPC */}
              {noteTab === 0 && (
                <>
                  <Section title="Interval Complaints" icon="🤒">
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 200px 40px", gap: 10, marginBottom: 8, fontWeight: 600, color: "var(--text-muted)", fontSize: "0.8rem" }}>
                      <div>Complaint</div>
                      <div>Duration</div>
                      <div></div>
                    </div>
                    {complaints.map((c, i) => (
                      <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                        <input className="form-control" style={{ flex: 1 }} value={c.complaint} onChange={(e) => setComplaints((prev) => prev.map((x, j) => j === i ? { ...x, complaint: e.target.value } : x))} placeholder="e.g. Cough, Chest pain" />
                        <input className="form-control" style={{ width: 200 }} value={c.duration} onChange={(e) => setComplaints((prev) => prev.map((x, j) => j === i ? { ...x, duration: e.target.value } : x))} placeholder="e.g. 3 days" />
                        {i > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setComplaints((p) => p.filter((_, j) => j !== i))}>✕</button>}
                      </div>
                    ))}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setComplaints((p) => [...p, { complaint: "", duration: "" }])}>+ Add Complaint</button>
                  </Section>
                  <Section title="Interval History / Course of Events" icon="📝">
                    <textarea className="form-control" rows={8} value={hpc} onChange={(e) => setHpc(e.target.value)} placeholder="Document the illness chronologically and in detail..." />
                  </Section>
                </>
              )}

              {/* Tab 1: Review of Systems */}
              {noteTab === 1 && (
                <div>
                  {Object.entries(rosItems).map(([system, items]) => (
                    <Section key={system} title={system} icon="🔍">
                      <div className="checkbox-group">
                        {items.map((item) => (
                          <CheckPill key={item} label={item} checked={(ros[system] || []).includes(item)} onChange={() => toggleRos(system, item)} />
                        ))}
                      </div>
                      <div style={{ marginTop: 12 }}>
                        <label className="form-label" style={{ fontSize: "0.78rem" }}>Others</label>
                        <input className="form-control" value={rosOther[system] || ""} onChange={(e) => setRosOther((p) => ({ ...p, [system]: e.target.value }))} placeholder="Any other findings not listed above..." />
                      </div>
                    </Section>
                  ))}
                </div>
              )}

              {/* Tab 2: Examination */}
              {noteTab === 2 && (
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
                    <div style={{ marginTop: 12 }}>
                      <label className="form-label" style={{ fontSize: "0.78rem" }}>Others</label>
                      <input className="form-control" value={generalExam.other} onChange={(e) => setGeneralExam((p) => ({ ...p, other: e.target.value }))} placeholder="Any other general findings not listed above..." />
                    </div>
                  </Section>
                  {Object.keys(sysExams).map((sys) => (
                    <Section key={sys} title={`${sys} Examination`} icon="🔬">
                      {sysExams[sys].map((finding, index) => (
                        <div key={index} style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
                          <label style={{ display: "flex", alignItems: "center", gap: 8, width: 300, cursor: "pointer" }}>
                            <input type="checkbox" checked={finding.present} onChange={(e) => handleSysExamChange(sys, index, "present", e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--teal-500)" }} />
                            <span style={{ fontSize: "0.875rem" }}>{finding.label}</span>
                          </label>
                          {finding.present && (
                            <input className="form-control" style={{ flex: 1 }} value={finding.details} onChange={(e) => handleSysExamChange(sys, index, "details", e.target.value)} placeholder="Optional details..." />
                          )}
                        </div>
                      ))}
                      <div style={{ marginTop: 12 }}>
                        <label className="form-label" style={{ fontSize: "0.78rem" }}>Others</label>
                        <input className="form-control" value={examOther[sys] || ""} onChange={(e) => setExamOther((p) => ({ ...p, [sys]: e.target.value }))} placeholder="Any other findings not listed above..." />
                      </div>
                    </Section>
                  ))}
                </>
              )}

              {/* Tab 3: Assessment & Plan (includes Procedures, Prescriptions, and Investigations) */}
              {noteTab === 3 && (
                <>
                  <Section title="Problem List" icon="📌">
                    {problemList.map((p, i) => (
                      <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                        <input className="form-control" value={p.problem} onChange={(e) => setProblemList((prev) => prev.map((x, j) => j === i ? { problem: e.target.value } : x))} placeholder={`Problem ${i + 1}`} />
                        {i > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setProblemList((p) => p.filter((_, j) => j !== i))}>✕</button>}
                      </div>
                    ))}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setProblemList((p) => [...p, { problem: "" }])}>+ Add Problem</button>
                  </Section>
                  <Section title="Differential Diagnoses" icon="🧠">
                    {differentials.map((d, i) => (
                      <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8 }}>
                        <input className="form-control" value={d.diagnosis} onChange={(e) => setDifferentials((prev) => prev.map((x, j) => j === i ? { diagnosis: e.target.value } : x))} placeholder={`Differential ${i + 1}`} />
                        {i > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setDifferentials((p) => p.filter((_, j) => j !== i))}>✕</button>}
                      </div>
                    ))}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDifferentials((p) => [...p, { diagnosis: "" }])}>+ Add Differential</button>
                  </Section>
                  {isPaediatric(admission?.patient?.dob) && (
                    <Section title="IV Fluids Calculator (child)" icon="💧">
                      <FluidCalculator
                        dob={admission?.patient?.dob}
                        defaultWeightKg={parseFloat(dosingWeight) || latestWeight || null}
                        onAddToPlan={(text) => setManagementPlanList((prev) => {
                          const filled = prev.filter((x) => x.plan.trim());
                          return [...filled, { plan: text }];
                        })}
                        pharmacyDrugs={pharmacyDrugs}
                        onPrescribe={handlePrescribeFluid}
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
                        {i > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setManagementPlanList((p) => p.filter((_, j) => j !== i))}>✕</button>}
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
                    <ClinicalDetailsField
                      value={clinicalDetailsOf(invOrders)}
                      required={invOrders.some((o) => o.serviceId)}
                      autoFilled={!clinicalDetailsEdited}
                      onChange={(text) => {
                        setClinicalDetailsEdited(true);
                        setInvOrders((p) => withClinicalDetails(p, text));
                      }}
                      onRefresh={() => {
                        setClinicalDetailsEdited(false);
                        setInvOrders((p) => withClinicalDetails(p, autoClinicalDetails));
                      }}
                    />
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem", marginBottom: 12 }}>
                        <thead>
                          <tr>
                            {["Test / Investigation", "Specimen", "Urgency", ""].map((h) => (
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
                                  <option value="">Select investigation...</option>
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
                              <td style={{ padding: "6px 8px", width: 50 }}>
                                {invOrders.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setInvOrders((p) => p.filter((_, j) => j !== i))}>✕</button>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInvOrders((p) => [...p, { serviceId: "", serviceName: "", urgency: "ROUTINE", clinicalDetails: clinicalDetailsOf(p) }])}>+ Add Investigation</button>
                  </Section>

                  <Section title="Drug Prescriptions" icon="💊">
                    {isPaediatric(admission?.patient?.dob) && (
                      <PaediatricWeightBar value={dosingWeight} onChange={setDosingWeight} vitalsWeight={latestWeight} />
                    )}
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
                        <thead>
                          <tr>
                            {["Route", "Drug Name", "Dose", "Frequency", "Duration", "Qty", ""].map((h) => (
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
                                        {drug.brandName ? `${drug.brandName} — ${drug.genericName}` : drug.genericName} {drug.strength && `(${drug.strength})`} {(drug as any).price ? `— ₦${Number((drug as any).price).toLocaleString()}` : ""}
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
                                {isPaediatric(admission?.patient?.dob) && line.drugItemId && (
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
                                {line.doseQty && line.frequency && <QuantityPreview qty={line.quantity} />}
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
                        drug={pharmacyDrugs.find((d) => d.id === regimen.drugItemId)}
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

                  <Section title="Discharge Patient" icon="👋">
                    <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 12 }}>
                      If the patient is ready to go home, you can initiate the discharge process here. This will free up the bed and update their status.
                    </p>
                    <button type="button" className="btn btn-danger" onClick={() => router.push(`/inpatient/${admissionId}/discharge`)}>
                      Initiate Discharge
                    </button>
                  </Section>
                </>
              )}
            </div>
          </div>
          
          <div className="bottom-action-bar">
            <button type="button" className="btn btn-secondary" onClick={() => setNoteTab(p => Math.max(0, p - 1))} disabled={noteTab === 0}>
              ← Previous
            </button>

            {noteTab !== 3 ? (
              <button type="button" className="btn btn-primary" onClick={() => setNoteTab(p => Math.min(noteTabs.length - 1, p + 1))}>
                Next →
              </button>
            ) : (
              <button type="button" onClick={submitRound} className="btn btn-primary btn-lg" disabled={saving}>
                {saving ? "Saving..." : "✅ Submit Progress Note"}
              </button>
            )}

            <button type="button" onClick={saveDraft} className="btn btn-secondary" disabled={saving}>
              {saving ? "Saving..." : "💾 Save Draft"}
            </button>
            
            <button type="button" className="btn btn-secondary" onClick={() => router.back()}>Cancel</button>

            <div style={{ marginLeft: "auto", color: "var(--text-muted)", fontSize: "0.8rem", display: "flex", alignItems: "center" }}>
              ⏳ Note Draft
            </div>
          </div>
        </>)}

        {activeTab === "history" && (
          <div className="animate-fade-up" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {rounds.length === 0 && <div className="glass" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>No past notes found.</div>}
            {rounds.map((round: any) => (
              <div key={round.id} className="glass" style={{ padding: 24 }}>
                <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--border-color)", paddingBottom: 12, marginBottom: 16 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: "1.1rem", color: "var(--teal-400)" }}>{services.find((service: any) => service.id === round.reviewType)?.name || round.reviewType}</h3>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>By Dr. {(round.doctor ? round.doctor.firstName + ' ' + round.doctor.lastName : '')} {round.consultant ? `(Consultant: ${round.consultant})` : ""}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 600 }}>{new Date(round.createdAt).toLocaleDateString()}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(round.createdAt).toLocaleTimeString()}</div>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  {round.intervalHistory && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>History / Course of Events:</strong><div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{round.intervalHistory}</div></div>}
                  {round.problemList && (round.problemList as string[]).length > 0 && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Problem List:</strong><ul style={{ margin: 0, paddingLeft: 20 }}>{(round.problemList as string[]).map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
                  {round.clinicalSummary && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Differentials:</strong><div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{round.clinicalSummary.replace("Differentials: ", "")}</div></div>}
                  {round.plan && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Plan:</strong><div style={{ whiteSpace: "pre-wrap", fontSize: "0.95rem" }}>{round.plan}</div></div>}
                  {round.prescriptions && round.prescriptions.length > 0 && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Prescriptions:</strong><ul style={{ margin: 0, paddingLeft: 20 }}>{round.prescriptions.flatMap((rx:any)=>rx.lines||[]).map((line:any, i:number) => <li key={i}>{line.drugItem?.genericName || line.drugName} - {line.dose} {line.frequency} ({line.duration})</li>)}</ul></div>}
                  {round.investigations && round.investigations.length > 0 && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Investigations:</strong><ul style={{ margin: 0, paddingLeft: 20 }}>{round.investigations.map((inv:any, i:number) => <li key={i}>{inv.serviceName || inv.service?.name}</li>)}</ul></div>}
                  {round.procedures && round.procedures.length > 0 && <div><strong style={{ display: "block", marginBottom: 4, color: "var(--text-secondary)" }}>Procedures:</strong><ul style={{ margin: 0, paddingLeft: 20 }}>{round.procedures.map((proc:any, i:number) => <li key={i}>{proc.serviceName || proc.service?.name || proc.name}</li>)}</ul></div>}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === "chart" && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>Vitals & I/O Chart</h2>
            <div style={{ overflowX: "auto" }}>
              <table className="emr-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Temp/PR/RR/SpO2</th>
                    <th>BP</th>
                    <th>Other Vitals</th>
                    <th>I/O (In - Out) / Bowels</th>
                    <th>Nurse</th>
                  </tr>
                </thead>
                <tbody>
                  {vitals.length === 0 && <tr><td colSpan={6} style={{ textAlign: "center", padding: 20 }}>No vitals recorded yet.</td></tr>}
                  {vitals.map((v: any) => {
                    const totalIn = (v.oralFluid || 0) + (v.ivFluid || 0);
                    const totalOut = (v.urineOutput || 0) + (v.drainOutput || 0);
                    return (
                      <tr key={v.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{new Date(v.recordedAt).toLocaleString()}</td>
                        <td>
                          {v.temperature && `${v.temperature}°C `} 
                          {v.pulseRate && `| ${v.pulseRate}bpm `}
                          {v.respiratoryRate && `| ${v.respiratoryRate}rr `}
                          {v.spo2 && `| ${v.spo2}%`}
                        </td>
                        <td>{v.bloodPressureSystolic ? `${v.bloodPressureSystolic}/${v.bloodPressureDiastolic}` : "-"}</td>
                        <td>
                          <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                            {v.pewsScore != null && <span style={{ fontWeight: 700, color: pewsColor(v.pewsScore) }}>PEWS: {v.pewsScore}/9{v.pewsScore >= 5 ? " ⚠️ urgent review" : ""}<br/></span>}
                            {(v.weight != null || v.height != null || v.muac != null) && <span>{[v.weight != null && `Wt ${v.weight} kg`, v.height != null && `Len/Ht ${v.height} cm`, v.muac != null && `MUAC ${v.muac} cm`].filter(Boolean).join(" · ")}<br/></span>}
                            {isPaediatric(admission?.patient?.dob) && <GrowthResult weight={v.weight} height={v.height} muac={v.muac} sex={admission?.patient?.gender} dob={admission?.patient?.dob} on={v.recordedAt} />}
                            {meowsStatus.eligible && <span>MEOWS: <MeowsBadge values={v} /><br/></span>}
                            {v.avpu && <span>AVPU: {v.avpu}<br/></span>}
                            {v.painScore !== null && <span>Pain: {v.painScore}/10<br/></span>}
                            {v.gcs !== null && <span>GCS: {v.gcs}/15<br/></span>}
                            {v.bloodGlucose !== null && <span>Gluc: {v.bloodGlucose}<br/></span>}
                            {v.fetalHeartRate && <span>FHR: {v.fetalHeartRate}</span>}
                          </div>
                        </td>
                        <td>
                          {totalIn > 0 || totalOut > 0 ? (
                            <div>
                              <span style={{ color: "var(--teal-400)" }}>{totalIn}ml</span> - <span style={{ color: "var(--amber-400)" }}>{totalOut}ml</span>
                              <div style={{ fontSize: "0.8rem", marginTop: 4, fontWeight: "bold", color: totalIn - totalOut > 0 ? "var(--teal-400)" : (totalIn - totalOut < 0 ? "var(--amber-400)" : "var(--text-muted)") }}>
                                Balance: {totalIn - totalOut > 0 ? "+" : ""}{totalIn - totalOut}ml
                              </div>
                            </div>
                          ) : <div>-</div>}
                          {v.bowels && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>Bowels: {v.bowels}</div>}
                        </td>
                        <td>{v.recordedBy?.name}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "mar" && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>Medication Administration Record</h2>
            {prescriptions.length === 0 && <p style={{ color: "var(--text-muted)" }}>No active prescriptions.</p>}
            
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {prescriptions.map((rx: any) => (
                <div key={rx.id} style={{ border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
                  <div style={{ background: "rgba(255,255,255,0.02)", padding: "10px 16px", borderBottom: "1px solid var(--border-color)", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                    Prescribed by Dr. {(rx.doctor ? rx.doctor.firstName + ' ' + rx.doctor.lastName : '')} on {new Date(rx.createdAt).toLocaleDateString()}
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table className="emr-table" style={{ margin: 0 }}>
                      <thead>
                        <tr>
                          <th>Drug & Dose</th>
                          <th>Frequency</th>
                          <th>Route</th>
                          <th>Administration History</th>
                          <th style={{ width: 180 }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rx.lines.map((line: any) => (
                          <tr key={line.id} style={{ opacity: line.status === "CANCELLED" ? 0.6 : line.status === "PENDING" ? 0.5 : 1 }}>
                            <td>
                              <strong>{line.drugName}</strong>
                              {line.status === "CANCELLED" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--red-400)", color: "#fff", padding: "2px 6px", borderRadius: 10 }}>Discontinued</span>}
                              {line.status === "PENDING" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--amber-500)", color: "#000", padding: "2px 6px", borderRadius: 10 }}>Awaiting pharmacy</span>}
                              <br/>
                              <span style={{ color: "var(--teal-400)" }}>{line.dose}</span>
                              {line.notes && (
                                <div style={{ fontSize: "0.75rem", color: "var(--orange-400)", marginTop: 4, display: "flex", flexDirection: "column", gap: 2 }}>
                                  {line.notes.split(" | ").map((note: string, i: number) => (
                                    <div key={i}>{note}</div>
                                  ))}
                                </div>
                              )}
                              {line.dispenses && line.dispenses[0] && (
                                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 4 }}>
                                  Dispensed: {new Date(line.dispenses[0].dispensedAt).toLocaleDateString()}
                                </div>
                              )}
                            </td>
                            <td>{line.frequency} <br/> <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>for {line.duration}</span></td>
                            <td>{line.route}</td>
                            <td>
                              {line.administrations.length > 0 ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                  {(expandedMar[line.id] ? line.administrations : line.administrations.slice(0, 2)).map((admin: any) => (
                                    <div key={admin.id} style={{ fontSize: "0.8rem", background: "rgba(52,211,153,0.1)", color: "var(--green-400)", padding: "2px 8px", borderRadius: 10, display: "inline-block", width: "fit-content" }}>
                                      ✓ Given {new Date(admin.administeredAt).toLocaleDateString([], { day: '2-digit', month: 'short' })} {new Date(admin.administeredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} by {admin.administeredBy?.firstName} {admin.administeredBy?.lastName}
                                    </div>
                                  ))}
                                  {line.administrations.length > 2 && (
                                    <button onClick={() => setExpandedMar(p => ({ ...p, [line.id]: !p[line.id] }))} style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", padding: 0, textAlign: "left", width: "fit-content" }}>
                                      {expandedMar[line.id] ? "Collapse ↑" : `+${line.administrations.length - 2} more ↓`}
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: "0.85rem" }}>Not given yet</span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                {line.status === "CANCELLED" ? (
                                  <button onClick={() => handleRecommence(line.id)} className="btn btn-sm" style={{ background: "rgba(52,211,153,0.1)", color: "var(--green-400)", border: "1px solid var(--green-400)" }}>Recommence</button>
                                ) : (
                                  <>
                                    <button onClick={() => handleEdit(line.id, line)} className="btn btn-sm" style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)" }}>Edit</button>
                                    <button onClick={() => handleDiscontinue(line.id)} className="btn btn-sm" style={{ background: "rgba(239,68,68,0.1)", color: "var(--red-400)", border: "1px solid var(--red-400)" }}>Discontinue</button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "ivfluids" && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>IV Fluids</h2>
            {ivFluidLines.length === 0 && <p style={{ color: "var(--text-muted)" }}>No IV fluids prescribed.</p>}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {ivFluidLines.map((line: any) => {
                const running = line.ivFluidAdministrations?.find((a: any) => !a.stoppedAt);
                const history = line.ivFluidAdministrations?.filter((a: any) => a.stoppedAt) || [];
                return (
                  <div key={line.id} style={{ border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: 16, opacity: line.status === "CANCELLED" ? 0.6 : 1 }}>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 6 }}>
                      Prescribed by Dr. {(line.rxDoctor ? line.rxDoctor.firstName + " " + line.rxDoctor.lastName : "")} on {new Date(line.rxCreatedAt).toLocaleDateString()}
                    </div>
                    <div>
                      <strong>{line.drugItem?.brandName ? `${line.drugItem.brandName} — ${line.drugItem.genericName}` : line.drugName}</strong>{" "}
                      <span style={{ color: "var(--teal-400)" }}>{line.dose}</span>
                      {line.status === "CANCELLED" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--red-400)", color: "#fff", padding: "2px 6px", borderRadius: 10 }}>Discontinued</span>}
                      {line.status === "PENDING" && <span style={{ marginLeft: 8, fontSize: "0.7rem", background: "var(--amber-500)", color: "#000", padding: "2px 6px", borderRadius: 10 }}>Awaiting pharmacy</span>}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{line.frequency} for {line.duration} • {line.route}</div>
                    </div>

                    {running ? (
                      <div style={{ marginTop: 12, padding: "10px 12px", background: "rgba(52,211,153,0.08)", border: "1px solid rgba(52,211,153,0.3)", borderRadius: "var(--radius-md)", fontSize: "0.85rem" }}>
                        <span style={{ color: "var(--green-400)", fontWeight: 700 }}>● Running</span> — started {new Date(running.startedAt).toLocaleString()} by {running.startedBy?.firstName} {running.startedBy?.lastName}
                        {running.dropsPerMinute != null && <> • {running.dropsPerMinute} drops/min</>}
                        {running.volumeMl != null && <> • {running.volumeMl} ml</>}
                        {running.notes && <div style={{ fontSize: "0.75rem", color: "var(--orange-400)", marginTop: 6 }}>{running.notes}</div>}
                        <IvRateHistory changes={running.changes} />
                      </div>
                    ) : (
                      <div style={{ marginTop: 12, fontSize: "0.85rem", color: "var(--text-muted)", fontStyle: "italic" }}>Not currently running</div>
                    )}

                    {history.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 4 }}>History</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          {history.map((a: any) => (
                            <div key={a.id} style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                              {new Date(a.startedAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} → {new Date(a.stoppedAt).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                              {a.dropsPerMinute != null && ` • ${a.dropsPerMinute} drops/min`}
                              {a.volumeMl != null && ` • ${a.volumeMl} ml`}
                              {" "}by {a.startedBy?.firstName} {a.startedBy?.lastName}
                              {a.notes && <span style={{ color: "var(--orange-400)" }}> — {a.notes}</span>}
                              {a.stoppedBy && <span> · stopped by {a.stoppedBy.firstName} {a.stoppedBy.lastName}</span>}
                              <IvRateHistory changes={a.changes} />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === "operation-notes" && (
          <div className="glass animate-fade-up" style={{ padding: 24, maxWidth: "100%", overflowX: "hidden" }}>
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>🔪 Procedure / Operation Note</h2>

            {savedOpNoteId && (
              <div style={{ marginBottom: 20, padding: 16, borderRadius: "var(--radius-md)", background: "rgba(16,185,129,0.08)", border: "1px solid var(--green-500)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span>Operative note saved. The post-op plan, prescriptions and investigations go on a progress note.</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => { setSavedOpNoteId(null); setActiveTab("round"); }}>Write post-op orders →</button>
              </div>
            )}

            {theatreCases.length > 0 && (
              <div style={{ marginBottom: 30 }}>
                <h3 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Theatre Cases This Admission</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {theatreCases.map((c) => (
                    <div key={c.id} style={{ padding: "12px 16px", background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <div>
                        <strong>{c.procedureName}</strong>
                        <span style={{ marginLeft: 10, fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(c.scheduledStart).toLocaleString()}</span>
                        <span className={`badge ${THEATRE_STATUS_BADGE[c.status] || "badge-slate"}`} style={{ marginLeft: 10 }}>{c.status.replace(/_/g, " ")}</span>
                      </div>
                      <span style={{ fontSize: "0.85rem", color: c.operationNoteId ? "var(--green-400)" : "var(--text-muted)" }}>
                        {c.operationNoteId ? "✓ Operative note recorded in theatre" : c.status === "CANCELLED" ? "Cancelled" : "Operative note to be recorded from the Theatre queue"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {opNotes.length > 0 && (
              <div style={{ marginBottom: 30 }}>
                <h3 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Operation Notes</h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {opNotes.map((note: any) => (
                    <div key={note.id} style={{ padding: 16, background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
                        <div>
                          <strong style={{ fontSize: "1.1rem", color: "var(--teal-400)" }}>{note.procedure}</strong>
                          <span className={`badge ${note.theaterCase ? "badge-teal" : "badge-slate"}`} style={{ marginLeft: 10 }}>{note.theaterCase ? "Recorded in theatre" : "Recorded on the ward"}</span>
                        </div>
                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{new Date(note.createdAt).toLocaleString()}{note.createdBy ? ` · ${note.createdBy.firstName} ${note.createdBy.lastName}` : ""}</span>
                      </div>
                      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: "0.85rem" }}>
                        <div><span style={{ color: "var(--text-muted)" }}>Surgeon:</span> {note.surgeon}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Anaesthetist:</span> {note.anaesthetist || "—"}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Assistant:</span> {note.assistant || "—"}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Anaesthesia:</span> {note.anaesthesiaType || "—"}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Pre-Op Dx:</span> {note.preOpDiagnosis}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Post-Op Dx:</span> {note.postOpDiagnosis}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Specimen:</span> {note.specimenSample || "—"}</div>
                        <div><span style={{ color: "var(--text-muted)" }}>Est. Blood Loss:</span> {note.estimatedBloodLossMl != null ? `${note.estimatedBloodLossMl} ml` : "—"}</div>
                        <div style={{ gridColumn: "1 / -1", marginTop: 8 }}><strong style={{ color: "var(--text-muted)" }}>Findings:</strong><p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{note.findings}</p></div>
                        <div style={{ gridColumn: "1 / -1" }}><strong style={{ color: "var(--text-muted)" }}>Procedure Details:</strong><p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{note.procedureDetails}</p></div>
                        {note.images?.length > 0 && (
                          <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
                            {note.images.map((img: any) => (
                              <figure key={img.id} style={{ margin: 0, width: 120 }}>
                                <img src={img.fileUrl} alt={img.caption || "Operation image"} style={{ width: "100%", height: 90, objectFit: "cover", borderRadius: 6, border: "1px solid var(--border-color)" }} />
                                {img.caption && <figcaption style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{img.caption}</figcaption>}
                              </figure>
                            ))}
                          </div>
                        )}
                        {/* Only notes from the old ward form had their own "Post-Op Review"
                            encounter; a theatre note's encounter is the booking consultation,
                            whose plan is pre-op and mustn't be shown as post-op orders. */}
                        {note.encounter?.consultationType === "Post-Op Review" && note.encounter?.managementPlan && (
                          <div style={{ gridColumn: "1 / -1", marginTop: 8, padding: 12, background: "rgba(0,0,0,0.2)", borderRadius: "var(--radius-sm)" }}>
                            <strong style={{ color: "var(--teal-300)" }}>Post-Operative Plan & Orders:</strong>
                            <p style={{ margin: "4px 0", whiteSpace: "pre-wrap" }}>{note.encounter.managementPlan}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ borderTop: opNotes.length > 0 || theatreCases.length > 0 ? "1px solid var(--border-color)" : "none", paddingTop: opNotes.length > 0 || theatreCases.length > 0 ? 20 : 0 }}>
              {!showOpNoteForm ? (
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowOpNoteForm(true)}>+ Record a procedure done outside theatre</button>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Operations booked through theatre are recorded from the Theatre queue.</span>
                </div>
              ) : (
                <>
                  <h3 style={{ fontSize: "1.1rem", marginBottom: 16 }}>Procedure Done Outside Theatre</h3>
                  {theatreCases.some((c) => !c.operationNoteId && c.status !== "CANCELLED") && (
                    <div style={{ marginBottom: 16, padding: 12, borderRadius: "var(--radius-sm)", background: "rgba(245,158,11,0.08)", border: "1px solid var(--amber-500)", fontSize: "0.85rem" }}>
                      This admission has a theatre case still waiting for its operative note. Record that one from the Theatre queue so it&apos;s linked to the case — don&apos;t write it again here.
                    </div>
                  )}
                  <OperationNoteForm
                    save={async (fields) => (await api.post("/operation-notes", {
                      ...fields,
                      patientId: admission.patientId,
                      admissionId,
                      estimatedBloodLossMl: fields.estimatedBloodLossMl || undefined,
                    })).data}
                    onSaved={(note) => { setShowOpNoteForm(false); setSavedOpNoteId(note.id); refetchOpNotes(); }}
                    onCancel={() => setShowOpNoteForm(false)}
                  />
                </>
              )}
            </div>
          </div>
        )}
        {activeTab === "consents" && admission?.patientId && (
          <div className="glass animate-fade-up" style={{ padding: 24 }}>
            <ConsentHistoryPanel
              patientId={admission.patientId}
              patientName={`${admission.patient?.firstName ?? ""} ${admission.patient?.lastName ?? ""}`.trim()}
              admissionId={admission.id}
              canCreate={true}
            />
          </div>
        )}

      </div>
      {showHistoryModal && admission?.patientId && (
        <PatientHistoryModal patientId={admission.patientId} onClose={() => setShowHistoryModal(false)} />
      )}

      {showMedicalReportModal && admission?.patient && (
        <MedicalReportModal
          initialPatient={admission.patient}
          onClose={() => setShowMedicalReportModal(false)}
          onSuccess={() => {
            setShowMedicalReportModal(false);
            toast.success("Medical Report issued!");
          }}
        />
      )}

      {showBirthCertModal && admission?.patient && (
        <BirthCertificateModal
          initialMother={admission.patient}
          onClose={() => setShowBirthCertModal(false)}
          onSuccess={() => {
            setShowBirthCertModal(false);
            toast.success("Birth Certificate issued!");
          }}
        />
      )}

      {showDeathCertModal && admission?.patient && (
        <DeathCertificateModal
          initialPatient={admission.patient}
          onClose={() => setShowDeathCertModal(false)}
          onSuccess={() => {
            setShowDeathCertModal(false);
            toast.success("Death Certificate issued!");
          }}
        />
      )}

      {showTransferWard && admission?.status==="ACTIVE" && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-scale-in" style={{ width: "100%", maxWidth: 420, padding: 24 }}>
            <h2 style={{ marginTop: 0, marginBottom: 8, fontSize: "1.25rem" }}>Transfer to Another Ward</h2>
            <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", marginBottom: 20 }}>
              Moves <strong>{admission.patient?.firstName} {admission.patient?.lastName}</strong> out of <strong>{admission.ward?.name || admission.bed?.ward?.name}</strong> — the current bed is freed and a nurse will need to assign a bed in the new ward.
            </p>
            <label className="form-label">New Ward</label>
            <SearchableSelect className="form-control" value={transferWardId} onChange={e => setTransferWardId(e.target.value)} style={{ marginBottom: 24 }}>
              <option value="">-- Select ward --</option>
              {wards.filter(w => w.id !== admission.wardId).map(w => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </SearchableSelect>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => { setShowTransferWard(false); setTransferWardId(""); }} disabled={transferring}>Cancel</button>
              <button className="btn btn-primary" onClick={handleTransferWard} disabled={!transferWardId || transferring}>
                {transferring ? "Transferring..." : "Confirm Transfer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
