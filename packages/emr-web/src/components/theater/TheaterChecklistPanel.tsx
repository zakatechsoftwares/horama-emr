import React, { useState } from "react";
import toast from "react-hot-toast";
import { TheaterCase, updateTheaterChecklist } from "@/lib/api/theater";

const PHASE_ITEMS: Record<"signIn" | "timeOut" | "signOut", string[]> = {
  signIn: [
    "Patient has confirmed identity, surgical site, procedure, and consent",
    "Surgical site marked (or not applicable)",
    "Anaesthesia safety check completed, pulse oximeter functioning",
    "Known allergy reviewed",
    "Difficult airway / aspiration risk assessed",
    "Risk of significant blood loss (>500ml) assessed",
  ],
  timeOut: [
    "All team members introduced by name and role",
    "Surgeon, anaesthetist and nurse verbally confirm patient, site, and procedure",
    "Anticipated critical events reviewed",
    "Antibiotic prophylaxis given within the last 60 minutes (or not applicable)",
    "Essential imaging displayed (or not applicable)",
  ],
  signOut: [
    "Name of procedure recorded",
    "Instrument, sponge, and needle counts correct",
    "Specimen labelled (including patient name)",
    "Equipment problems to be addressed identified",
    "Key concerns for recovery and management reviewed",
  ],
};

const PHASE_LABELS: Record<"signIn" | "timeOut" | "signOut", string> = {
  signIn: "Sign In — before induction of anaesthesia",
  timeOut: "Time Out — before skin incision",
  signOut: "Sign Out — before leaving the operating room",
};

function PhaseSection({
  phase, theaterCase, isActive, isDone, onUpdate,
}: {
  phase: "signIn" | "timeOut" | "signOut";
  theaterCase: TheaterCase;
  isActive: boolean;
  isDone: boolean;
  onUpdate: () => void;
}) {
  const dataField = `${phase}Data` as const;
  const confirmedAtField = `${phase}ConfirmedAt` as const;
  const savedData = (theaterCase as any)[dataField] || {};
  const [checked, setChecked] = useState<Record<number, boolean>>(savedData.checked || {});
  const [notes, setNotes] = useState<string>(savedData.notes || "");
  const [saving, setSaving] = useState(false);

  const items = PHASE_ITEMS[phase];
  const allChecked = items.every((_, i) => checked[i]);

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await updateTheaterChecklist(theaterCase.id, phase, { checked, notes });
      toast.success(`${PHASE_LABELS[phase]} confirmed`);
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save checklist");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ border: "1px solid var(--border-color)", borderRadius: 8, padding: 16, opacity: isActive || isDone ? 1 : 0.5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontWeight: 600 }}>{PHASE_LABELS[phase]}</div>
        {isDone && <span className="badge badge-green">Confirmed {(theaterCase as any)[confirmedAtField] ? new Date((theaterCase as any)[confirmedAtField]).toLocaleString() : ""}</span>}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
        {items.map((item, i) => (
          <label key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: "0.875rem", cursor: isDone ? "default" : "pointer" }}>
            <input
              type="checkbox"
              disabled={!isActive || isDone}
              checked={!!checked[i]}
              onChange={(e) => setChecked((p) => ({ ...p, [i]: e.target.checked }))}
              style={{ marginTop: 2 }}
            />
            <span>{item}</span>
          </label>
        ))}
      </div>

      {(isActive || isDone) && (
        <textarea
          className="form-control"
          rows={2}
          placeholder="Notes (optional)"
          disabled={!isActive || isDone}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          style={{ marginBottom: 10 }}
        />
      )}

      {isActive && !isDone && (
        <button className="btn btn-primary btn-sm" disabled={!allChecked || saving} onClick={handleConfirm}>
          {saving ? "Saving..." : allChecked ? "Confirm & Continue" : "Check all items to continue"}
        </button>
      )}
    </div>
  );
}

export function TheaterChecklistPanel({ theaterCase, onUpdate }: { theaterCase: TheaterCase; onUpdate: () => void }) {
  const status = theaterCase.status;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <PhaseSection
        phase="signIn"
        theaterCase={theaterCase}
        isActive={status === "READY"}
        isDone={!!theaterCase.signInConfirmedAt}
        onUpdate={onUpdate}
      />
      <PhaseSection
        phase="timeOut"
        theaterCase={theaterCase}
        isActive={status === "CHECKED_IN"}
        isDone={!!theaterCase.timeOutConfirmedAt}
        onUpdate={onUpdate}
      />
      <PhaseSection
        phase="signOut"
        theaterCase={theaterCase}
        isActive={status === "IN_PROGRESS"}
        isDone={!!theaterCase.signOutConfirmedAt}
        onUpdate={onUpdate}
      />
    </div>
  );
}
