"use client";
import { branding } from "@/lib/branding";
import { specialistModulesEnabled } from "@/lib/specialistModules";
import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { useUIStore } from "@/store/uiStore";
import { UserRole } from "@emr/shared";
import { ChangePasswordModal } from "./ChangePasswordModal";

interface NavItem {
  label: string;
  href: string;
  icon: string;
}

const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  [UserRole.PHYSIOTHERAPIST]: specialistModulesEnabled ? [
    { label: "Dashboard / Queue", href: "/physiotherapist", icon: "🏠" },
    { label: "Sessions", href: "/physiotherapist/sessions", icon: "🏃" },
  ] : [],
  [UserRole.RECEPTIONIST]: [
    { label: "Dashboard", href: "/reception", icon: "🏠" },
    { label: "Register Patient", href: "/reception/register", icon: "➕" },
    { label: "Patient Search", href: "/reception/patients", icon: "🔍" },
    { label: "Certificates & Reports", href: "/reception/certificates", icon: "📜" },
    { label: "Discharge Summaries", href: "/reception/discharge-summaries", icon: "📄" },
    { label: "HMO Desk", href: "/reception/hmo", icon: "🏥" },
    { label: "Corporate Desk", href: "/reception/corporate", icon: "🏢" },
    { label: "Archives", href: "/reception/archives", icon: "🗄️" },
  ],
  [UserRole.NURSE]: [
    { label: "Dashboard / Queue", href: "/nurse", icon: "🏠" },
    { label: "Labour Ward", href: "/nurse/labour", icon: "👶" },
    { label: "Ward Rounds", href: "/nurse/ward", icon: "🛏️" },
    { label: "Admissions", href: "/nurse/admissions", icon: "🏥" },
    { label: "Discharge Summaries", href: "/nurse/discharge-summaries", icon: "📄" },
    { label: "Theater", href: "/nurse/theater", icon: "🔪" },
    { label: "Blood Transfusion", href: "/nurse/blood-transfusion", icon: "🩸" },
    { label: "IV/IM Administration", href: "/nurse/parenteral", icon: "💉" },
    { label: "Immunisations", href: "/nurse/immunisations", icon: "🧒" },
    { label: "SCBU (Newborns)", href: "/nurse/scbu", icon: "🍼" },
    { label: "Requisitions", href: "/nurse/requisitions", icon: "🛒" },
  ],
  [UserRole.DOCTOR]: [
    { label: "Dashboard", href: "/doctor", icon: "🏠" },
    { label: "My Queue", href: "/doctor/queue", icon: "👤" },
    { label: "Maternity Clinic", href: "/doctor/maternity", icon: "🤰" },
    { label: "Labour Ward", href: "/doctor/labour", icon: "👶" },
    { label: "Certificates & Reports", href: "/doctor/certificates", icon: "📜" },
    { label: "Patient Directory", href: "/doctor/directory", icon: "📖" },
    { label: "Pending Results", href: "/doctor/results", icon: "🧪" },
    { label: "Radiology Queue", href: "/radiology/queue", icon: "🩻" },
    { label: "Inpatients", href: "/doctor/inpatients", icon: "🛏️" },
    { label: "Discharge Summaries", href: "/doctor/discharge-summaries", icon: "📄" },
    { label: "Theater", href: "/doctor/theater", icon: "🔪" },
    { label: "Blood Transfusion", href: "/doctor/blood-transfusion", icon: "🩸" },
    { label: "SCBU (Newborns)", href: "/doctor/scbu", icon: "🍼" },
  ],
  [UserRole.PHARMACIST]: [
    { label: "Dashboard & Queue", href: "/pharmacy", icon: "🏠" },
    { label: "Stock Management", href: "/pharmacy/stock", icon: "📦" },
    { label: "Stock Alerts", href: "/pharmacy/alerts", icon: "⚠️" },
    { label: "Requisitions", href: "/pharmacy/requisitions", icon: "🛒" },
    { label: "Children's Dosing", href: "/pharmacy/paediatric-dosing", icon: "🧒" },
    { label: "Analytics", href: "/pharmacy/dashboard", icon: "📊" },
  ],
  [UserRole.PHARMACY_TECH]: [
    { label: "Dashboard & Queue", href: "/pharmacy", icon: "🏠" },
    { label: "Stock Management", href: "/pharmacy/stock", icon: "📦" },
    { label: "Stock Alerts", href: "/pharmacy/alerts", icon: "⚠️" },
    { label: "Analytics", href: "/pharmacy/dashboard", icon: "📊" },
  ],
  [UserRole.LAB_TECHNICIAN]: [
    { label: "Dashboard", href: "/laboratory", icon: "🏠" },
    { label: "Test Queue", href: "/laboratory/queue", icon: "🔬" },
    { label: "Blood Bank", href: "/laboratory/blood-bank", icon: "🩸" },
    { label: "Results Archive", href: "/laboratory/archive", icon: "🗄️" },
  ],
  [UserRole.LAB_SCIENTIST]: [
    { label: "Dashboard", href: "/laboratory", icon: "📊" },
    { label: "Test Queue", href: "/laboratory/queue", icon: "🔬" },
    { label: "Blood Bank", href: "/laboratory/blood-bank", icon: "🩸" },
    { label: "Requisitions", href: "/laboratory/requisitions", icon: "📝" },
    { label: "Results Archive", href: "/laboratory/archive", icon: "🗄️" },
  ],
  [UserRole.RADIOLOGIST]: [
    { label: "Dashboard", href: "/radiology", icon: "🏠" },
    { label: "Imaging Queue", href: "/radiology/queue", icon: "🩻" },
  ],
  [UserRole.CASHIER]: [
    { label: "Dashboard", href: "/cashier", icon: "🏠" },
    { label: "Family Accounts", href: "/cashier/family", icon: "👨‍👩‍👧‍👦" },
    { label: "Patient Wallets", href: "/cashier/patient-wallets", icon: "💳" },
    { label: "Inpatient Bills", href: "/cashier/inpatients", icon: "🛏️" },
    { label: "Payments", href: "/cashier/payments", icon: "💰" },
  ],
  [UserRole.ACCOUNTANT]: [
    { label: "Dashboard", href: "/accountant", icon: "🏠" },
    { label: "Family Accounts", href: "/accountant/family", icon: "👨‍👩‍👧‍👦" },
    { label: "Patient Wallets", href: "/accountant/patient-wallets", icon: "💳" },
    { label: "Inpatient Bills", href: "/accountant/inpatients", icon: "🛏️" },
    { label: "Expenses", href: "/accountant/expenses", icon: "💸" },
    { label: "Payroll", href: "/accountant/payroll", icon: "👥" },
    { label: "Requisitions", href: "/accountant/requisitions", icon: "🛒" },
    { label: "All Invoices", href: "/accountant/invoices", icon: "🧾" },
    { label: "Payments", href: "/accountant/payments", icon: "💰" },
    { label: "HMO Claims", href: "/reception/hmo/claims", icon: "🏥" },
    { label: "Reports", href: "/accountant/reports", icon: "📊" },
    { label: "Staff Performance", href: "/proprietor/staff-performance", icon: "📈" },
    { label: "Service Analytics", href: "/proprietor/service-analytics", icon: "🧾" },
    { label: "Outstanding", href: "/accountant/outstanding", icon: "⚠️" },
  ],
  [UserRole.PROPRIETOR]: [
    { label: "Revenue Dashboard", href: "/proprietor", icon: "📈" },
    { label: "Pending Approvals", href: "/approvals", icon: "✅" },
    { label: "Family Accounts", href: "/proprietor/family", icon: "👨‍👩‍👧‍👦" },
    { label: "Patient Wallets", href: "/proprietor/patient-wallets", icon: "💳" },
    { label: "Expenses", href: "/proprietor/expenses", icon: "💸" },
    { label: "Payroll", href: "/proprietor/payroll", icon: "👥" },
    { label: "Payments Log", href: "/proprietor/payments", icon: "💳" },
    { label: "Discount Log", href: "/proprietor/discounts", icon: "🏷️" },
    { label: "Exemption Log", href: "/proprietor/exemptions", icon: "🎟️" },
    { label: "Requisitions", href: "/proprietor/requisitions", icon: "🛒" },
    { label: "HMO Claims", href: "/reception/hmo/claims", icon: "🏥" },
    { label: "Reports", href: "/proprietor/reports", icon: "📊" },
    { label: "Staff Performance", href: "/proprietor/staff-performance", icon: "📈" },
    { label: "Service Analytics", href: "/proprietor/service-analytics", icon: "🧾" },
    { label: "Staff Users", href: "/proprietor/users", icon: "👥" },
    { label: "Archives", href: "/reception/archives", icon: "🗄️" },
    { label: "Session Logs", href: "/proprietor/logs", icon: "🔐" },
    { label: "Settings", href: "/proprietor/settings", icon: "⚙️" },
  ],
  [UserRole.ADMIN]: [
    { label: "Dashboard", href: "/admin", icon: "🏠" },
    { label: "Staff Users", href: "/admin/users", icon: "👥" },
    { label: "Service Prices", href: "/admin/services", icon: "💲" },
    { label: "HMO Companies", href: "/admin/hmo", icon: "🏥" },
    { label: "Family Accounts", href: "/admin/family", icon: "👨‍👩‍👧‍👦" },
    { label: "Patient Wallets", href: "/admin/patient-wallets", icon: "💳" },
    { label: "Corporate Accounts", href: "/admin/corporate", icon: "🏢" },
    { label: "Wards & Beds", href: "/admin/wards", icon: "🛏️" },
    { label: "Theater Rooms", href: "/admin/theater-rooms", icon: "🔪" },
    { label: "Requisitions", href: "/admin/requisitions", icon: "🛒" },
    { label: "Staff Performance", href: "/proprietor/staff-performance", icon: "📈" },
    { label: "Service Analytics", href: "/proprietor/service-analytics", icon: "🧾" },
    { label: "Settings", href: "/admin/settings", icon: "⚙️" },
  ],
};

