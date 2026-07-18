"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { UserRole } from "@emr/shared";

interface User {
  id: string;
  staffId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  isHeadOfCadre?: boolean;
  createdAt: string;
}

const ROLE_COLORS: Record<string, string> = {
  ADMIN: "badge-red", DOCTOR: "badge-teal", NURSE: "badge-teal",
  PHARMACIST: "badge-green", PHARMACY_TECH: "badge-green", RECEPTIONIST: "badge-slate",
  CASHIER: "badge-amber", ACCOUNTANT: "badge-amber",
  PROPRIETOR: "badge-red", LAB_TECHNICIAN: "badge-green", LAB_SCIENTIST: "badge-green",
  RADIOLOGIST: "badge-slate"
};

export default function AdminPage() {
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", password: "", role: "DOCTOR", phone: "" });
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  const { data: users = [] } = useQuery<User[]>({
    queryKey: ["admin-users"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });

  const set = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setError("");
    try {
      await api.post("/users", form);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      setShowAdd(false);
      setForm({ firstName: "", lastName: "", email: "", password: "", role: "DOCTOR", phone: "" });
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to create user");
    } finally {
      setAdding(false);
    }
  };

  const toggleActive = async (id: string, isActive: boolean) => {
    await api.patch(`/users/${id}`, { isActive: !isActive });
    qc.invalidateQueries({ queryKey: ["admin-users"] });
  };

  return (
    <>
      <TopBar title="Admin Panel" subtitle="User management & system configuration" />
      <div className="page-content">

        {/* Quick links */}
        <div style={{ display: "flex", gap: 12, marginBottom: 24 }}>
          <Link href="/admin/services" className="btn btn-secondary">💲 Service Prices</Link>
          <Link href="/admin/wards" className="btn btn-secondary">🛏️ Wards & Beds</Link>
        </div>

        {/* Add User Modal */}
        {showAdd && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(4,13,26,0.85)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 560, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>Add New Staff Member</h2>
              {error && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {error}</div>}
              <form onSubmit={handleAdd}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">First Name *</label>
                    <input className="form-control" value={form.firstName} onChange={set("firstName")} required placeholder="e.g. Amina" />
                  </div>
                  <div>
                    <label className="form-label">Last Name *</label>
                    <input className="form-control" value={form.lastName} onChange={set("lastName")} required placeholder="e.g. Bello" />
                  </div>
                  <div>
                    <label className="form-label">Email *</label>
                    <input type="email" className="form-control" value={form.email} onChange={set("email")} required placeholder="staff@hospital.com" />
                  </div>
                  <div>
                    <label className="form-label">Password *</label>
                    <input type="password" className="form-control" value={form.password} onChange={set("password")} required placeholder="••••••••" />
                  </div>
                  <div>
                    <label className="form-label">Phone</label>
                    <input type="number" className="form-control" value={form.phone} onChange={set("phone")} placeholder="08012345678" />
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Role *</label>
                    <select className="form-control" value={form.role} onChange={set("role")} required>
                      {Object.values(UserRole).map((r) => <option key={r} value={r}>{r.replace(/_/g, " ")}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={adding}>{adding ? "Creating..." : "✅ Create Staff Account"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowAdd(false); setError(""); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Users Table */}
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Staff Users ({users.length})</div>
              <div className="section-subtitle">All registered system users</div>
            </div>
            <button className="btn btn-primary" onClick={() => setShowAdd(true)}>+ Add Staff</button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr><th>Staff ID</th><th>Name</th><th>Email</th><th>Role</th><th>Head</th><th>Phone</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{u.staffId}</td>
                    <td>{(u.firstName + ' ' + u.lastName)}</td>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{u.email}</td>
                    <td><span className={`badge ${ROLE_COLORS[u.role] || "badge-slate"}`}>{u.role.replace(/_/g, " ")}</span></td>
                    <td>{u.isHeadOfCadre && <span className="badge badge-primary">Head</span>}</td>
                    <td style={{ color: "var(--text-muted)" }}>{u.phone || "—"}</td>
                    <td>
                      <span className={`badge ${u.isActive ? "badge-green" : "badge-red"}`}>
                        {u.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      <button className={`btn btn-sm ${u.isActive ? "btn-danger" : "btn-secondary"}`} onClick={() => toggleActive(u.id, u.isActive)}>
                        {u.isActive ? "Deactivate" : "Activate"}
                      </button>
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
