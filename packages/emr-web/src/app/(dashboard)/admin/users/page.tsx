"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface User {
  id: string;
  staffId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  phone: string | null;
  isActive: boolean;
  isHeadOfCadre?: boolean;
  createdAt: string;
}

const ROLES = ["ADMIN", "DOCTOR", "NURSE", "PHARMACIST", "PHARMACY_TECH", "RECEPTIONIST", "CASHIER", "ACCOUNTANT", "PROPRIETOR", "LAB_TECHNICIAN", "LAB_SCIENTIST", "RADIOLOGIST"];

export default function AdminUsersPage() {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", password: "", role: "RECEPTIONIST", phone: "", isHeadOfCadre: false });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterRole, setFilterRole] = useState("");

  const { data: users = [], isLoading } = useQuery<User[]>({
    queryKey: ["admin-users"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase();
    const matchSearch = !q || u.firstName.toLowerCase().includes(q) || u.lastName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.staffId.toLowerCase().includes(q);
    const matchRole = !filterRole || u.role === filterRole;
    return matchSearch && matchRole;
  });

  const openAdd = () => {
    setEditUser(null);
    setForm({ firstName: "", lastName: "", email: "", password: "", role: "RECEPTIONIST", phone: "", isHeadOfCadre: false });
    setError("");
    setShowModal(true);
  };

  const openEdit = (u: User) => {
    setEditUser(u);
    setForm({ firstName: u.firstName, lastName: u.lastName, email: u.email, password: "", role: u.role, phone: u.phone || "", isHeadOfCadre: !!u.isHeadOfCadre });
    setError("");
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      if (editUser) {
        await api.patch(`/users/${editUser.id}`, { firstName: form.firstName, lastName: form.lastName, phone: form.phone, role: form.role, isHeadOfCadre: form.isHeadOfCadre });
      } else {
        await api.post("/users", form);
      }
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      setShowModal(false);
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to save user");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await api.patch(`/users/${u.id}`, { isActive: !u.isActive });
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    } catch {
      // silent
    }
  };

  const handleDelete = async (u: User) => {
    if (!window.confirm(`Are you sure you want to delete staff user "${u.firstName} ${u.lastName}" (${u.staffId})?`)) return;
    try {
      const res = await api.delete(`/users/${u.id}`);
      toast.success(res.data.message || "User account removed successfully.");
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete user.");
    }
  };

  const setF = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  return (
    <>
      <TopBar title="Staff Users" subtitle="Manage employee access and roles" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {/* Modal */}
        {showModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(4,13,26,0.85)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 540, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>
                {editUser ? "Edit Staff" : "Add New Staff"}
              </h2>
              <form onSubmit={handleSave} autoComplete="off">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">First Name *</label>
                    <input className="form-control" value={form.firstName} onChange={setF("firstName")} required placeholder="e.g. Jane" autoComplete="off" />
                  </div>
                  <div>
                    <label className="form-label">Last Name *</label>
                    <input className="form-control" value={form.lastName} onChange={setF("lastName")} required placeholder="e.g. Doe" />
                  </div>
                  <div>
                    <label className="form-label">Email Address *</label>
                    <input type="email" className="form-control" value={form.email} onChange={setF("email")} required disabled={!!editUser} placeholder="jane@hospital.com" autoComplete="off" />
                  </div>
                  <div>
                    <label className="form-label">Password {editUser ? "(Cannot edit here)" : "*"}</label>
                    <input type="password" className="form-control" value={form.password} onChange={setF("password")} required={!editUser} disabled={!!editUser} placeholder={editUser ? "••••••••" : "Temp Password"} autoComplete="new-password" />
                  </div>
                  <div>
                    <label className="form-label">System Role *</label>
                    <select className="form-control" value={form.role} onChange={setF("role")}>
                      {ROLES.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Phone Number</label>
                    <input type="number" className="form-control" value={form.phone} onChange={setF("phone")} placeholder="080..." />
                  </div>
                </div>
                <div style={{ marginBottom: 16 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: (form.role === "PHARMACY_TECH" || form.role === "LAB_TECHNICIAN") ? "not-allowed" : "pointer", opacity: (form.role === "PHARMACY_TECH" || form.role === "LAB_TECHNICIAN") ? 0.5 : 1 }}>
                    <input type="checkbox" checked={form.isHeadOfCadre} onChange={(e) => setForm(p => ({ ...p, isHeadOfCadre: e.target.checked }))} disabled={form.role === "PHARMACY_TECH" || form.role === "LAB_TECHNICIAN"} />
                    <span style={{ fontWeight: 600 }}>Assign as Head of Cadre</span>
                  </label>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginLeft: 21, marginTop: 4 }}>
                    {(form.role === "PHARMACY_TECH" || form.role === "LAB_TECHNICIAN") ? "Pharmacy and Lab Technicians cannot be assigned as Heads." : "Only one person can be the head. Assigning this will remove the head status from any current head of this role."}
                  </div>
                </div>
                {error && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", color: "var(--red-400)", borderRadius: "var(--radius-sm)", marginBottom: 16, fontSize: "0.875rem" }}>
                    âš ï¸ {error}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? "Saving..." : editUser ? "âœ… Update Staff" : "âœ… Create Staff"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={saving}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
          <div>
            <div className="section-title">All Staff</div>
            <div className="section-subtitle">{filteredUsers.length} staff members</div>
          </div>
          <button className="btn btn-primary" onClick={openAdd}>+ Add Staff Member</button>
        </div>

        <div style={{ display: "flex", gap: 16, marginBottom: 20 }}>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search by name, email, or ID..." 
            value={searchQuery} 
            onChange={(e) => setSearchQuery(e.target.value)} 
            style={{ flex: 1, maxWidth: 400 }}
          />
          <select 
            className="form-control" 
            value={filterRole} 
            onChange={(e) => setFilterRole(e.target.value)} 
            style={{ width: 200 }}
          >
            <option value="">All Roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
          </select>
        </div>

        </div>        <div className="table-scroll-container animate-fade-up">
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Staff ID</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th>Head</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0" }}>Loading users...</td></tr>}
                {filteredUsers.map((u) => (
                  <tr key={u.id} style={{ opacity: u.isActive ? 1 : 0.5 }}>
                    <td style={{ fontFamily: "monospace", color: "var(--teal-400)", fontWeight: 600 }}>{u.staffId}</td>
                    <td style={{ fontWeight: 600 }}>{(u.firstName + ' ' + u.lastName)}</td>
                    <td>
                      <span className="badge badge-slate">{u.role.replace("_", " ")}</span>
                    </td>
                    <td>
                      <div style={{ fontSize: "0.85rem" }}>{u.email}</div>
                      {u.phone && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{u.phone}</div>}
                    </td>
                    <td>
                      <span className={`badge ${u.isActive ? "badge-green" : "badge-slate"}`} style={{ color: u.isActive ? "var(--green-400)" : "var(--red-400)" }}>
                        {u.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      {u.isHeadOfCadre && <span className="badge badge-primary">Head</span>}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(u)}>Edit</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => toggleActive(u)}>
                          {u.isActive ? "Deactivate" : "Activate"}
                        </button>
                        {u.role !== "ADMIN" && (
                          <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDelete(u)}>
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      </div>
    </>
  );
}
