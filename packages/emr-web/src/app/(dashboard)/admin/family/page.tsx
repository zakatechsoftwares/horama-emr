"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface FamilyProfile {
  id: string;
  familyName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  creditLimit: number | null;
  accountBalance: number;
  createdAt: string;
  patients?: { paymentType: string; outstandingBalance: number }[];
}

// Sum of what this family's FAMILY_DEFERRED members individually owe
// (Patient.outstandingBalance) — separate from accountBalance, which only
// tracks the prepaid FAMILY_ACCOUNT wallet. A family can have members on
// either or both payment types.
function deferredBalance(f: FamilyProfile) {
  return (f.patients || [])
    .filter((p) => p.paymentType === "FAMILY_DEFERRED")
    .reduce((s, p) => s + Number(p.outstandingBalance), 0);
}

export default function FamilyProfilesPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [editFamily, setEditFamily] = useState<FamilyProfile | null>(null);
  const [form, setForm] = useState({ familyName: "", contactPhone: "", contactEmail: "", creditLimit: "", accountType: "DEPOSIT" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const { data: families = [], refetch } = useQuery<FamilyProfile[]>({
    queryKey: ["family-profiles"],
    queryFn: () => api.get("/family").then((r) => r.data),
  });

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const openAdd = () => {
    setEditFamily(null);
    setForm({ familyName: "", contactPhone: "", contactEmail: "", creditLimit: "", accountType: "DEPOSIT" });
    setError("");
    setShowForm(true);
  };

  const openEdit = (f: FamilyProfile) => {
    setEditFamily(f);
    setForm({ familyName: f.familyName, contactPhone: f.contactPhone || "", contactEmail: f.contactEmail || "", creditLimit: f.creditLimit ? String(f.creditLimit) : "", accountType: f.creditLimit ? "DEFERRED" : "DEPOSIT" });
    setError("");
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload = { ...form, creditLimit: form.accountType === "DEFERRED" && form.creditLimit ? parseFloat(form.creditLimit) : null };
      if (editFamily) {
        await api.patch(`/family/${editFamily.id}`, payload);
      } else {
        await api.post("/family", payload);
      }
      qc.invalidateQueries({ queryKey: ["family-profiles"] });
      setShowForm(false);
      setForm({ familyName: "", contactPhone: "", contactEmail: "", creditLimit: "", accountType: "DEPOSIT" });
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (family: FamilyProfile) => {
    if (!window.confirm(`Are you sure you want to delete the family profile "${family.familyName}"?`)) return;
    try {
      await api.delete(`/family/${family.id}`);
      qc.invalidateQueries({ queryKey: ["family-profiles"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete family profile.");
    }
  };

  return (
    <>
      <TopBar title="Family Accounts" subtitle="Manage deposit and deferred payment profiles" />
      <div className="page-content">

        {showForm && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, borderLeft: "4px solid var(--violet-400)" }}>
            <div style={{ fontWeight: 700, marginBottom: 20 }}>👨‍👩‍👧‍👦 {editFamily ? "Edit Account Profile" : "Add New Account Profile"}</div>
            {error && (
              <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.85rem" }}>
                ⚠️ {error}
              </div>
            )}
            <form onSubmit={handleSave}>
              <div style={{ marginBottom: 20 }}>
                <label className="form-label">Account Type *</label>
                <div style={{ display: "flex", gap: 20, marginTop: 8 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input type="radio" name="accountType" value="DEPOSIT" checked={form.accountType === "DEPOSIT"} onChange={() => setForm(p => ({ ...p, accountType: "DEPOSIT" }))} />
                    Pre-paid Deposit Account
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input type="radio" name="accountType" value="DEFERRED" checked={form.accountType === "DEFERRED"} onChange={() => setForm(p => ({ ...p, accountType: "DEFERRED" }))} />
                    Deferred Payment Account (Credit)
                  </label>
                </div>
              </div>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div>
                  <label className="form-label">Account / Family Name *</label>
                  <input className="form-control" value={form.familyName} onChange={set("familyName")} placeholder="e.g. The Adeleke Family" required />
                </div>
                <div>
                  <label className="form-label">Contact Phone</label>
                  <input type="number" className="form-control" value={form.contactPhone} onChange={set("contactPhone")} placeholder="08012345678" />
                </div>
                <div>
                  <label className="form-label">Contact Email</label>
                  <input type="email" className="form-control" value={form.contactEmail} onChange={set("contactEmail")} placeholder="family@example.com" />
                </div>
                {form.accountType === "DEFERRED" && (
                  <div>
                    <label className="form-label">Credit Limit (₦) *</label>
                    <input type="number" step="0.01" className="form-control" value={form.creditLimit} onChange={set("creditLimit")} placeholder="e.g. 50000" required={form.accountType === "DEFERRED"} />
                  </div>
                )}
              </div>
              <div style={{ display: "flex", gap: 12 }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : editFamily ? "✅ Update Profile" : "✅ Save Profile"}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              </div>
            </form>
          </div>
        )}

        <div className="sticky-toolbar" style={{ display: "flex", gap: 16, marginBottom: 20, padding: "12px 4px" }}>
          <input
            type="text"
            className="form-control"
            placeholder="Search by family name or contact..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, maxWidth: 400 }}
          />
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Registered Accounts</div>
              <div className="section-subtitle">{`${families.length} account${families.length !== 1 ? "s" : ""} on file`}</div>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
              <button className="btn btn-primary btn-sm" onClick={openAdd}>+ Add Profile</button>
            </div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Account Name</th>
                  <th>Contact Phone</th>
                  <th>Contact Email</th>
                  <th>Credit Limit</th>
                  <th>Amount Owed</th>
                  <th>Amount Remaining</th>
                  <th>Members Owe (Deferred)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {families.filter(f => !searchQuery || f.familyName.toLowerCase().includes(searchQuery.toLowerCase()) || f.contactPhone?.includes(searchQuery) || f.contactEmail?.toLowerCase().includes(searchQuery.toLowerCase())).length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>
                      {families.length === 0 ? "No family profiles registered yet. Add one to get started." : "No accounts match your search."}
                    </td>
                  </tr>
                )}
                {families
                  .filter(f => !searchQuery || f.familyName.toLowerCase().includes(searchQuery.toLowerCase()) || f.contactPhone?.includes(searchQuery) || f.contactEmail?.toLowerCase().includes(searchQuery.toLowerCase()))
                  .map((f) => {
                    const balance = Number(f.accountBalance);
                    const owed = balance < 0 ? Math.abs(balance) : 0;
                    const remaining = balance > 0 ? balance : 0;
                    const membersOwe = deferredBalance(f);
                    return (
                  <tr key={f.id} className="hover-bg" style={{ cursor: "pointer" }} onClick={() => router.push(`/admin/family/${f.id}`)}>
                    <td style={{ fontWeight: 600 }}>{f.familyName}</td>
                    <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>
                      {f.contactPhone || <span style={{ color: "var(--text-muted)" }}>—</span>}
                    </td>
                    <td>{f.contactEmail || <span style={{ color: "var(--text-muted)" }}>—</span>}</td>
                    <td style={{ fontWeight: 600, color: f.creditLimit ? "var(--teal-400)" : "var(--text-muted)" }}>
                      {f.creditLimit ? `₦${f.creditLimit.toLocaleString()}` : "No Limit"}
                    </td>
                    <td style={{ fontWeight: 700, fontSize: "1.05rem", color: owed > 0 ? "var(--red-400)" : "var(--text-muted)" }}>
                      {owed > 0 ? `⚠️ ₦${owed.toLocaleString()}` : "₦0"}
                    </td>
                    <td style={{ fontWeight: 700, fontSize: "1.05rem", color: remaining > 0 ? "var(--green-400)" : "var(--text-muted)" }}>
                      {remaining > 0 ? `₦${remaining.toLocaleString()}` : "₦0"}
                    </td>
                    <td style={{ fontWeight: 700, fontSize: "1.05rem", color: membersOwe > 0 ? "var(--red-400)" : "var(--text-muted)" }}>
                      {membersOwe > 0 ? `⚠️ ₦${membersOwe.toLocaleString()}` : "₦0"}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => router.push(`/admin/family/${f.id}`)}>
                          View Details
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(f)}>
                          Edit
                        </button>
                        <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDelete(f)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
