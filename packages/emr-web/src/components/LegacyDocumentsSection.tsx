"use client";
import { CLOUD } from "@/lib/hospital";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";
import { Upload, Trash2, FileText } from "lucide-react";

interface PatientDocument {
  id: string;
  title: string;
  notes: string | null;
  fileUrl: string;
  mimeType: string;
  createdAt: string;
  uploadedBy?: { firstName: string; lastName: string };
}

// Scanned/uploaded files attached to a patient's record — the primary use case
// is digitizing a hard-copy legacy paper chart when a patient first registers
// under this system. Shared between the reception and doctor patient profile
// pages, which otherwise duplicate their markup rather than sharing components.
export function LegacyDocumentsSection(props: { patientId: string }) {
  return CLOUD ? null : <EnterpriseDocuments {...props} />;
}

function EnterpriseDocuments({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState(false);

  const { data: documents = [], isLoading } = useQuery<PatientDocument[]>({
    queryKey: ["patient-documents", patientId],
    queryFn: () => api.get(`/patient-documents/patient/${patientId}`).then((r) => r.data),
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!title.trim()) {
      toast.error("Enter a title before selecting a file.");
      e.target.value = "";
      return;
    }

    setUploading(true);
    try {
      const reader = new FileReader();
      const base64Promise = new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
      });
      reader.readAsDataURL(file);
      const base64Data = await base64Promise;

      await api.post("/patient-documents", {
        patientId,
        title: title.trim(),
        notes: notes.trim() || undefined,
        base64Data,
        mimeType: file.type || "application/pdf",
        filename: file.name,
      });

      toast.success("Document uploaded.");
      setTitle("");
      setNotes("");
      qc.invalidateQueries({ queryKey: ["patient-documents", patientId] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to upload document");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Remove this document permanently? This cannot be undone.")) return;
    try {
      await api.delete(`/patient-documents/${id}`);
      toast.success("Document removed.");
      qc.invalidateQueries({ queryKey: ["patient-documents", patientId] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to remove document");
    }
  };

  return (
    <div className="glass animate-fade-up" style={{ marginTop: 16, overflow: "hidden" }}>
      <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
        <div className="section-title">📁 Legacy Documents</div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>
          Scanned paper records or other files attached to this patient
        </div>
      </div>

      <div style={{ padding: 20 }}>
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 12, marginBottom: 16, alignItems: "end" }}>
          <div>
            <label className="form-label">Title *</label>
            <input className="form-control" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Old paper chart (2018-2023)" />
          </div>
          <div>
            <label className="form-label">Notes (Optional)</label>
            <input className="form-control" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Scanned at registration" />
          </div>
          <label className="btn btn-primary" style={{ cursor: uploading ? "not-allowed" : "pointer", opacity: uploading ? 0.6 : 1, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center" }}>
            <Upload size={16} style={{ marginRight: 6 }} />
            {uploading ? "Uploading..." : "Upload File"}
            <input type="file" accept="application/pdf,image/*" onChange={handleFileUpload} disabled={uploading} style={{ display: "none" }} />
          </label>
        </div>

        {isLoading ? (
          <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading documents...</div>
        ) : documents.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", textAlign: "center", padding: "16px 0" }}>No documents uploaded yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {documents.map((doc) => (
              <div key={doc.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 12, background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <FileText size={18} color="var(--teal-400)" />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{doc.title}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                      {new Date(doc.createdAt).toLocaleDateString("en-GB")}
                      {doc.uploadedBy && <> · Uploaded by {doc.uploadedBy.firstName} {doc.uploadedBy.lastName}</>}
                      {doc.notes && <> · {doc.notes}</>}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">View</a>
                  {user?.role === "ADMIN" && (
                    <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDelete(doc.id)} title="Remove document">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
