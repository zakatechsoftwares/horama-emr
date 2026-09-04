import { api } from "@/lib/api";

export type AncVisitType = "booking" | "followup" | "postnatal";

function hasOrders(moduleData: any) {
  return moduleData?.rxLines?.length > 0 || moduleData?.invOrders?.length > 0 || !!moduleData?.admissionWardId;
}

async function postOrders(encounterId: string, patientId: string, moduleData: any, notes: string) {
  if (moduleData?.rxLines?.length > 0) {
    // Loading-dose regimen lines already carry a combined dose/duration string
    // (built by expandLoadingDoseRegimens) — only combine for manually-entered
    // lines, which still hold the split doseQty/doseUnit/durationQty/durationUnit fields.
    const mappedLines = moduleData.rxLines.map((l: any) => (
      l.regimenGroupId ? l : { ...l, dose: `${l.doseQty || ""} ${l.doseUnit || ""}`.trim(), duration: `${l.durationQty || ""} ${l.durationUnit || ""}`.trim() }
    ));
    await api.post("/prescriptions", { encounterId, patientId, lines: mappedLines, notes: `${notes} prescriptions` });
  }
  if (moduleData?.invOrders?.length > 0) {
    await api.post("/investigations", { encounterId, patientId, orders: moduleData.invOrders });
  }
  if (moduleData?.admissionWardId) {
    await api.post("/admissions", { encounterId, patientId, wardId: moduleData.admissionWardId, notes: `${notes} Admission Request` });
  }
}

/**
 * Bills one ANC save action and returns the encounter id the caller should stamp
 * on its assessment row (or null to leave the existing column untouched).
 * All pricing/eligibility (fee amount, package waivers, the 8-visit follow-up
 * count) is resolved server-side from `bookingId`'s billing plan — this only ever
 * tells the backend which kind of visit is being saved, for which booking.
 *  - First-ever save for this assessment (no `alreadyBilled`): creates+submits an
 *    encounter, which resolves the fee (or waiver) for `ancVisitType`, plus any
 *    orders. Returns the new encounter id.
 *  - Resave (`alreadyBilled` set) with NEW orders: creates+submits a SECOND,
 *    order-only encounter — omits ancVisitType/bookingId so no second fee is ever
 *    charged. Returns the original `alreadyBilled` id unchanged.
 *  - Resave with no new orders: no-op, returns null.
 */
export async function submitAncEncounter(opts: {
  patientId: string;
  bookingId: string;
  ancVisitType: AncVisitType;
  moduleData: any;
  notes: string;
  alreadyBilled?: string | null;
}): Promise<string | null> {
  const ordersPresent = hasOrders(opts.moduleData);
  if (opts.alreadyBilled && !ordersPresent) return null;

  const encRes = await api.post("/encounters", {
    patientId: opts.patientId,
    ...(opts.alreadyBilled ? {} : { bookingId: opts.bookingId, ancVisitType: opts.ancVisitType }),
  });
  const encounterId = encRes.data.id;

  await postOrders(encounterId, opts.patientId, opts.moduleData, opts.notes);
  await api.post(`/encounters/${encounterId}/submit`);

  return opts.alreadyBilled ?? encounterId;
}
