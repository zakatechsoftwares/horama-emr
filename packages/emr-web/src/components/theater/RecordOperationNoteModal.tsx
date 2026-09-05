import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { TheaterCase, recordTheaterOperationNote, getAnaesthesiaRecord } from "@/lib/api/theater";
import { uploadOperationNoteImage } from "@/lib/api/operationNotes";

interface PendingImage {
  dataUrl: string;
  mimeType: string;
  filename: string;
  caption: string;
}

export function RecordOperationNoteModal({ theaterCase, onClose, onSuccess }: { theaterCase: TheaterCase; onClose: () => void; onSuccess: () => void }) {
  const [saving, setSaving] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Images are staged locally and only actually uploaded once the note itself has
  // been created (the upload endpoint needs a real operationNoteId to attach to).
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [form, setForm] = useState({
    surgeon: `${theaterCase.surgeon.firstName} ${theaterCase.surgeon.lastName}`,
    anaesthetist: theaterCase.anaesthetist ? `${theaterCase.anaesthetist.firstName} ${theaterCase.anaesthetist.lastName}` : "",
    assistant: "",
    preOpDiagnosis: "",
    postOpDiagnosis: "",
    procedure: theaterCase.procedureName,
    anaesthesiaType: "",
    findings: "",
    procedureDetails: "",
    specimenSample: "",
    estimatedBloodLossMl: "",
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Pulls the technique(s) already recorded on the intraoperative anaesthesia
  // record (Details form, multi-select) so the doctor doesn't have to retype
  // what the anaesthetist already entered. Only pre-fills — never overwrites —
  // in case the field somehow already has a value by the time this resolves.
  const { data: anaesthesiaRecord } = useQuery({
    queryKey: ["anaesthesia-record", theaterCase.id],
    queryFn: () => getAnaesthesiaRecord(theaterCase.id),
  });

  useEffect(() => {
    if (anaesthesiaRecord?.anaesthesiaTechnique?.length) {
      setForm((p) => (p.anaesthesiaType ? p : { ...p, anaesthesiaType: anaesthesiaRecord.anaesthesiaTechnique.join(", ") }));
    }
  }, [anaesthesiaRecord]);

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
      const { operationNote } = await recordTheaterOperationNote(theaterCase.id, {
        ...form,
        periOperativeNurseId: theaterCase.circulatingNurse?.id || theaterCase.scrubNurse?.id || undefined,
        estimatedBloodLossMl: form.estimatedBloodLossMl || undefined,
      });

      // Images upload one at a time after the note itself is safely saved — a
      // failed upload here shouldn't be able to lose the actual operative note.
      let failedUploads = 0;
      for (const img of pendingImages) {
        try {
          await uploadOperationNoteImage(operationNote.id, {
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
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to record operative note");
    } finally {
      setSaving(false);
    }
  };

  const modalContent = (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Operative Note — {theaterCase.patient.firstName} {theaterCase.patient.lastName}</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: "20px 24px", maxHeight: "70vh", overflowY: "auto" }}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
            <div>
              <label className="form-label">Surgeon *</label>
              <input className="form-control" required value={form.surgeon} onChange={(e) => setForm((p) => ({ ...p, surgeon: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Anaesthetist</label>
              <input className="form-control" value={form.anaesthetist} onChange={(e) => setForm((p) => ({ ...p, anaesthetist: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Assistant</label>
              <input className="form-control" value={form.assistant} onChange={(e) => setForm((p) => ({ ...p, assistant: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Anaesthesia Type</label>
              <input className="form-control" value={form.anaesthesiaType} onChange={(e) => setForm((p) => ({ ...p, anaesthesiaType: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Pre-Op Diagnosis *</label>
              <input className="form-control" required value={form.preOpDiagnosis} onChange={(e) => setForm((p) => ({ ...p, preOpDiagnosis: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Post-Op Diagnosis *</label>
              <input className="form-control" required value={form.postOpDiagnosis} onChange={(e) => setForm((p) => ({ ...p, postOpDiagnosis: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Procedure *</label>
              <input className="form-control" required value={form.procedure} onChange={(e) => setForm((p) => ({ ...p, procedure: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Findings *</label>
              <textarea className="form-control" rows={3} required value={form.findings} onChange={(e) => setForm((p) => ({ ...p, findings: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="form-label">Procedure Details *</label>
              <textarea className="form-control" rows={3} required value={form.procedureDetails} onChange={(e) => setForm((p) => ({ ...p, procedureDetails: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Specimen / Sample</label>
              <input className="form-control" value={form.specimenSample} onChange={(e) => setForm((p) => ({ ...p, specimenSample: e.target.value }))} />
            </div>
            <div>
              <label className="form-label">Estimated Blood Loss (ml)</label>
              <input type="number" min="0" className="form-control" value={form.estimatedBloodLossMl} onChange={(e) => setForm((p) => ({ ...p, estimatedBloodLossMl: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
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
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save Operative Note"}</button>
          </div>
        </form>
      </div>
    </div>
  );

  // Portalled to document.body rather than rendered in place: this modal is
  // triggered from inside TheaterQueueTable, which sits inside a
  // .table-scroll-container.animate-fade-up ancestor. That container's fade-up
  // animation leaves a persistent (if visually no-op) `transform: translateY(0)`
  // behind via animation-fill-mode, and any transformed ancestor becomes the
  // containing block for `position: fixed` descendants — trapping and clipping
  // the modal inside that scrollable table area instead of covering the full
  // viewport, which is exactly the broken/cut-off rendering this was producing.
  if (!mounted) return null;
  return createPortal(modalContent, document.body);
}
