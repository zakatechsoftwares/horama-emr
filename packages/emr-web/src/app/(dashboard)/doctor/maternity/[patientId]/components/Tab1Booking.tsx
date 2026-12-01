"use client";
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SearchableSelect } from "@/components/SearchableSelect";
import { eddFromLmp, formatCalendarDate } from "@/lib/pregnancy";

const PMH_FIELDS = [
  { key: "hypertension", label: "Hypertension", detailKey: "hypertensionDetails" },
  { key: "chestDisease", label: "Chest Disease", detailKey: "chestDiseaseDetails" },
  { key: "kidneyDisease", label: "Kidney Disease", detailKey: "kidneyDiseaseDetails" },
  { key: "bloodTransfusion", label: "Blood Transfusion", detailKey: "bloodTransfusionDetails" },
  { key: "diabetesMellitus", label: "Diabetes Mellitus", detailKey: "diabetesMellitusDetails" },
  { key: "asthma", label: "Asthma", detailKey: "asthmaDetails" },
  { key: "epilepsy", label: "Epilepsy", detailKey: "epilepsyDetails" },
];

const FH_FIELDS = [
  { key: "fhMultiplePregnancy", label: "Multiple Pregnancy", detailKey: "fhMultipleRelation" },
  { key: "fhTuberculosis", label: "Tuberculosis", detailKey: "fhTuberculosisDetails" },
  { key: "fhSickleCell", label: "Sickle Cell", detailKey: "fhSickleCellRelation" },
  { key: "fhDiabetes", label: "Diabetes", detailKey: "fhDiabetesRelation" },
  { key: "fhHeartDisease", label: "Cardiac Disease", detailKey: "fhHeartRelation" },
  { key: "fhHypertension", label: "Hypertension", detailKey: "fhHypertensionRelation" },
];

const PREGNANCY_OUTCOMES = [
  { value: "LIVE_BIRTH", label: "Live Birth / Delivery" },
  { value: "MISCARRIAGE", label: "Miscarriage" },
  { value: "ECTOPIC_PREGNANCY", label: "Ectopic Pregnancy" },
  { value: "MOLAR_PREGNANCY", label: "Gestational Trophoblastic Disease (Molar Pregnancy)" },
  { value: "OTHER", label: "Other" },
];
const PREGNANCY_OUTCOME_LABELS: Record<string, string> = Object.fromEntries(PREGNANCY_OUTCOMES.map(o => [o.value, o.label]));
const MANAGEMENT_PLACEHOLDERS: Record<string, string> = {
  MISCARRIAGE: "e.g. Managed medically with misoprostol",
  ECTOPIC_PREGNANCY: "e.g. Salpingectomy performed",
  MOLAR_PREGNANCY: "e.g. Evacuation of molar tissue, hCG follow-up initiated",
  OTHER: "Describe management / complications...",
};

const SYMPTOMS = [
  { key: "bleeding", label: "Bleeding" },
  { key: "vaginalDischarge", label: "Vaginal Discharge" },
  { key: "urinarySymptoms", label: "Urinary Symptoms" },
  { key: "fever", label: "Fever" },
  { key: "drainageOfLiquor", label: "Drainage of Liquor" },
  { key: "reducedFetalMovement", label: "Reduced Fetal Movement" }
];

