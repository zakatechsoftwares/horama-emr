import { api } from "@/lib/api";
import { missingClinicalDetails } from "@/components/ClinicalDetailsField";
import { missingSpecimenType } from "@/components/SpecimenTypeSelect";

export type AncVisitType = "booking" | "followup" | "postnatal";

// "+ Add Test"/"+ Add Drug" (ConsultationOrders.tsx) append a blank row
// ({ serviceId: "" } / { drugItemId: "" }) for the doctor to fill in — one left
// unfilled (a second row added then abandoned, say) must not be sent. It used to
// be: POST /investigations 400s on any unknown serviceId (an empty string isn't
// a real one), which throws before /submit ever runs — silently stranding the
// encounter in DRAFT with no invoice at all, taking already-created prescription
// lines down with it since nothing here rolls those back.
function validRxLines(moduleData: any): any[] {
  return (moduleData?.rxLines || []).filter((l: any) => l.regimenGroupId || (l.drugItemId && l.doseQty));
}
function validInvOrders(moduleData: any): any[] {
  return (moduleData?.invOrders || []).filter((o: any) => o.serviceId);
}

function hasOrders(moduleData: any) {
  return validRxLines(moduleData).length > 0 || validInvOrders(moduleData).length > 0 || !!moduleData?.admissionWardId;
}

async function postOrders(encounterId: string, patientId: string, moduleData: any, notes: string) {
  const rxLines = validRxLines(moduleData);
  if (rxLines.length > 0) {
    // Loading-dose regimen lines already carry a combined dose/duration string
    // (built by expandLoadingDoseRegimens) — only combine for manually-entered
    // lines, which still hold the split doseQty/doseUnit/durationQty/durationUnit fields.
    const mappedLines = rxLines.map((l: any) => (
      l.regimenGroupId ? l : { ...l, dose: `${l.doseQty || ""} ${l.doseUnit || ""}`.trim(), duration: `${l.durationQty || ""} ${l.durationUnit || ""}`.trim() }
    ));
    await api.post("/prescriptions", { encounterId, patientId, lines: mappedLines, notes: `${notes} prescriptions` });
  }
  const invOrders = validInvOrders(moduleData);
  if (invOrders.length > 0) {
    await api.post("/investigations", { encounterId, patientId, orders: invOrders });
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
  // Clinical details are required on every test request (the server enforces it at
  // submit too) — checked first so no encounter is created for a request that fails.
  if (missingClinicalDetails(validInvOrders(opts.moduleData))) {
    throw new Error("Please enter the clinical details for the laboratory — required whenever tests are requested.");
  }
  if (missingSpecimenType(validInvOrders(opts.moduleData), (id) => validInvOrders(opts.moduleData).find((o: any) => o.serviceId === id)?.serviceCategory === "LABORATORY")) {
    throw new Error("Please select the specimen type for every laboratory test.");
  }

  const encRes = await api.post("/encounters", {
    patientId: opts.patientId,
    ...(opts.alreadyBilled ? {} : { bookingId: opts.bookingId, ancVisitType: opts.ancVisitType }),
  });
  const encounterId = encRes.data.id;

  await postOrders(encounterId, opts.patientId, opts.moduleData, opts.notes);
  await api.post(`/encounters/${encounterId}/submit`);

  return opts.alreadyBilled ?? encounterId;
}
