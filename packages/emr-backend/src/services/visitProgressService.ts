import prisma from "../lib/prisma";
import { NotificationType } from "@emr/shared";
import { notifyVisitStatusRoles } from "../lib/notify";

/**
 * The outpatient stages a visit passes through after the doctor submits, in order.
 * A visit only ever moves forward along this list from here — a lab rerun that sends
 * an investigation back to PENDING while the patient is already at pharmacy doesn't
 * pull them back to WAITING_RESULTS.
 */
const POST_CONSULT_ORDER = ["WAITING_PAYMENT", "WAITING_RESULTS", "WAITING_PHARMACY", "COMPLETED"] as const;
type PostConsultStatus = (typeof POST_CONSULT_ORDER)[number];

/**
 * What a visit is still waiting on for this encounter: tests first, then drugs,
 * otherwise nothing. A result saved but awaiting a lab scientist's review counts as
 * outstanding — doctors can't see it yet (GET /api/investigations hides it).
 * A PARTIAL prescription (some lines out of stock) keeps the patient at pharmacy.
 */
export async function nextVisitStatusForEncounter(encounterId: string): Promise<"WAITING_RESULTS" | "WAITING_PHARMACY" | "COMPLETED"> {
  const [pendingInvestigations, pendingPrescriptions] = await Promise.all([
    prisma.investigation.count({
      where: {
        encounterId,
        OR: [
          { status: { in: ["PENDING", "IN_PROGRESS", "PARTIAL"] } },
          { status: "COMPLETED", reviewRequested: true, reviewedByScientist: false },
        ],
      },
    }),
    prisma.prescription.count({ where: { encounterId, status: { in: ["PENDING", "PARTIAL"] } } }),
  ]);
  return pendingInvestigations > 0 ? "WAITING_RESULTS" : pendingPrescriptions > 0 ? "WAITING_PHARMACY" : "COMPLETED";
}

/**
 * The visit an encounter belongs to. An encounter started without a visit (e.g. from
 * the patient profile) is filed against the patient's open visit for today on submit
 * (encountersController) without linking the two, so find that same visit here among
 * today's visits at one of `statuses`, skipping any with its own encounter or its own
 * registration-fee invoice — those are a different consultation.
 */
export async function findVisitForEncounter(
  encounter: { visitId: string | null; patientId: string },
  statuses: PostConsultStatus[]
) {
  if (encounter.visitId) {
    const visit = await prisma.visit.findUnique({ where: { id: encounter.visitId } });
    return visit && (statuses as string[]).includes(visit.status) ? visit : null;
  }
  return prisma.visit.findFirst({
    where: {
      patientId: encounter.patientId,
      status: { in: statuses },
      visitDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      invoice: null,
      encounter: null,
    },
    orderBy: { visitDate: "desc" },
  });
}

/**
 * Moves a visit at WAITING_RESULTS or WAITING_PHARMACY on once the work it was waiting
 * for is done — call after a lab/radiology result is saved (investigationsController)
 * and after drugs are dispensed (pharmacyController). Without this, a visit stayed at
 * WAITING_RESULTS / WAITING_PHARMACY on the reception board for good: nothing ever
 * moved it after the doctor's submit (or the payment that followed it).
 *
 * Never throws: the result/dispense that triggered it is already saved, and failing
 * that request would only invite a retry against already-dispensed lines.
 */
export async function advanceVisitAfterClinicalWork(encounterId: string): Promise<void> {
  try {
    const encounter = await prisma.encounter.findUnique({
      where: { id: encounterId },
      select: { visitId: true, patientId: true },
    });
    if (!encounter) return;

    const visit = await findVisitForEncounter(encounter, ["WAITING_RESULTS", "WAITING_PHARMACY"]);
    if (!visit) return;

    const nextStatus = await nextVisitStatusForEncounter(encounterId);
    if (POST_CONSULT_ORDER.indexOf(nextStatus) <= POST_CONSULT_ORDER.indexOf(visit.status as PostConsultStatus)) return;

    // Guarded on the status we read, so two dispenses finishing together can't both
    // fire the notification.
    const moved = await prisma.visit.updateMany({
      where: { id: visit.id, status: visit.status },
      data: { status: nextStatus },
    });
    if (moved.count === 0) return;

    const updatedVisit = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
      include: { patient: { select: { firstName: true, lastName: true } } },
    });
    const patientName = `${updatedVisit.patient.firstName} ${updatedVisit.patient.lastName}`;
    await notifyVisitStatusRoles(
      updatedVisit,
      NotificationType.QUEUE_UPDATE,
      "Patient Queue Update",
      `${patientName} is now ${nextStatus.replace(/_/g, " ").toLowerCase()}`,
      { action: "STATUS_UPDATE", visitId: updatedVisit.id, status: updatedVisit.status, patientName }
    );
  } catch (err) {
    console.error(`[visitProgress] Failed to advance visit for encounter ${encounterId}:`, err);
  }
}
