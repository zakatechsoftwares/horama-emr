"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { updateFractureHealing, FractureRecord } from "@/lib/api/fractures";

interface FractureFollowUpProps {
  record: FractureRecord;
  canEdit: boolean;
  onUpdated: () => void;
}

// Read-only fracture summary plus an inline healing-status editor, used everywhere
// a charted fracture is displayed on a note (new consultation, ward round progress
// note, and a patient's past-notes timeline) — the only place this used to be
// editable was the standalone Fracture Charting page, which has been removed.
export function FractureFollowUp({ record, canEdit, onUpdated }: FractureFollowUpProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ healingStatus: record.healingStatus || "", healingNotes: record.healingNotes || "" });
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setDraft({ healingStatus: record.healingStatus || "", healingNotes: record.healingNotes || "" });
    setEditing(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await updateFractureHealing(record.id, draft);
      toast.success("Healing status updated");
      setEditing(false);
      onUpdated();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: "10px 12px", border: "1px solid var(--border-color)", borderRadius: 6, marginBottom: 8 }}>
      <strong>{record.anatomicalSite}</strong> — {record.fractureType}
      <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginLeft: 8 }}>
        {record.isOpen ? "· Open " : ""}{record.isDisplaced ? "· Displaced " : ""}· {record.managementType === "SURGICAL" ? "Surgical" : "Conservative"}
      </span>
      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
        Injured {new Date(record.injuryDateTime).toLocaleString()}
      </div>

      {editing ? (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <input
            className="form-control"
            placeholder="Healing status (e.g. UNITED, DELAYED_UNION, IN_PROGRESS)"
            value={draft.healingStatus}
            onChange={(e) => setDraft((d) => ({ ...d, healingStatus: e.target.value }))}
          />
          <textarea
            className="form-control"
            rows={2}
            placeholder="Healing notes"
            value={draft.healingNotes}
            onChange={(e) => setDraft((d) => ({ ...d, healingNotes: e.target.value }))}
          />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving}>{saving ? "Saving..." : "Save"}</button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: "0.85rem" }}>
            <strong>Healing:</strong> {record.healingStatus || "Not yet assessed"}
            {record.healingNotes && <span style={{ color: "var(--text-muted)" }}> — {record.healingNotes}</span>}
          </div>
          {canEdit && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={startEditing}>Update Follow-up</button>
          )}
        </div>
      )}
    </div>
  );
}
