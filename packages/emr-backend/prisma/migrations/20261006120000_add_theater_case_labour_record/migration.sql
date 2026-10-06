-- AlterTable
ALTER TABLE "theater_cases" ADD COLUMN "labourRecordId" TEXT;

-- CreateIndex
CREATE INDEX "theater_cases_labourRecordId_idx" ON "theater_cases"("labourRecordId");

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
