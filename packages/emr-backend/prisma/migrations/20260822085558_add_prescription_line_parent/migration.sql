-- AlterTable
ALTER TABLE "prescription_lines" ADD COLUMN     "parentLineId" TEXT;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_parentLineId_fkey" FOREIGN KEY ("parentLineId") REFERENCES "prescription_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
