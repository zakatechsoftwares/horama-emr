"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { KeyRound, X, UserPlus } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";

interface User {
  id: string;
  staffId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  phone?: string;
  isActive: boolean;
  isHeadOfCadre?: boolean;
}

const ROLES = ["ADMIN", "DOCTOR", "NURSE", "PHARMACIST", "PHARMACY_TECH", "LAB_SCIENTIST", "LAB_TECHNICIAN", "RECEPTIONIST", "CASHIER", "ACCOUNTANT", "PROPRIETOR", "PHYSIOTHERAPIST"];

export default function ProprietorUsersPage() {
  const qc = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [filterRole, setFilterRole] = useState("");
  
  const [showModal, setShowModal] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);

  // Reset Password Modal State
  const [resetModal, setResetModal] = useState<{ userId: string; name: string } | null>(null);
  const [newPasswordVal, setNewPasswordVal] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  // Form-level validation
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isValidatingEmail, setIsValidatingEmail] = useState(false);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    role: "DOCTOR",
    phone: "",
    isHeadOfCadre: false,
  });

  const { data: users = [], isLoading } = useQuery<User[]>({
    queryKey: ["proprietor-users"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });

  const filteredUsers = users.filter((u) => {
    const full = `${u.firstName} ${u.lastName}`.toLowerCase();
    const matchesSearch = full.includes(searchQuery.toLowerCase()) || 
                          u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          u.staffId.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesRole = !filterRole || u.role === filterRole;
    return matchesSearch && matchesRole;
  });

  const openCreate = () => {
    setEditUser(null);
    setForm({ firstName: "", lastName: "", email: "", password: "", role: "DOCTOR", phone: "", isHeadOfCadre: false });
    setShowModal(true);
  };

  const openEdit = (u: User) => {
    setEditUser(u);
    setForm({
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      password: "",
      role: u.role,
      phone: u.phone || "",
      isHeadOfCadre: u.isHeadOfCadre || false,
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: any) => {
    e?.preventDefault();
    setEmailError(null);

    // Basic email format check
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!editUser && !emailRegex.test(form.email)) {
      setEmailError("Please enter a valid email address format (e.g. name@hospital.com).");
      return;
    }

    try {
      if (editUser) {
        await api.patch(`/users/${editUser.id}`, {
          firstName: form.firstName,
          lastName: form.lastName,
          phone: form.phone,
          isHeadOfCadre: form.isHeadOfCadre,
          role: form.role,
        });
        toast.success("Staff profile updated!");
      } else {
        setIsValidatingEmail(true);
        await api.post("/users", form);
        setIsValidatingEmail(false);
        toast.success("Staff account created successfully!");
      }
      setShowModal(false);
      qc.invalidateQueries({ queryKey: ["proprietor-users"] });
    } catch (err: any) {
      setIsValidatingEmail(false);
      if (err.response?.data?.requiresConfirmation) {
        // Hard-block: email failed ZeroBounce validation, cannot proceed
        setEmailError(err.response.data.emailWarning || "This email address could not be verified. Please use a valid, deliverable email.");
        toast.error("Invalid email address. Please use a verifiable email.");
      } else {
        toast.error(err.response?.data?.error || err.message || "Failed to save user");
      }
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await api.patch(`/users/${u.id}`, { isActive: !u.isActive });
      qc.invalidateQueries({ queryKey: ["proprietor-users"] });
      toast.success(`User ${!u.isActive ? "activated" : "deactivated"}`);
    } catch {
      toast.error("Failed to toggle status");
    }
  };

  const handleDelete = async (u: User) => {
    if (!window.confirm(`Are you sure you want to delete staff user "${u.firstName} ${u.lastName}" (${u.staffId})?`)) return;
    try {
      const res = await api.delete(`/users/${u.id}`);
      toast.success(res.data.message || "User account removed successfully.");
      qc.invalidateQueries({ queryKey: ["proprietor-users"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete user.");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModal || !newPasswordVal) return;
    setIsResetting(true);
    try {
      const res = await api.post(`/users/${resetModal.userId}/reset-password`, { newPassword: newPasswordVal });
      toast.success(res.data.message || "Password updated successfully!");
      setResetModal(null);
      setNewPasswordVal("");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to reset password.");
    } finally {
      setIsResetting(false);
    }
  };

  const setF = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((p) => ({ ...p, [f]: e.target.value }));

  return (
    <>
      <TopBar title="Staff Users" subtitle="Manage employee access, roles, and security credentials" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div className="section-title">Hospital Staff Directory</div>
              <div className="section-subtitle">{users.length} registered staff members</div>
            </div>
            <button className="btn btn-primary" onClick={openCreate}>
              + Create Staff Member
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div style={{ display: "flex", gap: 12, padding: "12px 0", flexWrap: "wrap" }}>
          <input 
            type="text" 
            className="form-control" 
            placeholder="Search by name, email, or ID..." 
            value={searchQuery} 
            onChange={(e) => setSearchQuery(e.target.value)} 
            style={{ flex: 1, maxWidth: 400 }}
          />
          <SearchableSelect 
            className="form-control" 
            value={filterRole} 
            onChange={(e) => setFilterRole(e.target.value)} 
            style={{ width: 200 }}
          >
            <option value="">All Roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
          </SearchableSelect>
        </div>

        <div className="table-scroll-container animate-fade-up">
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
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(u)}>Edit</button>
                      <button 
                        className="btn btn-secondary btn-sm" 
                        style={{ color: "#3b82f6", display: "flex", alignItems: "center", gap: 4 }}
                        onClick={() => setResetModal({ userId: u.id, name: `${u.firstName} ${u.lastName}` })}
                      >
                        <KeyRound size={12} /> Reset Password
                      </button>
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

        {/* Create / Edit Staff Modal */}
        {showModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ maxWidth: 540, padding: 0, overflow: "hidden" }}>
              <div style={{ 
                display: "flex", justifyContent: "space-between", alignItems: "flex-start", 
                padding: "24px 24px 16px 24px",
                background: "linear-gradient(to right, rgba(20,184,166,0.05), transparent)",
                borderBottom: "1px solid rgba(255,255,255,0.05)"
              }}>
                <div>
                  <div className="section-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{
                      width: 36, height: 36, borderRadius: 10, background: "rgba(20,184,166,0.15)",
                      display: "flex", alignItems: "center", justifyContent: "center", color: "var(--teal-400)"
                    }}>
                      <UserPlus size={18} />
                    </div>
                    {editUser ? "Edit Staff User" : "Create New Staff Account"}
                  </div>
                  <div className="section-subtitle" style={{ marginTop: 6, paddingLeft: 46 }}>
                    {editUser ? "Update personnel details and access level." : "Register a new employee and set their system role."}
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowModal(false)} style={{ borderRadius: "50%", padding: 8 }}>
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSubmit} style={{ padding: "24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div>
                      <label className="form-label" style={{ fontWeight: 600 }}>First Name <span style={{ color: "var(--red-400)" }}>*</span></label>
                      <input className="form-control" placeholder="e.g. Jane" value={form.firstName} onChange={setF("firstName")} required />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontWeight: 600 }}>Last Name <span style={{ color: "var(--red-400)" }}>*</span></label>
                      <input className="form-control" placeholder="e.g. Doe" value={form.lastName} onChange={setF("lastName")} required />
                    </div>
                  </div>

                  <div>
                    <label className="form-label" style={{ fontWeight: 600 }}>Email Address <span style={{ color: "var(--red-400)" }}>*</span></label>
                    <input 
                      className={`form-control ${emailError ? "border-red-400" : ""}`} 
                      type="email" 
                      placeholder="jane.doe@hospital.com" 
                      value={form.email} 
                      onChange={(e) => { setF("email")(e); setEmailError(null); }} 
                      disabled={!!editUser} 
                      required 
                    />
                    {emailError && (
                      <div style={{ marginTop: 6, padding: "8px 12px", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 6, color: "var(--red-400)", fontSize: "0.82rem", lineHeight: 1.4 }}>
                        ⚠️ {emailError}
                      </div>
                    )}
                  </div>

                  {!editUser && (
                    <div>
                      <label className="form-label" style={{ fontWeight: 600 }}>Initial Password <span style={{ color: "var(--red-400)" }}>*</span></label>
                      <input className="form-control" type="password" placeholder="Min 6 characters" value={form.password} onChange={setF("password")} required />
                    </div>
                  )}

                  <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div>
                      <label className="form-label" style={{ fontWeight: 600 }}>System Role <span style={{ color: "var(--red-400)" }}>*</span></label>
                      <SearchableSelect className="form-control" value={form.role} onChange={setF("role")}>
                        {ROLES.map((r) => <option key={r} value={r}>{r.replace("_", " ")}</option>)}
                      </SearchableSelect>
                    </div>
                    <div>
                      <label className="form-label" style={{ fontWeight: 600 }}>Phone Number</label>
                      <input className="form-control" type="tel" placeholder="+123 456 7890" value={form.phone} onChange={setF("phone")} />
                    </div>
                  </div>

                  {!["PHARMACY_TECH", "LAB_TECHNICIAN"].includes(form.role) && (
                    <div style={{ 
                      display: "flex", alignItems: "flex-start", gap: 12, marginTop: 8,
                      background: "rgba(255,255,255,0.02)", padding: 16, borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border-color)"
                    }}>
                      <input 
                        type="checkbox" 
                        id="isHead" 
                        checked={form.isHeadOfCadre} 
                        onChange={(e) => setForm((p) => ({ ...p, isHeadOfCadre: e.target.checked }))} 
                        style={{ marginTop: 4, transform: "scale(1.2)", cursor: "pointer", accentColor: "var(--teal-500)" }}
                      />
                      <div>
                        <label htmlFor="isHead" style={{ fontWeight: 600, color: "var(--text-primary)", marginBottom: 4, display: "block", cursor: "pointer" }}>
                          Head of Cadre
                        </label>
                        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          Grants privileges to manage rosters, approve leaves, and oversee cadre operations.
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 32 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" style={{ minWidth: 120 }} disabled={isValidatingEmail}>
                    {isValidatingEmail ? "Validating Email..." : editUser ? "Save Changes" : "Create Account"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Reset Password Modal */}
        {resetModal && (
          <div className="modal-backdrop">
            <div className="modal-content glass animate-fade-up" style={{ maxWidth: 420, padding: 0, overflow: "hidden" }}>
              <div className="modal-header">
                <div>
                  <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 32, height: 32, borderRadius: 8, background: "rgba(245,158,11,0.15)",
                        display: "inline-flex", alignItems: "center", justifyContent: "center", color: "var(--amber-400)", flexShrink: 0,
                      }}
                    >
                      <KeyRound size={16} />
                    </span>
                    Reset Staff Password
                  </h3>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2, paddingLeft: 40 }}>
                    Resetting credentials for {resetModal.name}
                  </div>
                </div>
                <button className="btn-icon" onClick={() => setResetModal(null)}>
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleResetPassword} style={{ padding: "20px 24px 24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div>
                    <label className="form-label">New Temporary Password *</label>
                    <input
                      type="password"
                      className="form-control"
                      placeholder="Enter new password (min 4 chars)..."
                      value={newPasswordVal}
                      onChange={(e) => setNewPasswordVal(e.target.value)}
                      required
                      minLength={4}
                      autoFocus
                    />
                  </div>
                  <div style={{
                    display: "flex", gap: 8, fontSize: "0.78rem", color: "var(--text-muted)",
                    background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 8, padding: "10px 12px",
                  }}>
                    <span>💡</span>
                    <span>Once saved, active sessions for this user will be logged out, requiring them to sign in with this new password.</span>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setResetModal(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={isResetting || !newPasswordVal}>
                    {isResetting ? "Saving..." : "🔑 Reset Password"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}


      </div>
    </>
  );
}