const ROLE_LABEL: Record<UserRole, string> = {
  [UserRole.PHYSIOTHERAPIST]: "Physiotherapist",
  [UserRole.ADMIN]: "Administrator",
  [UserRole.DOCTOR]: "Doctor",
  [UserRole.NURSE]: "Nurse",
  [UserRole.PHARMACIST]: "Pharmacist",
  [UserRole.RECEPTIONIST]: "Health Record Officer",
  [UserRole.CASHIER]: "Cashier",
  [UserRole.ACCOUNTANT]: "Accountant",
  [UserRole.PROPRIETOR]: "Proprietor",
  [UserRole.LAB_TECHNICIAN]: "Lab Technician",
  [UserRole.LAB_SCIENTIST]: "Laboratory Scientist",
  [UserRole.RADIOLOGIST]: "Radiologist",
  [UserRole.PHARMACY_TECH]: "Pharmacy Technician",
};

export function Sidebar() {
  const { user, logout } = useAuthStore();
  const { isSidebarOpen, openSidebar, closeSidebar } = useUIStore();

  const canHover = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 769px)").matches;
  const pathname = usePathname();
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  if (!user) return null;
  let navItems = user ? [...NAV_BY_ROLE[user.role]] : [];
  if (specialistModulesEnabled && (user.role === UserRole.ADMIN || user.role === UserRole.PROPRIETOR)) {
    navItems.push({ label: "Implants", href: "/admin/implants", icon: "🔩" });
  }

  // Hide Requisitions tab for non-head staff
  if (!user.isHeadOfCadre && user.role !== UserRole.ADMIN && user.role !== UserRole.PROPRIETOR) {
    navItems = navItems.filter(item => !item.href.includes("requisitions"));
  }

  if (user?.canApproveFinance && user.role !== UserRole.PROPRIETOR && user.role !== UserRole.ADMIN) {
    // Insert pending approvals link if authorized
    navItems.splice(1, 0, { label: "Pending Approvals", href: "/approvals", icon: "✅" });
  }

  // Add Duty Roster, Handovers and Incidents for everyone
  navItems.push({ label: "Duty Roster", href: "/staff/roster", icon: "📅" });

  if (user.role === UserRole.ADMIN || user.role === UserRole.PROPRIETOR) {
    navItems.push({ label: "Handovers", href: "/admin/handovers", icon: "📋" });
    navItems.push({ label: "Incidents", href: "/admin/incidents", icon: "🚨" });
  } else {
    navItems.push({ label: "Handovers", href: "/staff/handovers", icon: "📋" });
    navItems.push({ label: "Incidents", href: "/staff/incidents", icon: "🚨" });
  }

  const roleLabel = user ? ROLE_LABEL[user.role] : "";

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isSidebarOpen && (
        <div 
          className="sidebar-overlay"
          onClick={closeSidebar}
        />
      )}
      <aside 
        className={`sidebar ${isSidebarOpen ? "open" : ""}`}
        onMouseEnter={() => { if (canHover()) openSidebar(); }}
        onMouseLeave={() => { if (canHover()) closeSidebar(); }}
      >
        {/* Header / Logo */}
      <div style={{
        padding: "24px 20px 20px",
        borderBottom: "1px solid var(--border-color)",
        position: "relative",
      }}>
        {/* Close Button */}
        

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img 
            src={branding.logo} 
            alt={branding.hospital + " logo"} 
            style={{ width: 48, height: 48, borderRadius: 8, objectFit: "cover" }} 
          />
          <div>
            <div style={{ fontWeight: 800, fontSize: "1rem", letterSpacing: "-0.02em", lineHeight: 1.2 }}>{branding.hospital}</div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 2 }}>{branding.edition}</div>
          </div>
        </div>
      </div>

      {/* User info */}
      <div style={{
        padding: "16px 20px",
        borderBottom: "1px solid var(--border-color)",
        background: "rgba(26,94,140,0.05)",
      }}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-primary)" }}>
          {(user.firstName + ' ' + user.lastName)}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
          <span className="badge badge-teal" style={{ fontSize: "0.65rem" }}>
            {ROLE_LABEL[user.role]}
          </span>
          <span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>{user.staffId}</span>
        </div>
      </div>

      {/* Nav */}
      <nav style={{ padding: "12px 12px", flex: 1, overflowY: "auto" }}>
        <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.1em", padding: "8px 8px 4px" }}>
          Navigation
        </div>
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
          return (
            <Link
              key={item.href}
              href={item.href}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                borderRadius: "var(--radius-md)",
                marginBottom: 2,
                fontSize: "0.875rem",
                fontWeight: isActive ? 600 : 400,
                color: isActive ? "var(--teal-400)" : "var(--text-secondary)",
                background: isActive ? "rgba(26,94,140,0.12)" : "transparent",
                border: `1px solid ${isActive ? "rgba(26,94,140,0.2)" : "transparent"}`,
                textDecoration: "none",
                transition: "all 0.15s",
              }}
            >
              <span style={{ fontSize: "1rem", width: 20, textAlign: "center" }}>{item.icon}</span>
              {item.label}
              {isActive && (
                <div style={{
                  marginLeft: "auto", width: 6, height: 6, borderRadius: "50%",
                  background: "var(--teal-400)",
                  animation: "pulse-dot 2s infinite",
                }} />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Logout */}
      <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
        <button 
          onClick={() => setShowPasswordModal(true)}
          className="btn btn-outline-secondary"
          style={{ width: "100%", justifyContent: "center", gap: 8, borderColor: "rgba(255,255,255,0.1)", color: "var(--text-muted)" }}
        >
          <span>🔑</span> Change Password
        </button>

        <button 
          onClick={() => logout()}
          className="btn btn-secondary"
          style={{ width: "100%", justifyContent: "center", gap: 8 }}
        >
          <span>🚪</span> Sign Out
        </button>
      </div>

      <div style={{ padding: "8px 12px 16px", textAlign: "center", fontSize: "0.65rem", color: "var(--text-muted)" }}>
        &copy; {new Date().getFullYear()} Zakatech Software
      </div>
    </aside>
    {showPasswordModal && <ChangePasswordModal onClose={() => setShowPasswordModal(false)} />}
    </>
  );
}
