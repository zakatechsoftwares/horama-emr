import prisma from "./prisma";
import { wsManager } from "./wsManager";
import { UserRole, NotificationType } from "@emr/shared";

/**
 * Pushes a live WebSocket event to a role AND persists a Notification row for every
 * user with that role, so the arrival (a) reaches anyone currently connected instantly,
 * and (b) still shows up later in the notification bell for anyone who wasn't — the
 * bell's unread count is what the sound alert (TopBar.tsx) rings against until checked.
 */
export async function notifyRoles(
  targetRoles: UserRole[],
  type: NotificationType,
  title: string,
  message: string,
  payload?: Record<string, unknown>
) {
  wsManager.broadcast(type, payload ?? {}, targetRoles);

  const users = await prisma.user.findMany({
    where: { role: { in: targetRoles } },
    select: { id: true },
  });
  if (users.length > 0) {
    await prisma.notification.createMany({
      // createMany's generated input type binds `type` to Prisma's own generated
      // $Enums.NotificationType, which is nominally distinct from @emr/shared's
      // enum of the same name/values — cast at the boundary rather than duplicate
      // the enum or import Prisma's generated type into this shared helper's signature.
      data: users.map((u) => ({ userId: u.id, type, title, message, payload })) as any,
    });
  }
}

/**
 * Same delivery as notifyRoles, but for exactly one user — used for the DOCTOR
 * leg of notifyVisitStatusRoles below, where the notification is about a specific
 * doctor's own patient rather than something any doctor could act on.
 */
export async function notifyUser(
  userId: string,
  type: NotificationType,
  title: string,
  message: string,
  payload?: Record<string, unknown>
) {
  wsManager.sendToUser(userId, type, payload ?? {});
  await prisma.notification.create({
    data: { userId, type, title, message, payload } as any,
  });
}

// Only the cadre that actually handles a given investigation category should be
// alerted about it — a lab-only order has nothing for a radiologist to act on,
// and vice versa. Shared by every investigation-order notification call site.
export function rolesForInvestigationCategories(categories: Iterable<string>): UserRole[] {
  const roles = new Set<UserRole>();
  for (const category of categories) {
    if (category === "LABORATORY") {
      roles.add(UserRole.LAB_TECHNICIAN);
      roles.add(UserRole.LAB_SCIENTIST);
    } else if (category === "RADIOLOGY" || category === "ULTRASOUND") {
      roles.add(UserRole.RADIOLOGIST);
    }
  }
  return Array.from(roles);
}

// Who is actually expected to act next on a visit sitting at a given status —
// e.g. a patient WAITING_DOCTOR needs a doctor, not a cashier. Statuses with no
// entry here (WITH_DOCTOR, WAITING_RESULTS, COMPLETED, CANCELLED, ...) mean
// nobody has a new task from the transition itself, so no one gets alerted.
const VISIT_STATUS_ACTOR_ROLES: Partial<Record<string, UserRole[]>> = {
  WAITING_TRIAGE: [UserRole.NURSE],
  WAITING_DOCTOR: [UserRole.DOCTOR],
  WAITING_PHARMACY: [UserRole.PHARMACIST, UserRole.PHARMACY_TECH],
  WAITING_PAYMENT: [UserRole.CASHIER],
};

export function rolesForVisitStatus(status: string): UserRole[] {
  return VISIT_STATUS_ACTOR_ROLES[status] ?? [];
}

/**
 * Visit-status notifications, with the DOCTOR leg narrowed to the doctor the visit
 * is actually assigned to. A nurse's triage always picks a specific doctor
 * (nurse/vitals/[visitId]) before a visit reaches WAITING_DOCTOR, so broadcasting
 * that arrival to every doctor in the hospital — as notifyRoles(rolesForVisitStatus(...))
 * used to — pages doctors about patients that were never theirs. NURSE/PHARMACIST/
 * CASHIER stay broadcast: those queues are genuinely shared, unassigned pools.
 * Falls back to broadcasting DOCTOR if the visit has no doctorId yet.
 */
export async function notifyVisitStatusRoles(
  visit: { status: string; doctorId?: string | null },
  type: NotificationType,
  title: string,
  message: string,
  payload?: Record<string, unknown>
) {
  const roles = rolesForVisitStatus(visit.status);
  if (roles.length === 0) return;

  const sharedRoles = roles.filter((r) => r !== UserRole.DOCTOR);
  if (sharedRoles.length > 0) {
    await notifyRoles(sharedRoles, type, title, message, payload);
  }

  if (roles.includes(UserRole.DOCTOR)) {
    if (visit.doctorId) {
      await notifyUser(visit.doctorId, type, title, message, payload);
    } else {
      await notifyRoles([UserRole.DOCTOR], type, title, message, payload);
    }
  }
}
