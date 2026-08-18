export const BLOOD_GROUP_LABELS: Record<string, string> = {
  A_POSITIVE: "A+",
  A_NEGATIVE: "A-",
  B_POSITIVE: "B+",
  B_NEGATIVE: "B-",
  AB_POSITIVE: "AB+",
  AB_NEGATIVE: "AB-",
  O_POSITIVE: "O+",
  O_NEGATIVE: "O-",
};

export const BLOOD_COMPONENT_LABELS: Record<string, string> = {
  WHOLE_BLOOD: "Whole Blood",
  PACKED_RED_CELLS: "Packed Red Cells",
  FRESH_FROZEN_PLASMA: "Fresh Frozen Plasma",
  PLATELETS: "Platelets",
  CRYOPRECIPITATE: "Cryoprecipitate",
};

export const bloodGroupLabel = (g?: string | null) => (g ? BLOOD_GROUP_LABELS[g] || g : "Unknown");
export const bloodComponentLabel = (c: string) => BLOOD_COMPONENT_LABELS[c] || c.replace(/_/g, " ");

export const BLOOD_UNIT_STATUS_BADGE: Record<string, string> = {
  AVAILABLE: "badge-green",
  RESERVED: "badge-amber",
  ISSUED: "badge-teal",
  TRANSFUSED: "badge-slate",
  EXPIRED: "badge-red",
  DISCARDED: "badge-red",
};

export const REQUEST_STATUS_BADGE: Record<string, string> = {
  PENDING: "badge-amber",
  CROSSMATCH_PENDING: "badge-amber",
  CROSSMATCH_COMPLETE: "badge-teal",
  AWAITING_AUTHORIZATION: "badge-amber",
  READY: "badge-green",
  IN_PROGRESS: "badge-teal",
  COMPLETED: "badge-slate",
  CANCELLED: "badge-red",
};

interface BillingInfo {
  admissionId?: string | null;
  invoiceLine?: { invoice: { isClearedToQueue: boolean; isClearedForInpatient: boolean } | null } | null;
}

/** Mirrors the backend's isBillingClearedForCrossMatch gate, for display purposes. */
export function billingStatus(request: BillingInfo): { label: string; badge: string } {
  if (!request.invoiceLine) return { label: "Unbilled", badge: "badge-slate" };
  if (request.admissionId) return { label: "Inpatient (billed)", badge: "badge-teal" };
  const invoice = request.invoiceLine.invoice;
  if (invoice?.isClearedToQueue || invoice?.isClearedForInpatient) return { label: "Paid", badge: "badge-green" };
  return { label: "Payment Pending", badge: "badge-amber" };
}
