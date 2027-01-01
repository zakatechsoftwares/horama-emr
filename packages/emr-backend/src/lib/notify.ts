import prisma from "./prisma";
import { wsManager } from "./wsManager";
import { UserRole, NotificationType } from "@emr/shared";

// notifyRoles fires on hot paths (every visit status transition, every queue
// arrival) and re-resolves "which users have this role" from scratch every time.
// Role membership changes rarely, so a short TTL cache avoids a redundant
// findMany per event without risking meaningfully stale targeting — worst case,
// someone assigned a role in the last 30s waits up to 30s for their first alert.
const ROLE_USER_IDS_TTL_MS = 30_000;
const roleUserIdsCache = new Map<string, { ids: string[]; expiresAt: number }>();

async function getUserIdsForRoles(targetRoles: UserRole[]): Promise<string[]> {
  const cacheKey = [...targetRoles].sort().join(",");
  const cached = roleUserIdsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.ids;

  const users = await prisma.user.findMany({
    where: { role: { in: targetRoles } },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  roleUserIdsCache.set(cacheKey, { ids, expiresAt: Date.now() + ROLE_USER_IDS_TTL_MS });
  return ids;
}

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
  // Persist BEFORE broadcasting: every frontend WS handler for these types just
  // calls refetch() on GET /notifications (see TopBar.tsx / per-page useWebSocket
  // handlers) — if the WS push arrived before the row was committed, that refetch
  // could race ahead of the write and come back without it.
  //
  // The whole thing is best-effort: a notification failing to send/persist must
  // never fail the business operation that triggered it (the caller already
  // committed the actual mutation before calling this) — so nothing here throws
  // back to the caller.
  try {
    const userIds = await getUserIdsForRoles(targetRoles);
    if (userIds.length > 0) {
      await prisma.notification.createMany({
        // createMany's generated input type binds `type` to Prisma's own generated
        // $Enums.NotificationType, which is nominally distinct from @emr/shared's
        // enum of the same name/values — cast at the boundary rather than duplicate
        // the enum or import Prisma's generated type into this shared helper's signature.
        data: userIds.map((id) => ({ userId: id, type, title, message, payload })) as any,
      });
    }
  } catch (err) {
    console.error(`[notify] notifyRoles(${type}) failed to persist:`, err);
  }

  try {
    wsManager.broadcast(type, payload ?? {}, targetRoles);
  } catch (err) {
    console.error(`[notify] notifyRoles(${type}) failed to broadcast:`, err);
  }
}

/**
 * Durable variant (review S1, third recheck): saves the notification rows inside the caller's transaction and
 * THROWS if they cannot be saved, so the caller can keep "sent" and the rows in one commit. Returns the live
 * push, to be called only after that commit (a push that is lost is harmless: screens re-read the rows).
 * Recipients are read fresh inside the transaction, not from the 30-second cache.
 */
export async function saveRoleNotices(
  tx: Pick<typeof prisma, "user" | "notification">,
  targetRoles: UserRole[],
  type: NotificationType,
  title: string,
  message: string,
  payload?: Record<string, unknown>
): Promise<() => void> {
  const users = await tx.user.findMany({ where: { role: { in: targetRoles } }, select: { id: true } });
  if (users.length > 0) {
    await tx.notification.createMany({ data: users.map((u) => ({ userId: u.id, type, title, message, payload })) as any });
  }
  return () => {
    try { wsManager.broadcast(type, payload ?? {}, targetRoles); }
    catch (err) { console.error(`[notify] saveRoleNotices(${type}) failed to broadcast:`, err); }
  };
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
  // Same persist-then-broadcast, best-effort contract as notifyRoles above.
  try {
    await prisma.notification.create({
      data: { userId, type, title, message, payload } as any,
    });
  } catch (err) {
    console.error(`[notify] notifyUser(${type}) failed to persist:`, err);
  }

  try {
    wsManager.sendToUser(userId, type, payload ?? {});
  } catch (err) {
    console.error(`[notify] notifyUser(${type}) failed to broadcast:`, err);
  }
}

// Only the cadre that actually handles a given investigation category should be
// alerted about it — a lab-only order has nothing for a radiologist to act on,
// and vice versa. Shared by every investigation-order notification call site.
export function rolesForInvestigationCategories(categories: Iterable<string>): UserRole[] {
  const roles = new Set<UserRole>();
  const seen: string[] = [];
  for (const category of categories) {
    seen.push(category);
    if (category === "LABORATORY") {
      roles.add(UserRole.LAB_TECHNICIAN);
      roles.add(UserRole.LAB_SCIENTIST);
    } else if (category === "RADIOLOGY" || category === "ULTRASOUND") {
      roles.add(UserRole.RADIOLOGIST);
    }
  }
  // A category with no role mapping resolves to notifyRoles([]) — zero rows,
  // zero notifications, no error — so a new investigation category added to the
  // service catalogue would silently stop notifying anyone about orders in it.
  if (roles.size === 0 && seen.length > 0) {
    console.warn(`[notify] rolesForInvestigationCategories: no role mapping for categories [${seen.join(", ")}] — no one will be notified`);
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
