/**
 * One-off: move NNPC invoices that were billed as INSURANCE (HMO) over to
 * CORPORATE_DEFERRED, against the NNPC CorporateOrganization.
 *
 * Some NNPC patients/invoices were set up under an HMO company named like
 * "NNPC" instead of a corporate account. This re-tags the affected invoices
 * and patients, moves any still-outstanding balance onto the organization's
 * pooled accountBalance (mirrors chargeDeferredAccount in invoiceService.ts),
 * and removes any DRAFT insurance claim sitting on those invoices (nothing
 * to claim from an insurer once it's a corporate account). An invoice whose
 * claim has already been SUBMITTED/ACKNOWLEDGED/APPROVED/REJECTED/PAID is
 * left untouched and reported separately — that one needs a human decision,
 * not a script guessing.
 *
 * Run from packages/emr-backend. Dry run by default (changes nothing, just reports):
 *   npx ts-node scripts/migrate-nnpc-to-corporate.ts
 * Then, once the report looks right and you have the target org's id from it:
 *   npx ts-node scripts/migrate-nnpc-to-corporate.ts --apply --org-id=<corporateOrganizationId>
 *
 * Optional:
 *   --match=<text>            substring to search for instead of "NNPC" (case-insensitive)
 *   --invoice-ids=id1,id2,...  restrict --apply to exactly these invoice ids (still must be
 *                              INSURANCE paymentType; anything else in the list is skipped)
 *
 * Needs DATABASE_URL in the environment (the public connection string, when running
 * from your own PC) — put it in packages/emr-backend/.env or export it before running.
 */
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config();

const apply = process.argv.includes("--apply");
const matchArg = process.argv.find((a) => a.startsWith("--match="));
const matchText = matchArg ? matchArg.slice("--match=".length) : "NNPC";
const orgIdArg = process.argv.find((a) => a.startsWith("--org-id="));
const orgId = orgIdArg ? orgIdArg.slice("--org-id=".length) : undefined;
const invoiceIdsArg = process.argv.find((a) => a.startsWith("--invoice-ids="));
const restrictToInvoiceIds = invoiceIdsArg
  ? invoiceIdsArg.slice("--invoice-ids=".length).split(",").map((s) => s.trim()).filter(Boolean)
  : undefined;

