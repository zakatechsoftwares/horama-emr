-- AlterTable
ALTER TABLE "prescription_lines" ADD COLUMN     "regimenGroupId" TEXT,
ADD COLUMN     "regimenStep" TEXT;

-- AlterTable
ALTER TABLE "drug_items" ADD COLUMN     "requiresLoadingDose" BOOLEAN NOT NULL DEFAULT false;
