"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";

const ROLE_HOME: Record<UserRole, string> = {
  [UserRole.ADMIN]: "/admin",
  [UserRole.PROPRIETOR]: "/proprietor",
  [UserRole.ACCOUNTANT]: "/accountant",
  [UserRole.CASHIER]: "/cashier",
  [UserRole.DOCTOR]: "/doctor",
  [UserRole.NURSE]: "/nurse",
  [UserRole.PHARMACIST]: "/pharmacy",
  [UserRole.RECEPTIONIST]: "/reception",
  [UserRole.LAB_TECHNICIAN]: "/laboratory",
  [UserRole.LAB_SCIENTIST]: "/laboratory",
  [UserRole.RADIOLOGIST]: "/radiology",
  [UserRole.PHYSIOTHERAPIST]: "/physiotherapist",
  [UserRole.PHARMACY_TECH]: "/pharmacy",
};

export default function HomePage() {
  const { user } = useAuthStore();
  const router = useRouter();

  useEffect(() => {
    if (!user) {
      router.replace("/login");
    } else {
      router.replace(ROLE_HOME[user.role] || "/login");
    }
  }, [user, router]);

  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 48, height: 48, borderRadius: "50%", border: "3px solid var(--teal-500)", borderTopColor: "transparent", animation: "spin 0.8s linear infinite", margin: "0 auto 16px" }} />
        <p style={{ color: "var(--text-muted)" }}>Redirecting...</p>
      </div>
    </div>
  );
}
