"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface CorporateOrganization {
  id: string;
  name: string;
  contactPhone: string | null;
  contactEmail: string | null;
  creditLimit: number | null;
  createdAt: string;
  isActive: boolean;
  accountBalance: number;
  invoiceFormat: string;
}

export default function CorporateOrganizationsPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editOrg, setEditOrg] = useState<CorporateOrganization | null>(null);
  const [form, setForm] = useState({ name: "", contactPhone: "", contactEmail: "", creditLimit: "", isActive: true, invoiceFormat: "STANDARD" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { data: orgs = [], refetch } = useQuery<CorporateOrganization[]>({
    queryKey: ["corporate-organizations"],
    queryFn: () => api.get("/corporate").then((r) => r.data),
  });

  const openNew = () => {
    setEditOrg(null);
    setForm({ name: "", contactPhone: "", contactEmail: "", creditLimit: "", isActive: true, invoiceFormat: "STANDARD" });
    setShowForm(true);
  };

  const openEdit = (o: CorporateOrganization) => {
    setEditOrg(o);
    setForm({
      name: o.name,
      contactPhone: o.contactPhone || "",
      contactEmail: o.contactEmail || "",
      creditLimit: o.creditLimit ? o.creditLimit.toString() : "",
      isActive: o.isActive,
      invoiceFormat: o.invoiceFormat || "STANDARD",
    });
    setShowForm(true);
  };

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm(p => ({ ...p, [f]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name) return setError("Organization Name is required");
    setSaving(true);
    setError("");

    try {
      const payload = {
        name: form.name,
        contactPhone: form.contactPhone || null,
        contactEmail: form.contactEmail || null,
        creditLimit: form.creditLimit ? parseFloat(form.creditLimit) : null,
        isActive: form.isActive,
        invoiceFormat: form.invoiceFormat,
      };

      if (editOrg) {
        await api.put(`/corporate/${editOrg.id}`, payload);
        toast.success("Organization updated");
      } else {
        await api.post("/corporate", payload);
        toast.success("Organization added");
      }
      setShowForm(false);
      refetch();
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save organization");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <TopBar title="Corporate Organizations" subtitle="Manage corporate deferred payment organizations" />
      {/* The form sits above the table, so while it's open the page scrolls normally
          instead of squeezing the table. */}
      <div className={`page-content${showForm ? "" : " layout-full-height"}`}>
        <div className="sticky-stats-container">
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
          <h2 style={{ fontSize: "1.2rem", fontWeight: 600 }}>Organizations</h2>
          <button className="btn btn-primary" onClick={openNew}>+ Add Organization</button>
        </div>
        </div>

        {showForm && (
          <form onSubmit={handleSubmit} className="glass" style={{ padding: 20, marginBottom: 24, borderRadius: 8 }}>
            <h3 style={{ marginBottom: 16, fontSize: "1.1rem", fontWeight: 600 }}>{editOrg ? "Edit" : "New"} Organization</h3>
            {error && <div style={{ color: "red", marginBottom: 12 }}>{error}</div>}
            
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
              <div>
                <label className="form-label">Organization Name *</label>
                <input className="form-control" value={form.name} onChange={set("name")} required />
              </div>
              <div>
                <label className="form-label">Credit Limit (₦)</label>
                <input type="number" className="form-control" value={form.creditLimit} onChange={set("creditLimit")} placeholder="Optional" />
              </div>
              <div>
                <label className="form-label">Contact Phone</label>
                <input className="form-control" value={form.contactPhone} onChange={set("contactPhone")} />
              </div>
              <div>
                <label className="form-label">Contact Email</label>
                <input type="email" className="form-control" value={form.contactEmail} onChange={set("contactEmail")} />
              </div>
              <div>
                <label className="form-label">Printed Invoice Format</label>
                <SearchableSelect className="form-control" value={form.invoiceFormat} onChange={set("invoiceFormat")}>
                  <option value="STANDARD">Standard hospital invoice</option>
                  <option value="ICRC">ICRC Individual Patient Treatment Form</option>
                </SearchableSelect>
              </div>
            </div>

            {editOrg && (
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input type="checkbox" checked={form.isActive} onChange={set("isActive")} />
                  <span>Active (Can register new patients)</span>
                </label>
              </div>
            )}

            <div style={{ display: "flex", gap: 12 }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving..." : "Save Organization"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="table-scroll-container animate-fade-up">
          <table className="emr-table">
            <thead>
              <tr>
                <th>Organization Name</th>
                <th>Contact</th>
                <th>Credit Limit</th>
                <th>Amount Owed</th>
                <th>Amount Remaining</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orgs.map((o) => {
                const balance = Number(o.accountBalance);
                const owed = balance < 0 ? Math.abs(balance) : 0;
                const remaining = balance > 0 ? balance : 0;
                return (
                <tr key={o.id}>
                  <td style={{ fontWeight: 600 }}>{o.name}</td>
                  <td>
                    {o.contactPhone && <div>📞 {o.contactPhone}</div>}
                    {o.contactEmail && <div>✉️ {o.contactEmail}</div>}
                  </td>
                  <td>{o.creditLimit ? `₦${o.creditLimit.toLocaleString()}` : "No Limit"}</td>
                  <td style={{ fontWeight: 700, color: owed > 0 ? "var(--red-400)" : "var(--text-muted)" }}>
                    {owed > 0 ? `⚠️ ₦${owed.toLocaleString()}` : "₦0"}
                  </td>
                  <td style={{ fontWeight: 700, color: remaining > 0 ? "var(--green-400)" : "var(--text-muted)" }}>
                    {remaining > 0 ? `₦${remaining.toLocaleString()}` : "₦0"}
                  </td>
                  <td>
                    {o.isActive ? (
                      <span className="badge badge-success">Active</span>
                    ) : (
                      <span className="badge badge-danger">Inactive</span>
                    )}
                  </td>
                  <td>
                    <button className="btn btn-sm btn-secondary" onClick={() => openEdit(o)}>Edit</button>
                  </td>
                </tr>
                );
              })}
              {orgs.length === 0 && !showForm && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 30, color: "var(--text-muted)" }}>
                    No corporate organizations found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
