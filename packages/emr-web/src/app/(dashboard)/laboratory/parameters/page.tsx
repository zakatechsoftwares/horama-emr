"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface LabParameter {
  id: string;
  name: string;
  unit: string | null;
  refRange: string | null;
}

export default function LabParametersPage() {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: "", unit: "", refRange: "" });
  const [error, setError] = useState("");

  const { data: parameters = [], isLoading } = useQuery<LabParameter[]>({
    queryKey: ["lab-parameters"],
    queryFn: () => api.get("/investigations/parameters").then((res) => res.data),
  });

  const createMut = useMutation({
    mutationFn: (data: typeof formData) => api.post("/investigations/parameters", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      setFormData({ name: "", unit: "", refRange: "" });
      setError("");
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to create parameter"),
  });

  const updateMut = useMutation({
    mutationFn: (data: { id: string } & typeof formData) => api.patch(`/investigations/parameters/${data.id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      setEditingId(null);
      setFormData({ name: "", unit: "", refRange: "" });
      setError("");
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to update parameter"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/investigations/parameters/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["lab-parameters"] }),
    onError: () => toast.error("Failed to delete parameter"),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId) {
      updateMut.mutate({ id: editingId, ...formData });
    } else {
      createMut.mutate(formData);
    }
  };

  const handleEdit = (param: LabParameter) => {
    setEditingId(param.id);
    setFormData({ name: param.name, unit: param.unit || "", refRange: param.refRange || "" });
    setError("");
  };

  const handleCancel = () => {
    setEditingId(null);
    setFormData({ name: "", unit: "", refRange: "" });
    setError("");
  };

  return (
    <>
      <TopBar title="Standard Lab Parameters" subtitle="Manage dynamic standard parameters and reference ranges" />
      <div className="max-lg:!grid-cols-1 page-content" style={{ display: "grid", gridTemplateColumns: "350px 1fr", gap: 24 }}>
        
        {/* Editor Form */}
        <div className="glass animate-fade-up" style={{ padding: 24, alignSelf: "start" }}>
          <div className="section-title" style={{ marginBottom: 20 }}>
            {editingId ? "Edit Parameter" : "Add New Parameter"}
          </div>
          
          {error && <div style={{ color: "var(--red-400)", marginBottom: 16, fontSize: "0.85rem", background: "rgba(239,68,68,0.1)", padding: 8, borderRadius: 4 }}>{error}</div>}
          
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <label className="form-label">Parameter Name *</label>
              <input 
                className="form-control" 
                value={formData.name} 
                onChange={e => setFormData({ ...formData, name: e.target.value })} 
                placeholder="e.g. Glucose, Fasting" 
                required 
              />
            </div>
            <div>
              <label className="form-label">Unit</label>
              <input 
                className="form-control" 
                value={formData.unit} 
                onChange={e => setFormData({ ...formData, unit: e.target.value })} 
                placeholder="e.g. mg/dL, mmol/L" 
              />
            </div>
            <div>
              <label className="form-label">Reference Range</label>
              <input 
                className="form-control" 
                value={formData.refRange} 
                onChange={e => setFormData({ ...formData, refRange: e.target.value })} 
                placeholder="e.g. 70 - 100" 
              />
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={createMut.isPending || updateMut.isPending}>
                {editingId ? "Update" : "Add Parameter"}
              </button>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={handleCancel}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Parameters List */}
        <div className="glass animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div className="section-title">All Parameters</div>
            <div className="badge badge-teal">{parameters.length} total</div>
          </div>
          
          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading parameters...</div>
          ) : (
            <div className="overflow-x-auto"><table className="emr-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Unit</th>
                  <th>Reference Range</th>
                  <th style={{ width: 120 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {parameters.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No parameters defined yet. Add one to the left.</td></tr>
                )}
                {parameters.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{p.name}</td>
                    <td style={{ color: "var(--text-secondary)" }}>{p.unit || "-"}</td>
                    <td style={{ color: "var(--text-secondary)" }}>{p.refRange || "-"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(p)}>Edit</button>
                        <button 
                          className="btn btn-danger btn-sm" 
                          onClick={() => { if (confirm("Delete this parameter?")) deleteMut.mutate(p.id) }}
                          disabled={deleteMut.isPending}
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

      </div>
    </>
  );
}
