-- CreateTable
CREATE TABLE IF NOT EXISTS "insurance_claim_lines" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "invoiceLineId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "insurance_claim_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname = 'insurance_claim_lines_invoiceLineId_key'
  ) THEN
    CREATE UNIQUE INDEX "insurance_claim_lines_invoiceLineId_key" ON "insurance_claim_lines"("invoiceLineId");
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'insurance_claim_lines_claimId_fkey'
  ) THEN
    ALTER TABLE "insurance_claim_lines" ADD CONSTRAINT "insurance_claim_lines_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "insurance_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'insurance_claim_lines_invoiceLineId_fkey'
  ) THEN
    ALTER TABLE "insurance_claim_lines" ADD CONSTRAINT "insurance_claim_lines_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "invoice_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill: existing DRAFT/SUBMITTED/ACKNOWLEDGED/APPROVED/PAID claims already
-- hold their lines only as a JSON snapshot (claimLines) with no relational
-- row — without this, every one of those already-claimed invoice lines would
-- reappear in GET /claims/monthly/approved-lines the moment the new
-- exclusion logic switches from scanning JSON to querying this table.
INSERT INTO "insurance_claim_lines" ("id", "claimId", "invoiceLineId")
SELECT gen_random_uuid(), ic."id", (line->>'invoiceLineId')::text
FROM "insurance_claims" ic,
     LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ic."claimLines") = 'array' THEN ic."claimLines" ELSE '[]'::jsonb END) AS line
WHERE line->>'invoiceLineId' IS NOT NULL
  AND (line->>'invoiceLineId') IN (SELECT "id" FROM "invoice_lines")
ON CONFLICT ("invoiceLineId") DO NOTHING;
