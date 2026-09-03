-- AlterTable
ALTER TABLE "moniepoint_transactions" ADD COLUMN "patientId" TEXT;

-- AddForeignKey
ALTER TABLE "moniepoint_transactions" ADD CONSTRAINT "moniepoint_transactions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
