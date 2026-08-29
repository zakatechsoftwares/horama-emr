"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import toast from "react-hot-toast";

interface Service {
  id: string;
  name: string;
  code: string | null;
  category: string;
  price: number;
  description: string | null;
  isActive: boolean;
  resultTemplate: string | null;
}

const CATEGORIES = ["CONSULTATION", "PROCEDURE", "SURGICAL_PROCEDURE", "LABOUR", "ULTRASOUND", "AMENITY_WARD", "ANC", "INVESTIGATION", "LABORATORY", "RADIOLOGY", "NURSING", "WARD", "BLOOD_BANK", "OTHER"];

export default function AdminServicesPage() {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editService, setEditService] = useState<Service | null>(null);
  const [form, setForm] = useState({ name: "", code: "", category: "CONSULTATION", price: "", description: "", resultTemplate: "" });
  const [actionError, setActionError] = useState("");
  const [filterCat, setFilterCat] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const { data: services = [], isLoading } = useQuery<Service[]>({
    queryKey: ["admin-services"],
    queryFn: () => api.get("/services?all=true").then((r) => r.data),
  });

  const filtered = services.filter((s) => {
    if (filterCat !== "ALL" && s.category !== filterCat) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return s.name.toLowerCase().includes(q) || s.code?.toLowerCase().includes(q);
    }
    return true;
  });

  const openAdd = () => {
    setEditService(null);
    setForm({ name: "", code: "", category: "CONSULTATION", price: "", description: "", resultTemplate: "" });
    setActionError("");
    setShowModal(true);
  };

  const openEdit = (s: Service) => {
    setEditService(s);
    setForm({ name: s.name, code: s.code || "", category: s.category, price: String(s.price), description: s.description || "", resultTemplate: s.resultTemplate || "" });
    setActionError("");
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    try {
      if (editService) {
        await api.patch(`/services/${editService.id}`, { ...form, price: parseFloat(form.price), resultTemplate: form.resultTemplate || null });
      } else {
        await api.post("/services", { ...form, price: parseFloat(form.price), resultTemplate: form.resultTemplate || null });
      }
      qc.invalidateQueries({ queryKey: ["admin-services"] });
      setShowModal(false);
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to save service");
    }
  };

  const toggleActive = async (s: Service) => {
    try {
      await api.patch(`/services/${s.id}`, { isActive: !s.isActive });
      qc.invalidateQueries({ queryKey: ["admin-services"] });
    } catch {
      // silent
    }
  };

  const handleDelete = async (s: Service) => {
    if (!window.confirm(`Are you sure you want to permanently delete "${s.name}"? This action cannot be undone.`)) return;
    try {
      await api.delete(`/services/${s.id}`);
      qc.invalidateQueries({ queryKey: ["admin-services"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete service.");
    }
  };

  const setF = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const grouped = CATEGORIES.reduce((acc, cat) => {
    acc[cat] = filtered.filter((s) => s.category === cat);
    return acc;
  }, {} as Record<string, Service[]>);

  return (
    <>
      <TopBar title="Service Prices" subtitle="Manage billable items and fees" />
      <div className="page-content">

        {/* Modal */}
        {showModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 540, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>
                {editService ? "Edit Service" : "Add New Service"}
              </h2>
              <form onSubmit={handleSubmit}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Service Name *</label>
                    <input className="form-control" value={form.name} onChange={setF("name")} required placeholder="e.g. Malaria RDT" />
                  </div>
                  <div>
                    <label className="form-label">Code</label>
                    <input className="form-control" value={form.code} onChange={setF("code")} placeholder="e.g. LAB-001" />
                  </div>
                  <div>
                    <label className="form-label">Category *</label>
                    <SearchableSelect className="form-control" value={form.category} onChange={setF("category")}>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Price (₦) *</label>
                    <input type="number" className="form-control" value={form.price} onChange={setF("price")} required min="0" step="0.01" />
                  </div>
                  <div>
                    <label className="form-label">Result Entry Mode</label>
                    <SearchableSelect className="form-control" value={form.resultTemplate} onChange={setF("resultTemplate")}>
                      <option value="">Standard (auto-detect / free text)</option>
                      <option value="MCS">Microscopy, Culture & Sensitivity (MCS)</option>
                    </SearchableSelect>
                  </div>
                </div>
                <div style={{ marginTop: 16 }}>
                  <label className="form-label">Description (Optional)</label>
                  <textarea className="form-control" rows={2} value={form.description} onChange={setF("description")} placeholder="Brief service details..." />
                </div>
                {actionError && <div style={{ color: "var(--red-400)", fontSize: "0.85rem", marginTop: 12 }}>{actionError}</div>}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">{editService ? "Save Changes" : "Create Service"}</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Header + Filter */}
        <div className="sticky-toolbar" style={{ marginBottom: 20, padding: "12px 4px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className={`btn btn-sm ${filterCat === "ALL" ? "btn-primary" : "btn-secondary"}`} onClick={() => setFilterCat("ALL")}>All</button>
              {CATEGORIES.map((cat) => (
                <button key={cat} className={`btn btn-sm ${filterCat === cat ? "btn-primary" : "btn-secondary"}`} onClick={() => setFilterCat(cat)}>
                  {cat.replace(/_/g, " ")}
                </button>
              ))}
            </div>
            <button className="btn btn-primary" onClick={openAdd}>+ Add Service</button>
          </div>

          <div style={{ display: "flex", gap: 16 }}>
            <input
              type="text"
              className="form-control"
              placeholder="Search service by name or code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ flex: 1, maxWidth: 400 }}
            />
          </div>
        </div>

        {/* Table */}
        <div className="glass animate-fade-up" style={{ overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Service Name</th>
                  <th>Category</th>
                  <th>Price (₦)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: "48px 0" }}>Loading services...</td></tr>
                )}
                {!isLoading && filtered.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No services found.</td></tr>
                )}
                {filtered.map((s) => (
                  <tr key={s.id} style={{ opacity: s.isActive ? 1 : 0.5 }}>
                    <td style={{ color: "var(--text-muted)", fontFamily: "monospace" }}>{s.code || "—"}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{s.name}</div>
                      {s.description && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{s.description}</div>}
                    </td>
                    <td>
                      <span style={{ padding: "3px 8px", borderRadius: "var(--radius-sm)", fontSize: "0.75rem", fontWeight: 600, backgroundColor: "rgba(255,255,255,0.07)", border: "1px solid var(--border-color)" }}>
                        {s.category ? s.category.replace(/_/g, " ") : "—"}
                      </span>
                    </td>
                    <td style={{ fontWeight: 700, color: "var(--teal-400)" }}>₦{Number(s.price).toLocaleString()}</td>
                    <td>
                      <span style={{ padding: "3px 8px", borderRadius: "var(--radius-sm)", fontSize: "0.75rem", fontWeight: 600, backgroundColor: s.isActive ? "rgba(34,197,94,0.12)" : "rgba(239,68,68,0.12)", color: s.isActive ? "var(--green-400)" : "var(--red-400)" }}>
                        {s.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(s)}>Edit</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => toggleActive(s)}>
                          {s.isActive ? "Deactivate" : "Activate"}
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDelete(s)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
