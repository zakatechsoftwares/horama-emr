"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface HmoCompany {
  id: string;
  name: string;
  whatsappNumber: string | null;
  contactEmail: string | null;
  createdAt: string;
}

export default function HmoCompaniesPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editCompany, setEditCompany] = useState<HmoCompany | null>(null);
  const [form, setForm] = useState({ name: "", whatsappNumber: "", contactEmail: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { data: companies = [], refetch } = useQuery<HmoCompany[]>({
    queryKey: ["hmo-companies"],
    queryFn: () => api.get("/hmo/companies").then((r) => r.data),
  });

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const openAdd = () => {
    setEditCompany(null);
    setForm({ name: "", whatsappNumber: "", contactEmail: "" });
    setError("");
    setShowForm(true);
  };

  const openEdit = (c: HmoCompany) => {
    setEditCompany(c);
    setForm({ name: c.name, whatsappNumber: c.whatsappNumber || "", contactEmail: c.contactEmail || "" });
    setError("");
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      if (editCompany) {
        await api.patch(`/hmo/companies/${editCompany.id}`, form);
      } else {
        await api.post("/hmo/companies", form);
      }
      qc.invalidateQueries({ queryKey: ["hmo-companies"] });
      setShowForm(false);
      setForm({ name: "", whatsappNumber: "", contactEmail: "" });
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (company: HmoCompany) => {
    if (!window.confirm(`Are you sure you want to delete the HMO company "${company.name}"?`)) return;
    try {
      await api.delete(`/hmo/companies/${company.id}`);
      qc.invalidateQueries({ queryKey: ["hmo-companies"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete HMO company.");
    }
  };

  return (
    <>
      <TopBar title="HMO Companies" subtitle="Manage insurance companies and their WhatsApp contact numbers" />
      <div className="page-content">

        {showForm && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, borderLeft: "4px solid var(--violet-400)" }}>
            <div style={{ fontWeight: 700, marginBottom: 20 }}>🏥 {editCompany ? "Edit HMO Company" : "Add New HMO Company"}</div>
            {error && (
              <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
                ⚠️ {error}
              </div>
            )}
            <form onSubmit={handleSave}>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div>
                  <label className="form-label">Company Name *</label>
                  <input className="form-control" value={form.name} onChange={set("name")} placeholder="e.g. NHIS, Hygeia" required />
                </div>
                <div>
                  <label className="form-label">WhatsApp Number</label>
                  <input type="number" className="form-control" value={form.whatsappNumber} onChange={set("whatsappNumber")} placeholder="2348012345678" />
                </div>
                <div>
                  <label className="form-label">Contact Email</label>
                  <input type="email" className="form-control" value={form.contactEmail} onChange={set("contactEmail")} placeholder="hmo@example.com" />
                </div>
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : editCompany ? "✅ Update Company" : "✅ Save Company"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              </div>
            </form>
          </div>
        )}

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Registered HMO Companies</div>
              <div className="section-subtitle">{`${companies.length} compan${companies.length !== 1 ? "ies" : "y"} on file`}</div>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
              <button className="btn btn-primary btn-sm" onClick={openAdd}>+ Add Company</button>
            </div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Company Name</th>
                  <th>WhatsApp Number</th>
                  <th>Contact Email</th>
                  <th>Date Added</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {companies.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      No HMO companies registered yet. Add one to get started.
                    </td>
                  </tr>
                )}
                {companies.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>
                      {c.whatsappNumber || <span style={{ color: "var(--text-muted)" }}>—</span>}
                    </td>
                    <td>{c.contactEmail || <span style={{ color: "var(--text-muted)" }}>—</span>}</td>
                    <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      {new Date(c.createdAt).toLocaleDateString("en-GB")}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(c)}>
                          Edit
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDelete(c)}>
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
