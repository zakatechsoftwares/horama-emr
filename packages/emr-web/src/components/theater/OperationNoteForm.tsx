import { CLOUD } from "@/lib/hospital";
import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { uploadOperationNoteImage } from "@/lib/api/operationNotes";

interface PendingImage {
  dataUrl: string;
  mimeType: string;
  filename: string;
  caption: string;
}

export interface OperationNoteFields {
  surgeon: string;
  anaesthetist: string;
  assistant: string;
  preOpDiagnosis: string;
  postOpDiagnosis: string;
  procedure: string;
  anaesthesiaType: string;
  findings: string;
  procedureDetails: string;
  specimenSample: string;
  estimatedBloodLossMl: string;
}

const ANAESTHESIA_TYPES = ["General Anaesthesia", "Spinal Anaesthesia", "Epidural", "Regional Block", "Local Anaesthesia", "Sedation"];

// The one operative-note form, used both from the theatre queue (for booked
// cases) and the ward admission page (for procedures done outside theatre), so
// the two can't drift apart again. Each caller supplies `save`, which creates
// the note its own way and returns it; this component then uploads any staged
// images against the new note's id.
export function OperationNoteForm({
  initial,
  anaesthesiaTypeHint,
  save,
  onSaved,
  onCancel,
}: {
  initial?: Partial<OperationNoteFields>;
  // Filled in when it arrives (e.g. from the anaesthesia record), but never
  // over something the doctor has already typed.
  anaesthesiaTypeHint?: string;
  save: (fields: OperationNoteFields) => Promise<{ id: string }>;
  onSaved: (note: { id: string }) => void;
  onCancel?: () => void;
}) {
  const [saving, setSaving] = useState(false);
  // Images are staged locally and only actually uploaded once the note itself has
  // been created (the upload endpoint needs a real operationNoteId to attach to).
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [form, setForm] = useState<OperationNoteFields>({
    surgeon: "",
    anaesthetist: "",
    assistant: "",
    preOpDiagnosis: "",
    postOpDiagnosis: "",
    procedure: "",
    anaesthesiaType: "",
    findings: "",
    procedureDetails: "",
    specimenSample: "",
    estimatedBloodLossMl: "",
    ...initial,
  });

  useEffect(() => {
    if (anaesthesiaTypeHint) {
      setForm((p) => (p.anaesthesiaType ? p : { ...p, anaesthesiaType: anaesthesiaTypeHint }));
    }
  }, [anaesthesiaTypeHint]);

  const set = (field: keyof OperationNoteFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [field]: e.target.value }));

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        setPendingImages((prev) => [...prev, { dataUrl: reader.result as string, mimeType: file.type || "image/jpeg", filename: file.name, caption: "" }]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const removePendingImage = (index: number) => {
    setPendingImages((prev) => prev.filter((_, i) => i !== index));
  };

  const setPendingImageCaption = (index: number, caption: string) => {
    setPendingImages((prev) => prev.map((img, i) => (i === index ? { ...img, caption } : img)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const note = await save(form);

      // Images upload one at a time after the note itself is safely saved — a
      // failed upload here shouldn't be able to lose the actual operative note.
      let failedUploads = 0;
      for (const img of pendingImages) {
        try {
          await uploadOperationNoteImage(note.id, {
            base64Data: img.dataUrl, mimeType: img.mimeType, filename: img.filename, caption: img.caption || undefined,
          });
        } catch {
          failedUploads++;
        }
      }

      toast.success("Operative note recorded");
      if (failedUploads > 0) {
        toast.error(`${failedUploads} image${failedUploads > 1 ? "s" : ""} failed to upload — the note itself was saved.`);
      }
      onSaved(note);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record operative note");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <div>
          <label className="form-label">Surgeon *</label>
          <input className="form-control" required value={form.surgeon} onChange={set("surgeon")} />
        </div>
        <div>
          <label className="form-label">Anaesthetist</label>
          <input className="form-control" value={form.anaesthetist} onChange={set("anaesthetist")} />
        </div>
        <div>
          <label className="form-label">Assistant</label>
          <input className="form-control" value={form.assistant} onChange={set("assistant")} />
        </div>
        <div>
          <label className="form-label">Anaesthesia Type</label>
          <input className="form-control" list="operation-note-anaesthesia-types" value={form.anaesthesiaType} onChange={set("anaesthesiaType")} />
          <datalist id="operation-note-anaesthesia-types">
            {ANAESTHESIA_TYPES.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
        <div>
          <label className="form-label">Pre-Op Diagnosis *</label>
          <input className="form-control" required value={form.preOpDiagnosis} onChange={set("preOpDiagnosis")} />
        </div>
        <div>
          <label className="form-label">Post-Op Diagnosis *</label>
          <input className="form-control" required value={form.postOpDiagnosis} onChange={set("postOpDiagnosis")} />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Procedure *</label>
          <input className="form-control" required value={form.procedure} onChange={set("procedure")} placeholder="e.g. Exploratory Laparotomy" />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Findings *</label>
          <textarea className="form-control" rows={3} required value={form.findings} onChange={set("findings")} placeholder="Intraoperative findings..." />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Procedure Details *</label>
          <textarea className="form-control" rows={4} required value={form.procedureDetails} onChange={set("procedureDetails")} placeholder="Step-by-step description of the procedure..." />
        </div>
        <div>
          <label className="form-label">Specimen / Sample</label>
          <input className="form-control" value={form.specimenSample} onChange={set("specimenSample")} placeholder="e.g. Appendix for histology" />
        </div>
        <div>
          <label className="form-label">Estimated Blood Loss (ml)</label>
          <input type="number" min="0" className="form-control" value={form.estimatedBloodLossMl} onChange={set("estimatedBloodLossMl")} />
        </div>
        {!CLOUD && (<div style={{ gridColumn: "1 / -1" }}>
          <label className="form-label">Images (findings, specimen, surgical site...)</label>
          <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer", display: "inline-flex", width: "fit-content" }}>
            + Add Image(s)
            <input type="file" accept="image/*" multiple onChange={handleFilesSelected} style={{ display: "none" }} />
          </label>
          {pendingImages.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 12 }}>
              {pendingImages.map((img, i) => (
                <div key={i} style={{ width: 120, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ position: "relative" }}>
                    <img src={img.dataUrl} alt="" style={{ width: "100%", height: 90, objectFit: "cover", borderRadius: 6, border: "1px solid var(--border-color)" }} />
                    <button
                      type="button"
                      onClick={() => removePendingImage(i)}
                      style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: "50%", background: "var(--red-500)", color: "#fff", border: "none", cursor: "pointer", fontSize: "0.75rem", lineHeight: "20px" }}
                    >
                      ×
                    </button>
                  </div>
                  <input
                    className="form-control" style={{ padding: "3px 6px", fontSize: "0.72rem" }}
                    placeholder="Caption (optional)"
                    value={img.caption}
                    onChange={(e) => setPendingImageCaption(i, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>)}
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
        {onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save Operative Note"}</button>
      </div>
    </form>
  );
}
