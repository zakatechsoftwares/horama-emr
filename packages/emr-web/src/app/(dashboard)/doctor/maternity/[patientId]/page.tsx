"use client";
import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Tab1Booking } from "./components/Tab1Booking";
import { Tab2Assessment } from "./components/Tab2Assessment";
import { Tab3Visits } from "./components/Tab3Visits";
import { Tab4Pelvic } from "./components/Tab4Pelvic";
import { Tab5Postnatal } from "./components/Tab5Postnatal";
import { submitAncEncounter } from "./lib/ancBilling";
import { useAuthStore } from "@/store/authStore";
import { PatientHistoryModal } from "@/components/PatientHistoryModal";
import toast from "react-hot-toast";
import { gestationalAgeDays, formatGestationalAge, formatCalendarDate } from "@/lib/pregnancy";

export default function MaternityPatientBinder() {
  const { patientId } = useParams();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState(1);
  const [showRestoreBanner, setShowRestoreBanner] = useState(false);
  const [cachedDraft, setCachedDraft] = useState<any>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Global State for all tabs
  const [bookingData, setBookingData] = useState<any>({});
  const [medicalHistory, setMedicalHistory] = useState<any>({});
  const [primaryAssessment, setPrimaryAssessment] = useState<any>({});
  const [pelvicAssessment, setPelvicAssessment] = useState<any>({});
  const [previousPregnancies, setPreviousPregnancies] = useState<any[]>([]);
  const [deletedPregnancyIds, setDeletedPregnancyIds] = useState<string[]>([]);

  // 1. Fetch Patient
  const { data: patient, isLoading: loadingPatient } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => api.get(`/patients/${patientId}`).then((r) => r.data),
  });

  // 2. Fetch Active Booking
  const { data: bookings = [], isLoading: loadingBooking } = useQuery({
    queryKey: ["anc-bookings", patientId],
    queryFn: () => api.get(`/maternity/bookings/patient/${patientId}`).then((r) => r.data),
  });

  const activeBookingMeta = bookings.find((b: any) => b.status === "ACTIVE") || bookings[0];

  // A patient who already has an active booking should land straight on Follow-up
  // Visits, not have to click past the booking form they already completed. Runs
  // once, as soon as we know whether a booking exists — later creating a NEW
  // booking (which explicitly jumps to Tab 2 itself, see createBookingMutation)
  // must not be second-guessed by this effect firing again.
  const [initialTabResolved, setInitialTabResolved] = useState(false);
  useEffect(() => {
    if (initialTabResolved || loadingBooking) return;
    if (activeBookingMeta) setActiveTab(3);
    setInitialTabResolved(true);
  }, [initialTabResolved, loadingBooking, activeBookingMeta]);

  // 3. If active booking, fetch full booking details
  const { data: bookingDetails, isError: bookingDetailsError, refetch: refetchBookingDetails } = useQuery({
    queryKey: ["anc-booking", activeBookingMeta?.id],
    queryFn: () => api.get(`/maternity/bookings/${activeBookingMeta.id}`).then((r) => r.data),
    enabled: !!activeBookingMeta?.id
  });

  // Load from DB initially
  useEffect(() => {
    if (bookingDetails) {
      setBookingData(bookingDetails);
      setMedicalHistory(bookingDetails.medicalHistory || {});
      setPrimaryAssessment(bookingDetails.primaryAssessment || {});
      setPelvicAssessment(bookingDetails.pelvicAssessment || {});
      setPreviousPregnancies(bookingDetails.previousPregnancies || []);
    }
  }, [bookingDetails]);

  // Draft Handling
  useEffect(() => {
    if (!patientId || !activeBookingMeta?.id) return;
    const key = `emr_draft_anc_${patientId}_${activeBookingMeta.id}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Date.now() - parsed.timestamp < 24 * 60 * 60 * 1000) {
          setCachedDraft(parsed);
          setShowRestoreBanner(true);
        } else {
          localStorage.removeItem(key);
        }
      } catch (e) { }
    }
  }, [patientId, activeBookingMeta?.id]);

  useEffect(() => {
    if (!patientId || !activeBookingMeta?.id) return;
    const hasData = Object.keys(medicalHistory).length > 0 || Object.keys(primaryAssessment).length > 0;
    if (!hasData) return;
    
    const draft = {
      timestamp: Date.now(),
      bookingData,
      medicalHistory,
      primaryAssessment,
      pelvicAssessment,
      previousPregnancies
    };
    localStorage.setItem(`emr_draft_anc_${patientId}_${activeBookingMeta.id}`, JSON.stringify(draft));
  }, [bookingData, medicalHistory, primaryAssessment, pelvicAssessment, previousPregnancies, patientId, activeBookingMeta?.id]);

  const handleRestoreDraft = () => {
    if (!cachedDraft) return;
    if (cachedDraft.bookingData) setBookingData(cachedDraft.bookingData);
    if (cachedDraft.medicalHistory) setMedicalHistory(cachedDraft.medicalHistory);
    if (cachedDraft.primaryAssessment) setPrimaryAssessment(cachedDraft.primaryAssessment);
    if (cachedDraft.pelvicAssessment) setPelvicAssessment(cachedDraft.pelvicAssessment);
    if (cachedDraft.previousPregnancies) setPreviousPregnancies(cachedDraft.previousPregnancies);
    setShowRestoreBanner(false);
  };

  const handleDiscardDraft = () => {
    if (patientId && activeBookingMeta?.id) {
      localStorage.removeItem(`emr_draft_anc_${patientId}_${activeBookingMeta.id}`);
    }
    setShowRestoreBanner(false);
    // Reload from DB
    if (bookingDetails) {
      setBookingData(bookingDetails);
      setMedicalHistory(bookingDetails.medicalHistory || {});
      setPrimaryAssessment(bookingDetails.primaryAssessment || {});
      setPelvicAssessment(bookingDetails.pelvicAssessment || {});
      setPreviousPregnancies(bookingDetails.previousPregnancies || []);
    }
  };

  const createBookingMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/bookings", data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["anc-bookings", patientId] })
  });

  const [saving, setSaving] = useState(false);

  const handleSaveDraftOnly = () => {
    toast.success("Draft saved locally!");
  };

  // Phase Logic
  // Tabs 1 & 2 stay editable for 24h after Primary Assessment is first saved — same
  // edit-window convention as Encounter's SUBMITTED state — then lock permanently.
  // Mirrors the server-side check in maternityController.ts's getAncEditLockError.
  const assessmentDate = bookingDetails?.primaryAssessment?.assessmentDate;
  const hoursSinceAssessment = assessmentDate ? (Date.now() - new Date(assessmentDate).getTime()) / 3_600_000 : null;
  const isDelivered = activeBookingMeta?.status === "DELIVERED";

  const readOnlyTab12 = hoursSinceAssessment !== null && hoursSinceAssessment > 24;
  const readOnlyTab3 = isDelivered;
  const readOnlyTab4 = isDelivered;
  const readOnlyTab5 = !isDelivered;

  // Individual Tab Saves
  const handleSaveTab1 = async () => {
    if (!activeBookingMeta?.id) return;
    setSaving(true);
    try {
      if (Object.keys(bookingData).length > 0) {
        await api.put(`/maternity/bookings/${activeBookingMeta.id}`, bookingData);
      }
      if (Object.keys(medicalHistory).length > 0) {
        await api.post("/maternity/medical-history", { bookingId: activeBookingMeta.id, ...medicalHistory });
      }

      // Previous pregnancies are edited purely as local state in the modal
      // (add/edit/remove) — sync that to the backend here: create any not-yet-persisted
      // (draft-*) entries, push the current state of every already-persisted entry
      // (covers edits — cheap to always resend rather than tracking a separate dirty
      // set), and delete any real entries the doctor removed since the booking was loaded.
      for (const id of deletedPregnancyIds) {
        await api.delete(`/maternity/previous-pregnancies/${id}`);
      }
      const draftPregnancies = previousPregnancies.filter((p: any) => typeof p.id === "string" && p.id.startsWith("draft-"));
      for (const p of draftPregnancies) {
        await api.post("/maternity/previous-pregnancies", {
          bookingId: activeBookingMeta.id,
          orderNumber: p.orderNumber,
          outcomeType: p.outcomeType,
          dateOfBirth: p.dateOfBirth,
          durationOfPregnancy: p.durationOfPregnancy,
          pregnancyLabourPuerperium: p.pregnancyLabourPuerperium,
          modeOfDelivery: p.modeOfDelivery,
          birthWeight: p.birthWeight,
          sex: p.sex,
          statusOfChild: p.statusOfChild,
          babies: p.babies,
          managementDetails: p.managementDetails,
        });
      }
      const existingPregnancies = previousPregnancies.filter((p: any) => !(typeof p.id === "string" && p.id.startsWith("draft-")));
      for (const p of existingPregnancies) {
        await api.put(`/maternity/previous-pregnancies/${p.id}`, {
          orderNumber: p.orderNumber,
          outcomeType: p.outcomeType,
          dateOfBirth: p.dateOfBirth,
          durationOfPregnancy: p.durationOfPregnancy,
          pregnancyLabourPuerperium: p.pregnancyLabourPuerperium,
          modeOfDelivery: p.modeOfDelivery,
          birthWeight: p.birthWeight,
          sex: p.sex,
          statusOfChild: p.statusOfChild,
          babies: p.babies,
          managementDetails: p.managementDetails,
        });
      }
      setDeletedPregnancyIds([]);

      toast.success("Booking History Saved Successfully");
      queryClient.invalidateQueries({ queryKey: ["anc-booking", activeBookingMeta.id] });
      setActiveTab(2);
    } catch (e: any) { toast.error(e.response?.data?.error || "Error saving booking history"); }
    finally { setSaving(false); }
  };

  const handleSaveTab2 = async () => {
    if (!activeBookingMeta?.id) return;
    if (primaryAssessment.scheduleFollowUp && (!primaryAssessment.followUpDate || !primaryAssessment.followUpTime || !primaryAssessment.followUpReason)) {
      toast.error("Please fill in the follow-up date, time, and reason, or uncheck Schedule Follow-up Appointment.");
      return;
    }
    setSaving(true);
    try {
      if (Object.keys(primaryAssessment).length > 0) {
        const billingEncounterId = await submitAncEncounter({
          patientId: patient.id,
          bookingId: activeBookingMeta.id,
          ancVisitType: "booking",
          moduleData: primaryAssessment,
          notes: "Primary Assessment",
          alreadyBilled: bookingDetails?.primaryAssessment?.billingEncounterId,
        });
        await api.post("/maternity/primary-assessment", {
          bookingId: activeBookingMeta.id,
          ...primaryAssessment,
          ...(billingEncounterId ? { billingEncounterId } : {}),
        });

        if (primaryAssessment.scheduleFollowUp && primaryAssessment.followUpDate && primaryAssessment.followUpTime) {
          const schedulerUser = useAuthStore.getState().user;
          const dateTime = new Date(`${primaryAssessment.followUpDate}T${primaryAssessment.followUpTime}`);
          await api.post("/appointments", {
            patientId: patient.id,
            doctorId: null, // Unassigned — reception/scheduling allocates on the day
            date: dateTime.toISOString(),
            reason: primaryAssessment.followUpReason || "ANC Follow-up",
            notes: `Follow-up from ANC Primary Assessment.\n\n[SCHEDULER_ID:${schedulerUser?.id}]\n[SCHEDULER_NAME:Dr. ${schedulerUser?.firstName} ${schedulerUser?.lastName}]`
          });
        }
      }
      toast.success("Primary Assessment Saved Successfully");
      queryClient.invalidateQueries({ queryKey: ["anc-booking", activeBookingMeta.id] });
      queryClient.invalidateQueries({ queryKey: ["anc-active-bookings"] });
      setActiveTab(3);
    } catch (e: any) { toast.error(e.response?.data?.error || e.message || "Error saving primary assessment"); }
    finally { setSaving(false); }
  };

  const handleSaveTab4 = async () => {
    if (!activeBookingMeta?.id) return;
    setSaving(true);
    try {
      if (Object.keys(pelvicAssessment).length > 0) {
        await api.post("/maternity/pelvic-assessment", { bookingId: activeBookingMeta.id, ...pelvicAssessment });
      }
      toast.success("Pelvic Assessment Saved Successfully");
      queryClient.invalidateQueries({ queryKey: ["anc-booking", activeBookingMeta.id] });
      setActiveTab(5);
    } catch (e: any) { toast.error(e.response?.data?.error || e.message || "Error saving pelvic assessment"); }
    finally { setSaving(false); }
  };

  const handleSaveTab5 = async () => {
    if (!activeBookingMeta?.id) return;
    setSaving(true);
    try {
      if (Object.keys(pelvicAssessment).length > 0) {
        const billingEncounterId = await submitAncEncounter({
          patientId: patient.id,
          bookingId: activeBookingMeta.id,
          ancVisitType: "postnatal",
          moduleData: pelvicAssessment,
          notes: "Postnatal Assessment",
          alreadyBilled: bookingDetails?.pelvicAssessment?.postnatalBillingEncounterId,
        });
        await api.post("/maternity/pelvic-assessment", {
          bookingId: activeBookingMeta.id,
          ...pelvicAssessment,
          ...(billingEncounterId ? { postnatalBillingEncounterId: billingEncounterId } : {}),
        });
      }
      toast.success("Postnatal Assessment Saved Successfully");
      queryClient.invalidateQueries({ queryKey: ["anc-booking", activeBookingMeta.id] });
    } catch (e: any) { toast.error(e.response?.data?.error || e.message || "Error saving postnatal assessment"); }
    finally { setSaving(false); }
  };

  if (loadingPatient || loadingBooking) return <div style={{ padding: 40 }}>Loading...</div>;
  if (!patient) return <div style={{ padding: 40 }}>Patient not found.</div>;

  if (!activeBookingMeta) {
    return (
      <>
        <TopBar title={`ANC Booking: ${patient.firstName} ${patient.lastName}`} />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "60vh" }}>
          <div className="glass" style={{ padding: "40px", textAlign: "center", maxWidth: "500px" }}>
            <h2 style={{ marginBottom: "16px" }}>Not Enrolled in ANC</h2>
            <p style={{ color: "var(--text-muted)", marginBottom: "24px" }}>This patient does not have an active Antenatal Care booking.</p>
            <button className="btn btn-primary" onClick={() => createBookingMutation.mutate({ patientId })} disabled={createBookingMutation.isPending}>
              {createBookingMutation.isPending ? "Registering..." : "Start ANC Booking"}
            </button>
          </div>
        </div>
      </>
    );
  }

  const flags = [];
  const pAss = primaryAssessment;
  if (pAss?.bp && parseInt(pAss.bp.split('/')[0]) >= 160) flags.push({ label: "High BP", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  if (medicalHistory?.fhSickleCell) flags.push({ label: "Sickle Cell Risk", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  if (pAss?.noOfFetuses > 1) flags.push({ label: "Multiple Gestation", color: "var(--amber-400)", bg: "rgba(245,158,11,0.1)" });
  if (pAss?.riskAssessmentStatus === "High risk") flags.push({ label: "High Risk Assessment", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  if (medicalHistory?.hypertension) flags.push({ label: "Hypertension (PMH)", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  // "One or more" previous CS — modeOfDelivery is stored as "CS" or "CS: <details>"
  // (see Tab1Booking's pregForm), so a plain equality check would miss the latter.
  if (previousPregnancies.some((p: any) => typeof p.modeOfDelivery === "string" && p.modeOfDelivery.toUpperCase().startsWith("CS"))) {
    flags.push({ label: "Previous CS", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  }
  if (patient?.bloodGroup && patient.bloodGroup.endsWith("_NEGATIVE")) {
    flags.push({ label: `Rh Negative (${patient.bloodGroup.replace(/_/g, " ")})`, color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  }
  // Free-text red flag from Tab1's Past Medical History — shown verbatim, unlike
  // the checkbox-derived flags above which use a fixed label.
  if (medicalHistory?.redFlag) {
    flags.push({ label: `🚩 ${medicalHistory.redFlag}`, color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  }

  const tabs = ["1. Booking & History", "2. Primary Assessment", "3. Follow-up Visits", "4. Clinical Pelvimetry", "5. Postnatal"];

  return (
    <>
      <TopBar title="ANC Patient Binder" />
      <div className="page-content page-with-bottom-bar">
        
        {/* PATIENT HEADER */}
        <div className="glass animate-fade-up" style={{ padding: "24px", marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0 }}>{patient.firstName} {patient.lastName}</h2>
            <div style={{ color: "var(--text-muted)", marginTop: "4px" }}>
              {patient.hospitalNumber} | <strong>{activeBookingMeta.ancNumber}</strong>
            </div>
            {flags.length > 0 && (
              <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                {flags.map((f, i) => (
                  <span key={i} style={{ background: f.bg, color: f.color, padding: "4px 8px", borderRadius: 4, fontSize: "0.85rem", fontWeight: 600 }}>{f.label}</span>
                ))}
              </div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <button className="btn btn-secondary btn-sm" style={{ marginBottom: 10 }} onClick={() => setShowHistoryModal(true)}>
              📖 View Medical History
            </button>
            {/* Today's gestational age from the LMP (it was the age at booking, which
                stayed frozen however far the pregnancy had progressed). */}
            <div style={{ fontSize: "1.8rem", fontWeight: 700, color: "var(--teal-400)" }}>
              {activeBookingMeta.lmp ? formatGestationalAge(gestationalAgeDays(activeBookingMeta.lmp)) : activeBookingMeta.egaAtBooking || "—"}
            </div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
              {activeBookingMeta.lmp ? "Gestational age today" : "Gestational age at booking"}
              {activeBookingMeta.lmp && activeBookingMeta.egaAtBooking ? ` · at booking: ${activeBookingMeta.egaAtBooking}` : ""}
            </div>
            <div style={{ color: "var(--text-muted)" }}>EDD: {formatCalendarDate(activeBookingMeta.edd)}</div>
          </div>
        </div>

        {showRestoreBanner && cachedDraft && (
          <div className="glass" style={{ padding: "14px 20px", marginBottom: 24, borderLeft: "4px solid var(--amber-500)", display: "flex", alignItems: "center", gap: 16, background: "rgba(245,158,11,0.06)" }}>
            <span style={{ fontSize: "1.2rem" }}>⚠️</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: "var(--amber-400)", fontSize: "0.9rem" }}>Unsaved Changes Detected</div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>We found an unsaved backup of this form from {new Date(cachedDraft.timestamp).toLocaleTimeString()}.</div>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <button className="btn btn-primary btn-sm" onClick={handleRestoreDraft}>⚡ Restore Draft</button>
              <button className="btn btn-secondary btn-sm" onClick={handleDiscardDraft}>Discard</button>
            </div>
          </div>
        )}

        {/* TABS HEADER with Submit Button integrated as requested */}
        <div style={{ display: "flex", gap: "16px", marginBottom: "24px", borderBottom: "1px solid var(--border-color)", alignItems: "center" }}>
          <div style={{ display: "flex", gap: "16px", flex: 1, overflowX: "auto" }}>
            {tabs.map((label, idx) => (
              <button
                key={idx}
                onClick={() => setActiveTab(idx + 1)}
                style={{
                  background: "transparent", border: "none", padding: "12px 16px", whiteSpace: "nowrap",
                  color: activeTab === idx + 1 ? "var(--teal-400)" : "var(--text-muted)",
                  fontWeight: activeTab === idx + 1 ? 600 : 400,
                  borderBottom: activeTab === idx + 1 ? "2px solid var(--teal-400)" : "2px solid transparent",
                  cursor: "pointer", transition: "all 0.2s"
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB CONTENT */}
        {bookingDetailsError ? (
          <div style={{ padding: 40, textAlign: "center" }}>
            <div style={{ color: "var(--red-400)", fontWeight: 600, marginBottom: 12 }}>Failed to load booking details.</div>
            <button className="btn btn-secondary btn-sm" onClick={() => refetchBookingDetails()}>↻ Retry</button>
          </div>
        ) : !bookingDetails ? (
          <div style={{ padding: 40, textAlign: "center" }}>Loading booking details...</div>
        ) : (
          <div className="animate-fade-up">
            {activeTab === 1 && <Tab1Booking 
                booking={bookingData} setBooking={setBookingData}
                medicalHistory={medicalHistory} setMedicalHistory={setMedicalHistory}
                previousPregnancies={previousPregnancies} setPreviousPregnancies={setPreviousPregnancies}
                onDeletePregnancy={(id: string) => setDeletedPregnancyIds((prev) => [...prev, id])}
                primaryAssessment={primaryAssessment} setPrimaryAssessment={setPrimaryAssessment}
                patientId={patient.id} onSaveDraft={handleSaveDraftOnly}
                isReadOnly={readOnlyTab12} onSave={handleSaveTab1} saving={saving} />}
                
            {activeTab === 2 && <Tab2Assessment 
                primaryAssessment={primaryAssessment} setPrimaryAssessment={setPrimaryAssessment}
                patientId={patient.id} onSaveDraft={handleSaveDraftOnly}
                isReadOnly={readOnlyTab12} onSave={handleSaveTab2} saving={saving} />}
                
            {activeTab === 3 && <Tab3Visits 
                booking={bookingDetails} patientId={patient.id}
                isReadOnly={readOnlyTab3} />}
                
            {activeTab === 4 && <Tab4Pelvic 
                pelvicAssessment={pelvicAssessment} setPelvicAssessment={setPelvicAssessment}
                onSaveDraft={handleSaveDraftOnly}
                isReadOnly={readOnlyTab4} onSave={handleSaveTab4} saving={saving} />}

            {activeTab === 5 && <Tab5Postnatal 
                pelvicAssessment={pelvicAssessment} setPelvicAssessment={setPelvicAssessment}
                patientId={patient.id} onSaveDraft={handleSaveDraftOnly}
                isReadOnly={readOnlyTab5} onSave={handleSaveTab5} saving={saving} />}
          </div>
        )}
      </div>

      {/* FOOTER NAVIGATION */}
      <div className="bottom-action-bar">
        <div style={{ maxWidth: 1200, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            {activeTab > 1 && (
              <button className="btn btn-secondary" onClick={() => setActiveTab(activeTab - 1)}>
                ← Previous
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 12 }}>
            <button className="btn btn-secondary" onClick={() => {}}>
              {/* Dummy space, removing Save Draft as requested */}
            </button>
            {activeTab < 5 && (
              <button className="btn btn-primary" onClick={() => setActiveTab(activeTab + 1)}>
                Next →
              </button>
            )}
            {activeTab === 5 && (
              <button className="btn btn-primary" onClick={handleSaveTab5} disabled={saving}>
                {saving ? "Submitting..." : "Submit ANC Profile"}
              </button>
            )}
          </div>
        </div>
      </div>

      {showHistoryModal && (
        <PatientHistoryModal patientId={patient.id} onClose={() => setShowHistoryModal(false)} />
      )}
    </>
  );
}
