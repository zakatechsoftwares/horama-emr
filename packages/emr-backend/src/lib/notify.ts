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