const prisma = new PrismaClient();

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("Missing DATABASE_URL in the environment.");
    process.exit(1);
  }

  console.log(apply ? "APPLY mode — data will be changed.\n" : "DRY RUN — nothing will be changed. Re-run with --apply once this looks right.\n");
  console.log(`Matching "${matchText}" (case-insensitive) against HMO company names.\n`);

  const hmoCompanies = await prisma.hmoCompany.findMany({
    where: { name: { contains: matchText, mode: "insensitive" } },
  });
  console.log(`HMO companies matching: ${hmoCompanies.map((c) => `${c.name} (${c.id})`).join(", ") || "none"}`);

  const corporateOrgs = await prisma.corporateOrganization.findMany({
    where: { name: { contains: matchText, mode: "insensitive" } },
  });
  console.log(
    `Corporate organizations matching: ${
      corporateOrgs.map((o) => `${o.name} (${o.id}) — current accountBalance ${o.accountBalance}`).join(", ") || "none — create one in Admin > Corporate Organizations first"
    }\n`
  );

  if (hmoCompanies.length === 0) {
    console.log("No matching HMO company found — nothing to migrate.");
    await prisma.$disconnect();
    return;
  }

  const hmoCompanyIds = hmoCompanies.map((c) => c.id);

  const candidates = await prisma.invoice.findMany({
    where: {
      paymentType: "INSURANCE",
      patient: { hmoCompanyId: { in: hmoCompanyIds } },
    },
    include: {
      patient: { select: { id: true, hospitalNumber: true, firstName: true, lastName: true, paymentType: true, corporateOrganizationId: true } },
      insuranceClaim: { select: { id: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  console.log(`Candidate invoices (paymentType INSURANCE, patient on a matched HMO company): ${candidates.length}\n`);

  const movable = candidates.filter((inv) => !inv.insuranceClaim || inv.insuranceClaim.status === "DRAFT");
  const blocked = candidates.filter((inv) => inv.insuranceClaim && inv.insuranceClaim.status !== "DRAFT");

  for (const inv of candidates) {
    const flag = inv.insuranceClaim && inv.insuranceClaim.status !== "DRAFT" ? `  [BLOCKED — claim already ${inv.insuranceClaim.status}]` : "";
    console.log(
      `${inv.invoiceNo}  ${inv.patient.firstName} ${inv.patient.lastName} (${inv.patient.hospitalNumber})  ` +
        `status=${inv.status}  net=${inv.netAmount}  paid=${inv.paidAmount}  balanceDue=${inv.balanceDue}  ` +
        `claim=${inv.insuranceClaim ? inv.insuranceClaim.status : "none"}  id=${inv.id}${flag}`
    );
  }

  console.log(`\nMovable now: ${movable.length}. Blocked (claim already in progress — needs a manual call): ${blocked.length}.`);

  if (!apply) {
    console.log("\nDry run only — re-run with --apply --org-id=<id> (an id printed above) to actually migrate the movable ones.");
    await prisma.$disconnect();
    return;
  }

  if (!orgId) {
    console.error("\n--apply requires --org-id=<corporateOrganizationId> (pick one of the ids printed above).");
    process.exit(1);
  }
  const targetOrg = await prisma.corporateOrganization.findUnique({ where: { id: orgId } });
  if (!targetOrg) {
    console.error(`\nNo CorporateOrganization found with id ${orgId}.`);
    process.exit(1);
  }

  let toProcess = movable;
  if (restrictToInvoiceIds) {
    const allowed = new Set(restrictToInvoiceIds);
    const skippedNotInCandidates = restrictToInvoiceIds.filter((id) => !candidates.some((c) => c.id === id));
    if (skippedNotInCandidates.length) {
      console.warn(`\nIgnoring --invoice-ids entries that aren't in the matched candidate set: ${skippedNotInCandidates.join(", ")}`);
    }
    toProcess = movable.filter((inv) => allowed.has(inv.id));
  }

  console.log(`\nMigrating ${toProcess.length} invoice(s) onto "${targetOrg.name}" (${targetOrg.id})...\n`);

  let totalMoved = 0;
  for (const inv of toProcess) {
    // Not balanceDue: the HMO-desk approve flow zeroes balanceDue on a fully-approved
    // INSURANCE invoice even though no real Payment was ever collected (the insurer was
    // expected to settle outside the system — see hmoController.ts's approve handler).
    // netAmount - paidAmount is what the hospital actually never received for this
    // invoice, which is the amount that now becomes NNPC's debt.
    const owed = Number(inv.netAmount) - Number(inv.paidAmount);
    await prisma.$transaction(async (tx) => {
      if (inv.insuranceClaim) {
        await tx.insuranceClaim.delete({ where: { id: inv.insuranceClaim!.id } });
      }
      await tx.invoice.update({ where: { id: inv.id }, data: { paymentType: "CORPORATE_DEFERRED" } });
      await tx.patient.update({
        where: { id: inv.patient.id },
        data: { paymentType: "CORPORATE_DEFERRED", corporateOrganizationId: targetOrg.id },
      });
      if (owed > 0) {
        await tx.corporateOrganization.update({ where: { id: targetOrg.id }, data: { accountBalance: { decrement: owed } } });
        await tx.corporateTransaction.create({
          data: {
            corporateOrganizationId: targetOrg.id,
            amount: owed,
            type: "DEDUCTION",
            reference: inv.id,
            notes: `Migrated invoice ${inv.invoiceNo} from INSURANCE to CORPORATE_DEFERRED — charge moved to corporate account`,
          },
        });
      }
    });
    totalMoved += owed;
    console.log(`[moved] ${inv.invoiceNo} — ${owed} moved onto the corporate account ${inv.insuranceClaim ? "(removed its DRAFT insurance claim)" : ""}`);
  }

  console.log(`\nDone. Migrated ${toProcess.length} invoice(s), moved ${totalMoved} total onto ${targetOrg.name}'s corporate account balance.`);
  if (blocked.length) {
    console.log(`${blocked.length} invoice(s) were left untouched because their insurance claim is already in progress — review those manually.`);
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Script failed:", err?.message || err);
  process.exit(1);
});
