import { PAYMENT_TEST } from "./paymentTest";
import { api } from "./api";

/**
 * Whose name, logo and contacts the screens and printouts show.
 *
 * Enterprise build: Horama Specialist Hospital, exactly as before.
 * Zakatech EMR Cloud build (NEXT_PUBLIC_CLOUD_MODE=on): the signed-in hospital's own Cloud profile,
 * loaded at sign-in and kept in this browser so pages can read it synchronously while they render.
 * A hospital's own Settings values (HOSPITAL_NAME, HOSPITAL_PHONE …) still take priority wherever
 * the Enterprise screens already read them.
 */
export const CLOUD = process.env.NEXT_PUBLIC_CLOUD_MODE === "on";

export interface HospitalBranding {
  code?: string;
  name?: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  tagline?: string | null;
  logo?: string | null;
}

const KEY = PAYMENT_TEST ? "test_cloud_hospital" : "emr_cloud_hospital";
let current: HospitalBranding = {};
if (CLOUD && typeof window !== "undefined") {
  try {
    current = JSON.parse((PAYMENT_TEST ? sessionStorage : localStorage).getItem(KEY) || "{}") || {};
  } catch {
    current = {};
  }
}

/** Fetches the signed-in hospital's profile; call after sign-in and when the session is restored. */
export async function loadHospitalBranding(): Promise<void> {
  if (!CLOUD) return;
  try {
    const { data } = await api.get("/cloud/branding");
    current = data && typeof data === "object" ? data : {};
    try {
      (PAYMENT_TEST ? sessionStorage : localStorage).setItem(KEY, JSON.stringify(current));
    } catch {
      /* storage may be unavailable; the values still apply to this page */
    }
  } catch {
    /* keep what this browser already has */
  }
}

export function clearHospitalBranding() {
  current = {};
  if (typeof window !== "undefined") {
    try {
      (PAYMENT_TEST ? sessionStorage : localStorage).removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}

export function hospitalName(): string {
  return CLOUD ? current.name || "Zakatech EMR Cloud" : "Horama Specialist Hospital";
}

/** Cloud hospital code (for public links such as document verification); none in the Enterprise build. */
export function hospitalCode(): string | undefined {
  return CLOUD ? current.code || undefined : undefined;
}

export function hospitalLogo(): string {
  return CLOUD ? current.logo || "/cloud-hospital.svg" : "/logo.jpg";
}

/** Contact fall-back: the Enterprise value as before, or the Cloud hospital's own profile value. */
export function hospitalDetail(key: "address" | "phone" | "email", enterprise: string): string {
  return CLOUD ? current[key] || "" : enterprise;
}
