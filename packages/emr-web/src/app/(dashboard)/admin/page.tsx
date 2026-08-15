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


      </div>
    </>
  );
}
