"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { matchesSearch } from "@/lib/search";

interface Antibiotic {
  id: string;
  name: string;
  class: string | null;
}

const EMPTY_FORM = { name: "", class: "" };

export default function AntibioticsPage() {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const { data: antibiotics = [], isLoading } = useQuery<Antibiotic[]>({
    queryKey: ["antibiotics"],
    queryFn: () => api.get("/investigations/antibiotics").then((res) => res.data),
  });

  const filtered = antibiotics.filter((a) => matchesSearch(searchQuery, a.name));

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setError("");
  };

  const createMut = useMutation({
    mutationFn: (data: typeof EMPTY_FORM) => api.post("/investigations/antibiotics", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["antibiotics"] });
      closeModal();
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to add antibiotic"),
  });

  const updateMut = useMutation({
    mutationFn: (data: { id: string } & typeof EMPTY_FORM) => api.patch(`/investigations/antibiotics/${data.id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["antibiotics"] });
      closeModal();
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to update antibiotic"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/investigations/antibiotics/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["antibiotics"] }),
    onError: () => toast.error("Failed to delete antibiotic"),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId) {
      updateMut.mutate({ id: editingId, ...formData });
    } else {
      createMut.mutate(formData);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setError("");
    setShowModal(true);
  };

  const openEditModal = (a: Antibiotic) => {
    setEditingId(a.id);
    setFormData({ name: a.name, class: a.class || "" });
    setError("");
    setShowModal(true);
  };

  const handleDelete = (a: Antibiotic) => {
    if (confirm(`Remove "${a.name}" from the antibiotic panel?`)) {
      deleteMut.mutate(a.id);
    }
  };

  return (
    <>
      <TopBar title="Antibiotic Sensitivity Panel" subtitle="Standalone lab-curated antibiotic list used by MCS sensitivity results" />
      <div className="page-content">
        <div className="glass animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div className="section-title">Antibiotics ({antibiotics.length})</div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                Independent of the pharmacy drug catalog — sensitivity testing includes indicator
                antibiotics the hospital may not stock.
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <input
                className="form-control"
                placeholder="Search antibiotics..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: 220 }}
              />
              <button className="btn btn-primary btn-sm" onClick={openCreateModal}>+ New Antibiotic</button>
            </div>
          </div>

          <div style={{ padding: 24 }}>
            {isLoading ? (
              <div style={{ color: "var(--text-muted)" }}>Loading...</div>
            ) : filtered.length === 0 ? (
              <div style={{ color: "var(--text-muted)", padding: 16, background: "rgba(255,255,255,0.02)", borderRadius: 8 }}>
                {antibiotics.length === 0 ? "No antibiotics added yet — create one above." : "No antibiotics match your search."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {filtered.map((a) => (
                  <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{a.name}</div>
                      {a.class && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{a.class}</div>}
                    </div>
                    <button className="btn btn-secondary btn-sm" onClick={() => openEditModal(a)}>Edit</button>
                    <button className="btn btn-danger btn-sm" disabled={deleteMut.isPending} onClick={() => handleDelete(a)}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay">
          <div className="modal-content glass animate-fade-up" style={{ maxWidth: 420 }}>
            <div className="modal-header" style={{ padding: "16px 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>{editingId ? "Edit Antibiotic" : "New Antibiotic"}</h3>
              <button className="btn btn-secondary btn-sm" onClick={closeModal}>✕</button>
            </div>
            <div style={{ padding: 24 }}>
              {error && <div style={{ color: "var(--red-400)", marginBottom: 16, fontSize: "0.85rem", background: "rgba(239,68,68,0.1)", padding: 8, borderRadius: 4 }}>{error}</div>}
              <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <label className="form-label">Antibiotic Name *</label>
                  <input
                    className="form-control"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. Ciprofloxacin"
                    required
                    autoFocus
                  />
                </div>
                <div>
                  <label className="form-label">Class <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>(optional)</span></label>
                  <input
                    className="form-control"
                    value={formData.class}
                    onChange={(e) => setFormData({ ...formData, class: e.target.value })}
                    placeholder="e.g. Fluoroquinolone"
                  />
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={createMut.isPending || updateMut.isPending}>
                    {createMut.isPending || updateMut.isPending ? "Saving..." : editingId ? "Update" : "Add Antibiotic"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={closeModal}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
