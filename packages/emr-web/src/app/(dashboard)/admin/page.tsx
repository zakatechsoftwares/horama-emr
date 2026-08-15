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
  const { data: users = [] } = useQuery<User[]>({
    queryKey: ["admin-users"],
    queryFn: async () => (await api.get("/users")).data,
  });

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

        {/* Users Table */}
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Staff Users ({users.length})</div>
              <div className="section-subtitle">All registered system users</div>
            </div>
            <Link href="/admin/users" className="btn btn-primary">Manage Staff</Link>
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
