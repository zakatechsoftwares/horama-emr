-- AlterTable
ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "checkedInById" TEXT;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "clearedById" TEXT;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "clearedAt" TIMESTAMP(3);

-- AddForeignKey (idempotent — plain Postgres has no "ADD CONSTRAINT IF NOT EXISTS")
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'visits_checkedInById_fkey') THEN
    ALTER TABLE "visits" ADD CONSTRAINT "visits_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_clearedById_fkey') THEN
    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
