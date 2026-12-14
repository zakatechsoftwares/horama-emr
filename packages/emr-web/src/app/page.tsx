"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";
import { CLOUD, hospitalName, hospitalLogo } from "@/lib/hospital";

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
  [UserRole.PHARMACY_TECH]: "/pharmacy",
};

export default function HomePage() {
  const { user } = useAuthStore();
  const router = useRouter();

  // Only an already-signed-in visitor gets bounced straight to their
  // dashboard. A signed-out visitor (including Google's OAuth branding
  // verification crawler, which requires the homepage to describe the app
  // without forcing a login) stays here and sees the public info below.
  useEffect(() => {
    if (user) {
      router.replace(ROLE_HOME[user.role] || "/login");
    }
  }, [user, router]);

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "48px 20px", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 560, textAlign: "center" }}>
        <img src={hospitalLogo()} alt={hospitalName()} width={72} height={72} style={{ objectFit: "contain", borderRadius: 12, margin: "0 auto 20px" }} />
        <h1 style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--text-primary)", margin: "0 0 8px" }}>
          {CLOUD ? hospitalName() : "Horama Specialist Hospital EMR"}
        </h1>
        <p style={{ fontSize: "0.95rem", lineHeight: 1.7, color: "var(--text-secondary)", margin: "0 0 28px" }}>
          An internal Electronic Medical Records system used by {CLOUD ? "hospital" : "Horama Specialist Hospital"}
          staff to manage patient care, pharmacy, billing, and diagnostic services. Access is
          restricted to authorized hospital staff.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <a href="/login" className="btn btn-primary" style={{ textDecoration: "none" }}>
            Staff Login
          </a>
          <a href="/privacy-policy" className="btn btn-secondary" style={{ textDecoration: "none" }}>
            Privacy Policy
          </a>
        </div>
      </div>
    </div>
  );
}
