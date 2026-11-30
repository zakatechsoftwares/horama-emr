import prisma from "../lib/prisma";
import { generateLabResultNumber } from "./numberService";

/**
 * Every lab result must carry a lab result number. Numbers are assigned when a
 * result is first saved, but results saved before numbering existed have none.
 * Runs at server start and numbers any such lab result, oldest result first.
 * Idempotent: once everything is numbered it finds nothing to do.
 */
export async function backfillLabResultNumbers(): Promise<void> {
  const missing = await prisma.investigation.findMany({
    where: {
      labResultNo: null,
      status: { in: ["COMPLETED", "PARTIAL"] },
      service: { category: "LABORATORY" },
    },
    select: { id: true },
    orderBy: [{ resultedAt: "asc" }, { createdAt: "asc" }],
  });
  if (missing.length === 0) return;
  for (const { id } of missing) {
    const labResultNo = await generateLabResultNumber();
    // labResultNo: null guard — never overwrite a number assigned meanwhile.
    await prisma.investigation.updateMany({ where: { id, labResultNo: null }, data: { labResultNo } });
  }
  console.log(`[lab-result-numbers] Assigned numbers to ${missing.length} earlier lab result(s).`);
}
