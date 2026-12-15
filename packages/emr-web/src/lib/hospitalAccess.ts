// Zakatech EMR Cloud: the hospital's subscription state as the server reports it on every response
// (X-Hospital-Access / X-Renewal-Notice). Kept for this browser tab so the banner survives navigation.
export type HospitalAccess = { mode: "full" | "read-only"; notice: string };
const KEY = "emr_hospital_access";
const EVENT = "emr-hospital-access";

export function readHospitalAccess(): HospitalAccess {
  if (typeof window === "undefined") return { mode: "full", notice: "" };
  try { return JSON.parse(sessionStorage.getItem(KEY) || "") as HospitalAccess; }
  catch { return { mode: "full", notice: "" }; }
}

export function noteHospitalAccess(mode: string | undefined, notice: string | undefined) {
  if (typeof window === "undefined" || !mode) return;
  const next: HospitalAccess = { mode: mode === "read-only" ? "read-only" : "full", notice: notice || "" };
  const prev = readHospitalAccess();
  if (prev.mode === next.mode && prev.notice === next.notice) return;
  try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

export function onHospitalAccess(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
