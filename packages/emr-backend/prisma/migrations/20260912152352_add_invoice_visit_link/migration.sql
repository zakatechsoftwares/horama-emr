-- AlterTable
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "visitId" TEXT;

-- CreateIndex (unique)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'invoices_visitId_key') THEN
    CREATE UNIQUE INDEX "invoices_visitId_key" ON "invoices"("visitId");
  END IF;
END $$;

-- AddForeignKey (idempotent — plain Postgres has no "ADD CONSTRAINT IF NOT EXISTS")
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_visitId_fkey') THEN
    ALTER TABLE "invoices" ADD CONSTRAINT "invoices_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
