// MEOWS applies to women who are pregnant or up to 42 days after birth:
// an open antenatal booking or labour record, or a delivery in the last 42 days.
import prisma from "./prisma";
import { MEOWS_POSTNATAL_DAYS } from "@emr/shared";

export type MaternalStatus = { eligible: boolean; reason: "ANTENATAL" | "IN_LABOUR" | "POSTNATAL" | null };

export async function maternalStatus(patientId: string): Promise<MaternalStatus> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { gender: true } });
  if (!patient || patient.gender !== "FEMALE") return { eligible: false, reason: null };
  const since = new Date(Date.now() - MEOWS_POSTNATAL_DAYS * 24 * 60 * 60 * 1000);
  const [labour, delivery, booking] = await Promise.all([
    prisma.labourRecord.findFirst({ where: { patientId, status: "ACTIVE" }, select: { id: true } }),
    prisma.labourDeliveryOutcome.findFirst({ where: { deliveryDatetime: { gte: since }, labourRecord: { patientId } }, select: { id: true } }),
    // Open booking whose due date (if known) is not more than 42 days past; or one marked delivered recently.
    prisma.ancBooking.findFirst({
      where: {
        patientId,
        OR: [
          { status: "ACTIVE", OR: [{ edd: null }, { edd: { gte: since } }] },
          { status: "DELIVERED", updatedAt: { gte: since } },
        ],
      },
      select: { status: true },
    }),
  ]);
  if (labour) return { eligible: true, reason: "IN_LABOUR" };
  if (delivery || booking?.status === "DELIVERED") return { eligible: true, reason: "POSTNATAL" };
  if (booking) return { eligible: true, reason: "ANTENATAL" };
  return { eligible: false, reason: null };
}
