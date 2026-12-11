"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { getOrthoAssessment, saveOrthoAssessment, RomEntry } from "@/lib/api/orthoAssessment";

export function OrthoAssessmentForm({ encounterId }: { encounterId: string }) {
  const { data: existing, isLoading, refetch } = useQuery({
    queryKey: ["ortho-assessment", encounterId],
    queryFn: () => getOrthoAssessment(encounterId),
  });

  const [romEntries, setRomEntries] = useState<RomEntry[]>([]);
  const [gaitDescription, setGaitDescription] = useState("");
  const [jointStabilityFindings, setJointStabilityFindings] = useState("");
  const [specialTestsPerformed, setSpecialTestsPerformed] = useState("");
  const [findingsNotes, setFindingsNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existing) {
      setRomEntries(existing.rangeOfMotionData || []);
      setGaitDescription(existing.gaitDescription || "");
      setJointStabilityFindings(existing.jointStabilityFindings || "");
      setSpecialTestsPerformed(existing.specialTestsPerformed || "");
      setFindingsNotes(existing.findingsNotes || "");
    }
  }, [existing]);

  const addRomEntry = () => setRomEntries([...romEntries, { joint: "", movement: "", degrees: 0 }]);
  const updateRomEntry = (idx: number, field: keyof RomEntry, value: any) => {
    const next = [...romEntries];
    next[idx] = { ...next[idx], [field]: value };
    setRomEntries(next);
  };
  const removeRomEntry = (idx: number) => setRomEntries(romEntries.filter((_, i) => i !== idx));

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveOrthoAssessment({
        encounterId, rangeOfMotionData: romEntries, gaitDescription: gaitDescription || undefined,
        jointStabilityFindings: jointStabilityFindings || undefined, specialTestsPerformed: specialTestsPerformed || undefined,
        findingsNotes: findingsNotes || undefined,
      });
      toast.success("Orthopaedic assessment saved");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save assessment");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading...</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <label className="form-label" style={{ margin: 0 }}>Range of Motion</label>
          <button type="button" className="btn btn-secondary btn-sm" onClick={addRomEntry}>+ Add Joint</button>
        </div>
        {romEntries.map((entry, idx) => (
          <div key={idx} style={{ display: "flex", gap: 8, marginBottom: 6, alignItems: "center" }}>
            <input className="form-control" placeholder="Joint (e.g. Right knee)" style={{ flex: 2 }}
              value={entry.joint} onChange={(e) => updateRomEntry(idx, "joint", e.target.value)} />
            <input className="form-control" placeholder="Movement (e.g. Flexion)" style={{ flex: 2 }}
              value={entry.movement} onChange={(e) => updateRomEntry(idx, "movement", e.target.value)} />
            <input type="number" className="form-control" placeholder="Degrees" style={{ flex: 1 }}
              value={entry.degrees} onChange={(e) => updateRomEntry(idx, "degrees", Number(e.target.value))} />
            <select className="form-control" style={{ flex: 1 }} value={entry.side || ""}
              onChange={(e) => updateRomEntry(idx, "side", e.target.value || undefined)}>
              <option value="">—</option>
              <option value="LEFT">Left</option>
              <option value="RIGHT">Right</option>
            </select>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => removeRomEntry(idx)}>✕</button>
          </div>
        ))}
      </div>

      <div>
        <label className="form-label">Gait Description</label>
        <textarea className="form-control" rows={2} value={gaitDescription} onChange={(e) => setGaitDescription(e.target.value)} />
      </div>
      <div>
        <label className="form-label">Joint Stability Findings</label>
        <textarea className="form-control" rows={2} value={jointStabilityFindings} onChange={(e) => setJointStabilityFindings(e.target.value)} />
      </div>
      <div>
        <label className="form-label">Special Tests Performed</label>
        <textarea className="form-control" rows={2} value={specialTestsPerformed} onChange={(e) => setSpecialTestsPerformed(e.target.value)} />
      </div>
      <div>
        <label className="form-label">Additional Findings</label>
        <textarea className="form-control" rows={2} value={findingsNotes} onChange={(e) => setFindingsNotes(e.target.value)} />
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : "Save Assessment"}
        </button>
      </div>
    </div>
  );
}