export function Tab1Booking({ 
  booking, setBooking,
  medicalHistory, setMedicalHistory,
  previousPregnancies, setPreviousPregnancies, onDeletePregnancy,
  primaryAssessment, setPrimaryAssessment,
  patientId, onSaveDraft,
  isReadOnly, onSave, saving 
}: any) {

  // Update Medical History helper
  // Update Medical History helper
  const handleMhChange = (key: string, val: any) => setMedicalHistory((prev: any) => ({ ...prev, [key]: val }));
  const handlePAChange = (key: string, val: any) => setPrimaryAssessment((prev: any) => ({ ...prev, [key]: val }));
  const handleBookingChange = (key: string, val: any) => setBooking((prev: any) => ({ ...prev, [key]: val }));

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // modeOfDelivery is stored as "CS" or "CS: <details>" (see pregForm below), so a
  // prefix check catches both rather than an exact-equality check.
  const isCsDelivery = (p: any) => typeof p.modeOfDelivery === "string" && p.modeOfDelivery.toUpperCase().startsWith("CS");
  const csCount = previousPregnancies.filter(isCsDelivery).length;

  // Billing plan option labels come from the actual ANC-category Service catalog
  // (whatever an admin has configured under Admin -> Services, category ANC) rather
  // than a hardcoded description, so the doctor sees the real plan name and price —
  // resolveAncBilling on the backend looks these same codes up (encountersController.ts).
  const { data: ancServices = [] } = useQuery({
    queryKey: ["anc-billing-services"],
    queryFn: () => api.get("/services").then((r) => (r.data || []).filter((s: any) => s.category === "ANC")),
  });
  const ancBookService = ancServices.find((s: any) => s.code === "ANC-BOOK");
  const ancPkgService = ancServices.find((s: any) => s.code === "ANC-PKG");
  const payAsYouGoLabel = ancBookService
    ? `${ancBookService.name} (₦${Number(ancBookService.price).toLocaleString()} booking + each visit/order billed separately)`
    : "Pay-as-you-go (booking + each visit/order billed separately)";
  const allInclusiveLabel = ancPkgService
    ? `${ancPkgService.name} (₦${Number(ancPkgService.price).toLocaleString()} — covers booking + next 8 follow-up fees)`
    : "All-Inclusive Package (covers booking + next 8 follow-up fees)";

  // Same rule and calendar-day handling as the server (lib/pregnancy).
  const calcEDD = (lmpDate: string) => (lmpDate ? formatCalendarDate(eddFromLmp(lmpDate)) : "");
  
  const [expandedSection, setExpandedSection] = useState({
    indexPregnancy: false,
    pmh: false,
    fh: false
  });

  const toggleSection = (sec: string) => setExpandedSection((prev: any) => ({ ...prev, [sec]: !prev[sec] }));

  const DEFAULT_BABY = { birthWeight: "", sex: "Male", statusOfChild: "Alive", statusOfChildDetails: "" };

  const DEFAULT_PREG_FORM = {
    outcomeType: "LIVE_BIRTH",
    dateOfBirth: "",
    durationOfPregnancy: "",
    pregnancyLabourPuerperium: "Uncomplicated",
    pregnancyLabourPuerperiumDetails: "",
    modeOfDelivery: "SVD",
    modeOfDeliveryDetails: "",
    numberOfBabies: 1,
    babies: [{ ...DEFAULT_BABY }],
    managementDetails: ""
  };

  const [showPregModal, setShowPregModal] = useState(false);
  const [pregForm, setPregForm] = useState({
    ...DEFAULT_PREG_FORM
  });
  // Index into previousPregnancies being edited, or null when the modal is adding a
  // brand-new entry. handleSavePregnancy branches on this rather than having two
  // separate save handlers.
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const handleNumberOfBabiesChange = (n: number) => {
    const count = Math.max(1, Math.min(6, Number.isFinite(n) ? n : 1));
    setPregForm((prev) => {
      const babies = [...prev.babies];
      while (babies.length < count) babies.push({ ...DEFAULT_BABY });
      babies.length = count;
      return { ...prev, numberOfBabies: count, babies };
    });
  };

  const handleBabyFieldChange = (idx: number, field: keyof typeof DEFAULT_BABY, value: string) => {
    setPregForm((prev) => {
      const babies = [...prev.babies];
      babies[idx] = { ...babies[idx], [field]: value };
      return { ...prev, babies };
    });
  };

  const handleSavePregnancy = (e: React.FormEvent) => {
    e.preventDefault();

    const isLiveBirth = pregForm.outcomeType === "LIVE_BIRTH";

    let modStr = pregForm.modeOfDelivery;
    if ((modStr === "CS" || modStr === "Instrumental") && pregForm.modeOfDeliveryDetails) {
      modStr += `: ${pregForm.modeOfDeliveryDetails}`;
    }

    const cleanedBabies = pregForm.babies.map((b) => {
      let statusStr = b.statusOfChild;
      if (statusStr === "Dead" && b.statusOfChildDetails) statusStr += `: ${b.statusOfChildDetails}`;
      return { birthWeight: b.birthWeight, sex: b.sex, statusOfChild: statusStr };
    });

    const existing = editingIndex !== null ? previousPregnancies[editingIndex] : null;

    const pregData = {
      // Editing keeps the original id/orderNumber (so an already-persisted entry
      // updates in place instead of looking like a new one); adding mints a fresh
      // draft-* id, resolved to a real one on save (see handleSaveTab1 in page.tsx).
      id: existing?.id ?? ("draft-" + Date.now()),
      orderNumber: existing?.orderNumber ?? (previousPregnancies.length + 1),
      outcomeType: pregForm.outcomeType,
      dateOfBirth: pregForm.dateOfBirth,
      durationOfPregnancy: pregForm.durationOfPregnancy,
      pregnancyLabourPuerperium: isLiveBirth
        ? (pregForm.pregnancyLabourPuerperium === "Complicated"
          ? `Complicated: ${pregForm.pregnancyLabourPuerperiumDetails}`
          : "Uncomplicated")
        : null,
      modeOfDelivery: isLiveBirth ? modStr : null,
      // birthWeight/sex/statusOfChild always carry baby #1 (so a plain single-baby
      // reader still works); babies only gets set for an actual multiple pregnancy.
      birthWeight: isLiveBirth ? cleanedBabies[0]?.birthWeight : null,
      sex: isLiveBirth ? cleanedBabies[0]?.sex : null,
      statusOfChild: isLiveBirth ? cleanedBabies[0]?.statusOfChild : null,
      babies: isLiveBirth && cleanedBabies.length > 1 ? cleanedBabies : null,
      managementDetails: isLiveBirth ? null : pregForm.managementDetails
    };

    if (editingIndex !== null) {
      const updated = [...previousPregnancies];
      updated[editingIndex] = pregData;
      setPreviousPregnancies(updated);
    } else {
      setPreviousPregnancies([...previousPregnancies, pregData]);
    }
    setPregForm(DEFAULT_PREG_FORM);
    setEditingIndex(null);
    setShowPregModal(false);
  };

  // Reverses the "CS: <details>" / "Complicated: <details>" / "Dead: <details>"
  // string-combining handleSavePregnancy does on save, so the edit modal re-opens
  // with the same split fields the doctor originally filled in.
  const handleEditPregnancy = (idx: number) => {
    const p = previousPregnancies[idx];
    const isLiveBirth = (p.outcomeType || "LIVE_BIRTH") === "LIVE_BIRTH";

    let modeOfDelivery = "SVD";
    let modeOfDeliveryDetails = "";
    if (typeof p.modeOfDelivery === "string") {
      const [mode, ...rest] = p.modeOfDelivery.split(": ");
      modeOfDelivery = mode;
      modeOfDeliveryDetails = rest.join(": ");
    }

    let pregnancyLabourPuerperium = "Uncomplicated";
    let pregnancyLabourPuerperiumDetails = "";
    if (typeof p.pregnancyLabourPuerperium === "string" && p.pregnancyLabourPuerperium.startsWith("Complicated")) {
      pregnancyLabourPuerperium = "Complicated";
      pregnancyLabourPuerperiumDetails = p.pregnancyLabourPuerperium.replace(/^Complicated:\s*/, "");
    }

    const sourceBabies = Array.isArray(p.babies) && p.babies.length > 1
      ? p.babies
      : [{ birthWeight: p.birthWeight, sex: p.sex, statusOfChild: p.statusOfChild }];

    const babies = sourceBabies.map((b: any) => {
      let statusOfChild = "Alive";
      let statusOfChildDetails = "";
      if (typeof b.statusOfChild === "string" && b.statusOfChild.startsWith("Dead")) {
        statusOfChild = "Dead";
        statusOfChildDetails = b.statusOfChild.replace(/^Dead:\s*/, "");
      } else if (b.statusOfChild) {
        statusOfChild = b.statusOfChild;
      }
      return { birthWeight: b.birthWeight || "", sex: b.sex || "Male", statusOfChild, statusOfChildDetails };
    });

    setPregForm({
      outcomeType: p.outcomeType || "LIVE_BIRTH",
      dateOfBirth: p.dateOfBirth ? new Date(p.dateOfBirth).toISOString().split("T")[0] : "",
      durationOfPregnancy: p.durationOfPregnancy || "",
      pregnancyLabourPuerperium,
      pregnancyLabourPuerperiumDetails,
      modeOfDelivery: isLiveBirth ? modeOfDelivery : "SVD",
      modeOfDeliveryDetails,
      numberOfBabies: babies.length,
      babies,
      managementDetails: p.managementDetails || ""
    });
    setEditingIndex(idx);
    setShowPregModal(true);
  };

  const handleRemovePregnancy = (idx: number) => {
    const updated = [...previousPregnancies];
    const [removed] = updated.splice(idx, 1);
    setPreviousPregnancies(updated);
    // Only real (already-persisted) entries need a backend delete on save — a
    // draft-* entry was never sent to the server, so just dropping it locally is enough.
    if (removed?.id && !String(removed.id).startsWith("draft-") && onDeletePregnancy) {
      onDeletePregnancy(removed.id);
    }
  };
  
  return (
    <fieldset disabled={isReadOnly} style={{ border: "none", padding: 0, margin: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        
        {isReadOnly && (
          <div className="badge badge-teal" style={{ width: "100%", padding: "12px 16px", borderRadius: 8, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: 8 }}>
            🔒 ANC Booking Record Locked — the 24-hour edit window after Primary Assessment has expired.
          </div>
        )}

        {/* Booking & Partner Details */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Booking & Partner Details</h3>
        
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px", marginBottom: "16px" }}>
          <div>
            <label className="form-label">LMP (Last Menstrual Period)</label>
            <input 
              type="date" 
              className="form-control" 
              value={booking.lmp ? new Date(booking.lmp).toISOString().split('T')[0] : ""} 
              onChange={e => handleBookingChange("lmp", e.target.value)} 
            />
            {booking.lmp && (
              <div style={{ marginTop: 4, fontSize: "0.8rem", color: "var(--teal-400)", fontWeight: 600 }}>
                EDD: {calcEDD(booking.lmp)}
              </div>
            )}
          </div>
          <div>
            <label className="form-label">ANC Billing Plan</label>
            <SearchableSelect className="form-control" value={booking.billingPlan || "PAY_AS_YOU_GO"} onChange={e => handleBookingChange("billingPlan", e.target.value)}>
              <option value="PAY_AS_YOU_GO">{payAsYouGoLabel}</option>
              <option value="ALL_INCLUSIVE">{allInclusiveLabel}</option>
            </SearchableSelect>
            <div style={{ marginTop: 4, fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Chosen once at booking and locked in for this pregnancy.
            </div>
          </div>
        </div>

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "16px", marginBottom: "24px" }}>
          <div>
            <label className="form-label">Gravida (Total Pregnancies)</label>
            <input type="number" className="form-control" value={booking.gravida || 1} onChange={e => handleBookingChange("gravida", parseInt(e.target.value) || 1)} />
          </div>
          <div>
            <label className="form-label">Para (Deliveries &gt; 28 wks)</label>
            <input type="number" className="form-control" value={booking.para || 0} onChange={e => handleBookingChange("para", parseInt(e.target.value) || 0)} />
          </div>
          <div>
            <label className="form-label">Miscarriages</label>
            <input type="number" className="form-control" value={booking.miscarriages || 0} onChange={e => handleBookingChange("miscarriages", parseInt(e.target.value) || 0)} />
          </div>
          <div>
            <label className="form-label">Living Children</label>
            <input type="number" className="form-control" value={booking.livingChildren || 0} onChange={e => handleBookingChange("livingChildren", parseInt(e.target.value) || 0)} />
          </div>
        </div>

        <h4 style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--text-muted)", marginBottom: "12px", borderBottom: "1px solid var(--border-color)", paddingBottom: "8px" }}>Partner / Husband Details</h4>
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <div>
            <label className="form-label">Name</label>
            <input type="text" className="form-control" placeholder="Full name" value={booking.husbandName || ""} onChange={e => handleBookingChange("husbandName", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Phone</label>
            <input type="text" className="form-control" placeholder="Phone number" value={booking.husbandPhone || ""} onChange={e => handleBookingChange("husbandPhone", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Occupation</label>
            <input type="text" className="form-control" placeholder="Occupation" value={booking.husbandOccupation || ""} onChange={e => handleBookingChange("husbandOccupation", e.target.value)} />
          </div>
          <div>
            <label className="form-label">Address</label>
            <input type="text" className="form-control" placeholder="Address" value={booking.husbandAddress || ""} onChange={e => handleBookingChange("husbandAddress", e.target.value)} />
          </div>
        </div>
      </div>
      
      {/* 0. History of Index Pregnancy */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => toggleSection('indexPregnancy')}>
          <h3 className="section-title" style={{ margin: 0 }}>History of Index Pregnancy</h3>
          <button type="button" className="btn btn-secondary btn-sm">{expandedSection.indexPregnancy ? "Fold ▲" : "Open ▼"}</button>
        </div>
        
        {expandedSection.indexPregnancy && (
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: 20 }}>
            {SYMPTOMS.map(s => {
               // `has_${s.key}` is local-only UI state for whether to show the detail
               // input during this editing session — it isn't persisted (the backend
               // strips it), so after a reload fall back to "does the saved detail
               // text exist" to keep the checkbox in sync with what's actually saved.
               const isChecked = primaryAssessment[`has_${s.key}`] === true || primaryAssessment[`has_${s.key}`] === "true" || Boolean(primaryAssessment[s.key]);
               return (
                <div key={s.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div 
                    className="checkbox-pill" 
                    style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: isChecked ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}
                    onClick={() => {
                      const newVal = !isChecked;
                      handlePAChange(`has_${s.key}`, newVal);
                      if (!newVal) handlePAChange(s.key, "");
                    }}
                  >
                    <div style={{ width: 16, height: 16, borderRadius: 4, border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, background: isChecked ? "var(--teal-500)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {isChecked && <span style={{ color: "#fff", fontSize: 10 }}>✓</span>}
                    </div>
                    {s.label}
                  </div>
                  {isChecked && (
                    <input 
                      type="text" 
                      className="form-control" 
                      placeholder={`Details about ${s.label.toLowerCase()}...`}
                      value={primaryAssessment[s.key] || ""}
                      onChange={e => handlePAChange(s.key, e.target.value)}
                    />
                  )}
                </div>
               )
            })}
          </div>
        )}
      </div>

      {/* 1. Past Medical History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => toggleSection('pmh')}>
          <h3 className="section-title" style={{ margin: 0 }}>Past Medical History</h3>
          <button type="button" className="btn btn-secondary btn-sm">{expandedSection.pmh ? "Fold ▲" : "Open ▼"}</button>
        </div>
        
        {expandedSection.pmh && (
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: 20 }}>
            {PMH_FIELDS.map(f => {
              const isChecked = !!medicalHistory[f.key];
              return (
              <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div 
                  className="checkbox-pill" 
                  style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: isChecked ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}
                  onClick={() => {
                    const newVal = !isChecked;
                    handleMhChange(f.key, newVal);
                    if (!newVal) handleMhChange(f.detailKey, "");
                  }}
                >
                  <div style={{ width: 16, height: 16, borderRadius: 4, border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, background: isChecked ? "var(--teal-500)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {isChecked && <span style={{ color: "#fff", fontSize: 10 }}>✓</span>}
                  </div>
                  {f.label}
                </div>
                {isChecked && (
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder={`Details about ${f.label.toLowerCase()}...`}
                    value={medicalHistory[f.detailKey] || ""}
                    onChange={e => handleMhChange(f.detailKey, e.target.value)}
                  />
                )}
              </div>
              )
            })}
            <div style={{ gridColumn: "span 2", marginTop: 8 }}>
              <label className="form-label">Other Past History</label>
              <input type="text" className="form-control" value={medicalHistory.otherPastHistory || ""} onChange={e => handleMhChange("otherPastHistory", e.target.value)} />
            </div>
            <div style={{ gridColumn: "span 2", marginTop: 8, padding: 12, background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.25)", borderRadius: 8 }}>
              <label className="form-label" style={{ color: "var(--red-400)" }}>🚩 Red Flag</label>
              <input
                type="text"
                className="form-control"
                placeholder="Anything significant that should stand out on this ANC record, e.g. Previous eclampsia..."
                value={medicalHistory.redFlag || ""}
                onChange={e => handleMhChange("redFlag", e.target.value)}
              />
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 6 }}>
                Shown as a red flag badge at the top of this patient's ANC record.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Family History */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }} onClick={() => toggleSection('fh')}>
          <h3 className="section-title" style={{ margin: 0 }}>Family History</h3>
          <button type="button" className="btn btn-secondary btn-sm">{expandedSection.fh ? "Fold ▲" : "Open ▼"}</button>
        </div>
        
        {expandedSection.fh && (
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: 20 }}>
            {FH_FIELDS.map(f => {
              const isChecked = !!medicalHistory[f.key];
              return (
              <div key={f.key} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div 
                  className="checkbox-pill" 
                  style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: isChecked ? "rgba(26,94,140,0.15)" : "transparent", border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, borderRadius: 8 }}
                  onClick={() => {
                    const newVal = !isChecked;
                    handleMhChange(f.key, newVal);
                    if (!newVal) handleMhChange(f.detailKey, "");
                  }}
                >
                  <div style={{ width: 16, height: 16, borderRadius: 4, border: `1px solid ${isChecked ? "var(--teal-500)" : "var(--border-color)"}`, background: isChecked ? "var(--teal-500)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {isChecked && <span style={{ color: "#fff", fontSize: 10 }}>✓</span>}
                  </div>
                  {f.label}
                </div>
                {isChecked && (
                  <input 
                    type="text" 
                    className="form-control" 
                    placeholder={`More details / Relationship...`}
                    value={medicalHistory[f.detailKey] || ""}
                    onChange={e => handleMhChange(f.detailKey, e.target.value)}
                  />
                )}
              </div>
              )
            })}
            <div style={{ gridColumn: "span 2", marginTop: 8 }}>
              <label className="form-label">Other Family History</label>
              <input type="text" className="form-control" value={medicalHistory.fhOther || ""} onChange={e => handleMhChange("fhOther", e.target.value)} />
            </div>
          </div>
        )}
      </div>

      {/* 3. Previous Pregnancies */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h3 className="section-title" style={{ margin: 0 }}>Previous Pregnancies</h3>
            {csCount > 0 && (
              <span style={{ background: "rgba(239,68,68,0.1)", color: "var(--red-400)", padding: "4px 8px", borderRadius: 4, fontSize: "0.8rem", fontWeight: 700 }}>
                {csCount} Previous CS
              </span>
            )}
          </div>
          {!isReadOnly && <button className="btn btn-primary btn-sm" onClick={() => { setPregForm(DEFAULT_PREG_FORM); setEditingIndex(null); setShowPregModal(true); }}>+ Add Pregnancy</button>}
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>No.</th>
                <th>Outcome</th>
                <th>Year</th>
                <th>Duration (wks)</th>
                <th>Preg, Labour & Puerperium</th>
                <th>Mode of Delivery</th>
                <th>Birth Weight (kg)</th>
                <th>Sex</th>
                <th>Status of Child</th>
                <th>Details</th>
                {!isReadOnly && <th style={{ width: 80, textAlign: "center" }}>Action</th>}
              </tr>
            </thead>
            <tbody>
              {previousPregnancies.length === 0 && (
                <tr><td colSpan={isReadOnly ? 10 : 11} style={{ textAlign: "center", padding: "24px", color: "var(--text-muted)" }}>No previous pregnancies recorded.</td></tr>
              )}
              {(() => { let csSeen = 0; return previousPregnancies.map((p: any, idx: number) => {
                const outcome = p.outcomeType || "LIVE_BIRTH";
                const isLiveBirth = outcome === "LIVE_BIRTH";
                const isCs = isCsDelivery(p);
                if (isCs) csSeen++;
                return (
                <tr key={p.id || idx}>
                  <td>{p.orderNumber || idx + 1}</td>
                  <td>
                    <span className={`badge ${isLiveBirth ? "badge-teal" : "badge-amber"}`}>{PREGNANCY_OUTCOME_LABELS[outcome] || outcome}</span>
                    {Array.isArray(p.babies) && p.babies.length > 1 && (
                      <span className="badge badge-amber" style={{ marginLeft: 6 }}>
                        {p.babies.length === 2 ? "Twins" : p.babies.length === 3 ? "Triplets" : p.babies.length === 4 ? "Quadruplets" : `${p.babies.length} babies`}
                      </span>
                    )}
                  </td>
                  <td>{p.dateOfBirth ? new Date(p.dateOfBirth).getFullYear() : "—"}</td>
                  <td>{p.durationOfPregnancy}</td>
                  <td>{p.pregnancyLabourPuerperium || "—"}</td>
                  <td>
                    {isCs ? (
                      <span style={{ color: "var(--red-400)", fontWeight: 600 }}>{p.modeOfDelivery} ({csSeen === 1 ? "1st" : csSeen === 2 ? "2nd" : csSeen === 3 ? "3rd" : `${csSeen}th`} CS)</span>
                    ) : (
                      p.modeOfDelivery || "—"
                    )}
                  </td>
                  <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.birthWeight || "—").join(", ") : (p.birthWeight || "—")}</td>
                  <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.sex || "—").join(", ") : (p.sex || "—")}</td>
                  <td>{Array.isArray(p.babies) && p.babies.length > 1 ? p.babies.map((b: any) => b.statusOfChild || "—").join(", ") : (p.statusOfChild || "—")}</td>
                  <td>{p.managementDetails || "—"}</td>
                  {!isReadOnly && (
                    <td style={{ textAlign: "center" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px" }}
                          onClick={() => handleEditPregnancy(idx)}
                          title="Edit pregnancy"
                        >
                          ✎
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ padding: "4px 8px", color: "var(--red-400)", border: "1px solid var(--red-400)", background: "transparent" }}
                          onClick={() => handleRemovePregnancy(idx)}
                          title="Remove pregnancy"
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
                );
              }); })()}
            </tbody>
          </table>
        </div>
      </div>

        {showPregModal && mounted && typeof document !== 'undefined' && createPortal(
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ width: "600px", padding: "24px" }}>
              <h3 className="section-title">{editingIndex !== null ? "Edit Previous Pregnancy" : "Add Previous Pregnancy"}</h3>
              <form className="max-md:!grid-cols-1" onSubmit={handleSavePregnancy} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: "16px" }}>
                <div style={{ gridColumn: "span 2" }}>
                  <label className="form-label">Pregnancy Outcome</label>
                  <SearchableSelect className="form-control" value={pregForm.outcomeType} onChange={e => setPregForm({ ...pregForm, outcomeType: e.target.value })}>
                    {PREGNANCY_OUTCOMES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </SearchableSelect>
                </div>

                {pregForm.outcomeType === "LIVE_BIRTH" ? (
                  <>
                    <div>
                      <label className="form-label">Date/Year of Delivery</label>
                      <input type="date" className="form-control" required value={pregForm.dateOfBirth} onChange={e => setPregForm({...pregForm, dateOfBirth: e.target.value})} />
                    </div>
                    <div>
                      <label className="form-label">Duration of Pregnancy (Weeks)</label>
                      <input type="number" className="form-control" value={pregForm.durationOfPregnancy} onChange={e => setPregForm({...pregForm, durationOfPregnancy: e.target.value})} />
                    </div>
                    <div>
                      <label className="form-label">Pregnancy, Labour & Puerperium</label>
                      <SearchableSelect className="form-control" value={pregForm.pregnancyLabourPuerperium} onChange={e => setPregForm({...pregForm, pregnancyLabourPuerperium: e.target.value})}>
                        <option value="Uncomplicated">Uncomplicated</option>
                        <option value="Complicated">Complicated</option>
                      </SearchableSelect>
                      {pregForm.pregnancyLabourPuerperium === "Complicated" && (
                        <input type="text" className="form-control" placeholder="Specify complications..." style={{ marginTop: 8 }} value={pregForm.pregnancyLabourPuerperiumDetails} onChange={e => setPregForm({...pregForm, pregnancyLabourPuerperiumDetails: e.target.value})} />
                      )}
                    </div>
                    <div>
                      <label className="form-label">Mode of Delivery</label>
                      <SearchableSelect className="form-control" value={pregForm.modeOfDelivery} onChange={e => setPregForm({...pregForm, modeOfDelivery: e.target.value})}>
                        <option value="SVD">SVD</option>
                        <option value="CS">Caesarean Section (CS)</option>
                        <option value="Instrumental">Instrumental</option>
                      </SearchableSelect>
                      {(pregForm.modeOfDelivery === "CS" || pregForm.modeOfDelivery === "Instrumental") && (
                        <input type="text" className="form-control" placeholder={`Specify ${pregForm.modeOfDelivery} details...`} style={{ marginTop: 8 }} value={pregForm.modeOfDeliveryDetails} onChange={e => setPregForm({...pregForm, modeOfDeliveryDetails: e.target.value})} />
                      )}
                    </div>
                    <div>
                      <label className="form-label">Number of Babies</label>
                      <input
                        type="number"
                        className="form-control"
                        min={1}
                        max={6}
                        value={pregForm.numberOfBabies}
                        onChange={e => handleNumberOfBabiesChange(parseInt(e.target.value, 10))}
                      />
                    </div>
                    <div style={{ gridColumn: "span 2", display: "flex", flexDirection: "column", gap: 12 }}>
                      {pregForm.babies.map((baby, i) => (
                        <div key={i} style={{ border: "1px solid var(--border-color)", borderRadius: 8, padding: 12 }}>
                          {pregForm.babies.length > 1 && (
                            <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 8, color: "var(--teal-400)" }}>Baby {i + 1}</div>
                          )}
                          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                            <div>
                              <label className="form-label">Birth Weight (kg)</label>
                              <input type="number" step="0.1" className="form-control" value={baby.birthWeight} onChange={e => handleBabyFieldChange(i, "birthWeight", e.target.value)} />
                            </div>
                            <div>
                              <label className="form-label">Sex</label>
                              <SearchableSelect className="form-control" value={baby.sex} onChange={e => handleBabyFieldChange(i, "sex", e.target.value)}>
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                              </SearchableSelect>
                            </div>
                            <div>
                              <label className="form-label">Status of Child</label>
                              <SearchableSelect className="form-control" value={baby.statusOfChild} onChange={e => handleBabyFieldChange(i, "statusOfChild", e.target.value)}>
                                <option value="Alive">Alive</option>
                                <option value="Dead">Dead</option>
                              </SearchableSelect>
                              {baby.statusOfChild === "Dead" && (
                                <input type="text" className="form-control" placeholder="Specify details..." style={{ marginTop: 8 }} value={baby.statusOfChildDetails} onChange={e => handleBabyFieldChange(i, "statusOfChildDetails", e.target.value)} />
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="form-label">Approx. Date</label>
                      <input type="date" className="form-control" value={pregForm.dateOfBirth} onChange={e => setPregForm({...pregForm, dateOfBirth: e.target.value})} />
                    </div>
                    <div>
                      <label className="form-label">Gestational Age at Outcome (Weeks)</label>
                      <input type="number" className="form-control" value={pregForm.durationOfPregnancy} onChange={e => setPregForm({...pregForm, durationOfPregnancy: e.target.value})} />
                    </div>
                    <div style={{ gridColumn: "span 2" }}>
                      <label className="form-label">Management / Complications</label>
                      <textarea className="form-control" rows={3} placeholder={MANAGEMENT_PLACEHOLDERS[pregForm.outcomeType] || "Describe management / complications..."} value={pregForm.managementDetails} onChange={e => setPregForm({...pregForm, managementDetails: e.target.value})} />
                    </div>
                  </>
                )}

                <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "16px" }}>
                  <button type="button" className="btn btn-secondary" onClick={() => { setPregForm(DEFAULT_PREG_FORM); setEditingIndex(null); setShowPregModal(false); }}>Cancel</button>
                  <button type="submit" className="btn btn-primary">{editingIndex !== null ? "Save Changes" : "Add Pregnancy"}</button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

        {/* Action Button */}
        {!isReadOnly && (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button className="btn btn-primary btn-lg" onClick={onSave} disabled={saving}>
              {saving ? "Saving..." : "Save Booking History"}
            </button>
          </div>
        )}

      </div>
    </fieldset>
  );
}
